"""Language (pt/en) and locale settings: every server text follows AppConfig.language when it is produced."""

from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient

from psacc import i18n, settings, store
from psacc.automation.decide import decide, not_home_reason
from psacc.automation.engine import _charge_ended_text
from psacc.fake_gateway import FakeGateway
from psacc.history.charges import ChargeSession
from psacc.i18n import (
    Locale,
    fmt_date,
    fmt_distance,
    fmt_duration,
    fmt_kwh,
    fmt_money,
    fmt_num,
    fmt_pct,
    fmt_time,
    t,
    use_language,
)
from psacc.main import CSRF_HEADER, create_app
from psacc.notify import NOTIFICATION_TYPES, DiscordNotifier
from psacc.places import Place
from psacc.psa.RemoteClient import RemoteException
from psacc.store import AppConfig, CarConfig
from psacc.tariff.model import Season, Slot, Tariff
from psacc.tariff.presets import EDA_TRI_SEMANAL
from tests import test_engine as te
from tests import test_poller as tp

PASSWORD = "segredo123"


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", tmp_path)
    monkeypatch.delenv("PSACC_STATIC_DIR", raising=False)
    yield
    store.init_db("sqlite://")  # later modules that use the store without opening one see the defaults (pt)


def set_locale(**kw) -> None:
    cfg = store.get_config()
    for k, v in kw.items():
        setattr(cfg, k, v)
    store.save_config(cfg)


@pytest.fixture
def client():
    app = create_app(db_url="sqlite://", gateway_factory=FakeGateway)
    with TestClient(app, headers={CSRF_HEADER: "1"}) as c:
        yield c


@pytest.fixture
def logged(client):
    assert client.post("/api/auth/setup", json={"password": PASSWORD}).status_code == 200
    return client


# ---- auth state and first-run setup -----------------------------------------------------------------------


def test_auth_state_exposes_language_only(client):
    assert client.get("/api/auth/state").json() == {"configured": False, "logged_in": False, "language": "pt"}
    set_locale(language="en", currency="GBP")
    assert client.get("/api/auth/state").json() == {"configured": False, "logged_in": False, "language": "en"}


def test_setup_stores_language_with_default_locale(client):
    r = client.post("/api/auth/setup", json={"password": "curta", "language": "en"})
    assert r.status_code == 422
    assert r.json()["detail"] == "The password must have at least 8 characters"  # the language being chosen
    assert store.get_config().language == "pt"  # nothing stored on failure

    assert client.post("/api/auth/setup", json={"password": PASSWORD, "language": "en"}).status_code == 200
    cfg = store.get_config()
    assert (cfg.language, cfg.date_format, cfg.units, cfg.currency) == ("en", "dmy", "metric", "EUR")
    assert client.get("/api/auth/state").json()["language"] == "en"


def test_setup_without_language_keeps_pt(client):
    assert client.post("/api/auth/setup", json={"password": PASSWORD}).status_code == 200
    assert store.get_config().language == "pt"


def test_setup_rejects_unknown_language(client):
    r = client.post("/api/auth/setup", json={"password": PASSWORD, "language": "fr"})
    assert r.status_code == 422
    assert r.json()["detail"] == "Idioma: valor inválido"
    assert store.get_config().password_hash is None


# ---- locale settings ----------------------------------------------------------------------------------------


def test_settings_locale_defaults_and_partial_round_trip(logged):
    assert logged.get("/api/settings").json()["locale"] == {
        "language": "pt", "date_format": "dmy", "units": "metric", "currency": "EUR",
    }  # fmt: skip
    r = logged.put("/api/settings", json={"locale": {"units": "imperial", "currency": "USD"}})
    assert r.status_code == 200
    assert r.json()["locale"] == {"language": "pt", "date_format": "dmy", "units": "imperial", "currency": "USD"}
    r = logged.put("/api/settings", json={"locale": {"language": "en", "date_format": "ymd"}})
    assert r.json()["locale"] == {"language": "en", "date_format": "ymd", "units": "imperial", "currency": "USD"}
    assert logged.get("/api/settings").json()["locale"] == r.json()["locale"]
    logged.put("/api/settings", json={"refresh_min": 7})  # other settings leave the locale alone
    assert logged.get("/api/settings").json()["locale"]["language"] == "en"


def test_settings_locale_bad_values_422_in_current_language(logged):
    r = logged.put("/api/settings", json={"locale": {"currency": "JPY"}})
    assert (r.status_code, r.json()["detail"]) == (422, "Moeda: valor inválido")
    set_locale(language="en")
    r = logged.put("/api/settings", json={"locale": {"units": "parsecs"}})
    assert (r.status_code, r.json()["detail"]) == (422, "Units: invalid value")
    assert store.get_config().units == "metric"


def test_settings_locale_unknown_key_rejected(logged):
    r = logged.put("/api/settings", json={"locale": {"timezone": "UTC"}})
    assert (r.status_code, r.json()["detail"]) == (422, "timezone: campo desconhecido")
    set_locale(language="en")
    r = logged.put("/api/settings", json={"locale": {"language": "en", "timezone": "UTC"}})
    assert (r.status_code, r.json()["detail"]) == (422, "timezone: unknown field")


def test_notification_catalogue_follows_language(logged):
    types = {n["key"]: n for n in logged.get("/api/settings").json()["notification_types"]}
    assert types["charge_ended"]["label"] == "Carga terminada"
    assert types["psa_auth"]["group"] == "Falhas"
    r = logged.put("/api/settings", json={"locale": {"language": "en"}})
    types = {n["key"]: n for n in r.json()["notification_types"]}
    assert types["charge_ended"]["label"] == "Charge ended"
    assert types["charge_ended"]["description"] == "A charge ended, with kWh, cost, final battery level and duration."
    assert types["psa_auth"]["group"] == "Failures"
    assert [n["key"] for n in r.json()["notification_types"]] == [n.key for n in NOTIFICATION_TYPES]


def test_every_catalogue_entry_has_both_languages():
    for key, entry in i18n.CATALOGUE.items():
        assert set(entry) == {"pt", "en"} and all(entry.values()), key
    for n in NOTIFICATION_TYPES:
        assert {f"notif.{n.key}.label", f"notif.{n.key}.description", f"notif.group.{n.group_key}"} <= set(
            i18n.CATALOGUE
        )


# ---- HTTP errors and validation messages ---------------------------------------------------------------------


def test_http_error_details_follow_language(logged):
    assert logged.delete("/api/places/999").json()["detail"] == "Local não encontrado"
    set_locale(language="en")
    assert logged.delete("/api/places/999").json()["detail"] == "Place not found"
    assert logged.post("/api/auth/login", json={"password": "errada!!"}).json()["detail"] == "Incorrect password"
    r = logged.post("/api/control/horn", headers={CSRF_HEADER: ""})
    assert r.json()["detail"] == "Request refused: missing X-PSACC header"
    logged.post("/api/auth/logout")
    assert logged.get("/api/status").json()["detail"] == "Invalid session, please sign in"


def test_validation_messages_follow_language(logged):
    r = logged.put("/api/settings", json={"refresh_min": 0})
    assert r.json()["detail"] == "Intervalo de atualização: tem de ser pelo menos 1"
    set_locale(language="en")
    r = logged.put("/api/settings", json={"refresh_min": 0})
    assert r.json()["detail"] == "Refresh interval: must be at least 1"
    r = logged.put("/api/settings", json={"discord_webhook": "http://x"})
    assert r.json()["detail"] == "The Discord webhook must start with https://"
    place = {"name": "Casa", "kind": "home", "lat": 10.0, "lon": 20.0, "price_eur_kwh": 0.2}
    assert logged.post("/api/places", json=place).json()["detail"] == "Price: only applies to places of type other"
    place = {"name": "Casa", "kind": "other", "lat": 10.0, "lon": 20.0, "price_eur_kwh": -1}
    assert logged.post("/api/places", json=place).json()["detail"] == "Price (EUR/kWh): must be at least 0"
    set_locale(currency="GBP")
    assert logged.post("/api/places", json=place).json()["detail"] == "Price (GBP/kWh): must be at least 0"


def test_tariff_validation_follows_language():
    store.init_db("sqlite://")
    day = [Slot(start=0, end=1440, period="cheias")]
    season = Season(name="Ano", months=list(range(1, 13)), days={d: day for d in ("weekday", "saturday", "sunday")})
    with pytest.raises(ValueError, match="A tarifa tem de ter pelo menos um intervalo de vazio"):
        Tariff(name="x", seasons=[season])
    set_locale(language="en")
    with pytest.raises(ValueError, match="The tariff must have at least one off-peak interval"):
        Tariff(name="x", seasons=[season])
    with pytest.raises(ValueError, match="Ano: missing days Saturday, Sunday"):
        Tariff(name="x", seasons=[Season(name="Ano", months=list(range(1, 13)), days={"weekday": day})])


# ---- activity log, control results and status texts ---------------------------------------------------------


def test_control_result_and_activity_follow_language(logged):
    r = logged.post("/api/control/horn").json()
    assert r == {"ok": True, "message": "Buzina acionada"}
    set_locale(language="en")
    assert logged.post("/api/control/horn").json() == {"ok": True, "message": "Horn sounded"}
    logged.app.state.gateway.fail_next = 1
    assert logged.post("/api/control/lights").json() == {"ok": False, "message": "Command failed: lights"}
    messages = [a["message"] for a in logged.get("/api/activity").json()]
    assert messages[:3] == ["Command failed: lights", "Horn sounded", "Buzina acionada"]  # old rows keep theirs


def test_status_paused_reason_follows_language():
    store.init_db("sqlite://")
    assert not_home_reason("other", None) == "Fora de Casa (local desconhecido)"
    set_locale(language="en")
    assert not_home_reason("other", "Gym") == "Away from Home (Gym)"
    assert not_home_reason("unset") == "Set the Home place"


def test_decision_reasons_follow_language():
    store.init_db("sqlite://")
    car = te.snap(plugged=True, charging=False, soc=50.0)
    peak = datetime(2026, 11, 12, 19, tzinfo=settings.TZ)
    assert decide(peak, CarConfig(vin="V"), EDA_TRI_SEMANAL, car, None).reason == "Fora do vazio (ponta)"
    set_locale(language="en")
    assert decide(peak, CarConfig(vin="V"), EDA_TRI_SEMANAL, car, None).reason == "Outside off-peak (peak)"
    full = te.snap(plugged=True, charging=True, soc=85.0)
    assert decide(peak, CarConfig(vin="V"), EDA_TRI_SEMANAL, full, None).reason == "Limit of 80% reached"


def test_engine_activity_and_discord_texts_follow_language():
    store.init_db("sqlite://")
    store.save_place(Place(name="Casa", kind="home", lat=te.HOME[0], lon=te.HOME[1]))
    set_locale(language="en", currency="GBP")
    engine, gw, notifier, *_ = te.make(car=te.snap(plugged=False, charging=False, soc=40.0))
    engine.on_status(te.status(0, plugged=False, charging=False, soc=40.0))
    engine.on_status(te.status(1, plugged=True, charging=False, soc=40.0))
    assert notifier.of("cable_plugged") == ["🔌 Cable plugged in"]
    engine.on_status(te.status(2, plugged=True, charging=True, soc=41.0))
    engine.on_status(te.status(30, plugged=True, charging=True, soc=50.0))
    assert notifier.of("charge_started") == ["⚡ Charge started at Home (battery 41%)"]
    for minute in (65, 66, 67):
        engine.on_status(te.status(minute, plugged=True, charging=False, soc=60.0))
    [ended] = notifier.of("charge_ended")
    [session] = te.CAR.charge_sessions(10)
    assert ended == f"🔋 Charge ended: 8.7 kWh · £{session.cost_eur:.2f} · battery 60% · 1h 04m"
    assert "Cable plugged in" in te.messages()


def test_poller_alert_follows_language():
    store.init_db("sqlite://")
    set_locale(language="en")
    poller, gateway, _, notifier = tp.make(tp.Clock(tp.THU_0648))
    gateway.raise_next = RemoteException("otp")
    poller.run_once()
    assert notifier.alerts == ["🔑 PSACC: PSA session expired, sign in again in Settings"]


def test_discord_test_message_follows_language(monkeypatch):
    sent = []
    monkeypatch.setattr(DiscordNotifier, "_post", lambda self, url, msg: sent.append(msg) or True)
    DiscordNotifier(lambda: AppConfig(discord_webhook="https://x", language="en")).test()
    DiscordNotifier(lambda: AppConfig(discord_webhook="https://x")).test()
    assert sent == ["✅ PSACC connected to Discord", "✅ PSACC ligado ao Discord"]


# ---- formatting helpers ---------------------------------------------------------------------------------------

PT, EN = Locale(), Locale(language="en")


def test_charge_ended_text_formats_numbers_money_and_duration():
    store.init_db("sqlite://")
    s = ChargeSession(
        started_at=datetime(2026, 11, 12, 1, 0, tzinfo=UTC), ended_at=datetime(2026, 11, 12, 3, 5, tzinfo=UTC),
        place_kind="home", soc_start=40.0, soc_end=80.0, kwh=18.4, cost_eur=3.456,
    )  # fmt: skip
    assert _charge_ended_text(s) == "🔋 Carga terminada: 18,4 kWh · 3,46 € · bateria 80 % · 2h05"
    set_locale(language="en", currency="USD")
    assert _charge_ended_text(s) == "🔋 Charge ended: 18.4 kWh · $3.46 · battery 80% · 2h 05m"
    set_locale(language="pt", currency="GBP")
    assert _charge_ended_text(s.model_copy(update={"cost_eur": None})).startswith("🔋 Carga terminada: 18,4 kWh · sem")


def test_number_and_money_formatting():
    assert fmt_num(1234.5, 1, PT) == "1234,5" and fmt_num(1234.5, 1, EN) == "1234.5"
    assert fmt_num(0.25, loc=PT) == "0,25" and fmt_num(10, loc=EN) == "10" and fmt_num(0.0, loc=EN) == "0"
    assert fmt_num(-0.04, 1, EN) == "0.0"
    assert fmt_kwh(8.66, loc=PT) == "8,7 kWh" and fmt_kwh(None, loc=EN) == "? kWh"
    assert fmt_pct(80, loc=PT) == "80 %" and fmt_pct(80, loc=EN) == "80%" and fmt_pct(None, loc=EN) == "?"
    assert fmt_money(4.5, loc=PT) == "4,50 €" and fmt_money(4.5, loc=EN) == "€4.50"
    assert fmt_money(4.5, loc=Locale(language="en", currency="GBP")) == "£4.50"
    assert fmt_money(-1.2, loc=Locale(language="pt", currency="USD")) == "-1,20 $"


def test_distance_date_time_duration_formatting():
    imperial = Locale(language="en", units="imperial")
    assert fmt_distance(16.09344, loc=EN) == "16 km"
    assert fmt_distance(16.09344, 1, imperial) == "10.0 mi"
    assert fmt_distance(16.09344, 1, Locale(units="imperial")) == "10,0 mi"
    d = date(2026, 12, 1)
    assert fmt_date(d, PT) == "01/12/2026"
    assert fmt_date(d, Locale(date_format="ymd")) == "2026-12-01"
    assert fmt_date(d, Locale(date_format="mdy")) == "12/01/2026"
    assert fmt_date(datetime(2026, 12, 1, 0, 30, tzinfo=UTC), PT) == "30/11/2026"  # Azores day (UTC-1)
    assert fmt_time((7, 5)) == "07:05" and fmt_time(datetime(2026, 12, 1, 23, 0, tzinfo=UTC)) == "22:00"
    assert fmt_duration(125, PT) == "2h05" and fmt_duration(125, EN) == "2h 05m" and fmt_duration(-3, PT) == "0h00"


def test_use_language_overrides_and_unknown_key():
    store.init_db("sqlite://")
    with use_language("en"):
        assert t("http.not_found") == "Not found"
    assert t("http.not_found") == "Não encontrado"
    assert t("no.such.key") == "no.such.key"


def test_texts_default_to_pt_without_an_open_database(monkeypatch):
    monkeypatch.setattr(store, "_engine", None)
    assert t("http.not_found") == "Não encontrado"
    assert store._engine is None  # asking for a text never creates a database
