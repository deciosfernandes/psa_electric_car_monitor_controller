"""Several cars of one PSA account: per-car config and state, history isolation, car selection in the API."""

import dataclasses
import sqlite3
from datetime import date, datetime, timezone

import pytest
from fastapi.testclient import TestClient

from psacc import settings, store
from psacc.api import CarNotifier
from psacc.fake_gateway import FakeGateway, default_snapshot
from psacc.history.charges import ChargeSession
from psacc.main import CSRF_HEADER, create_app
from psacc.store import AppConfig, CarConfig, Override

PASSWORD = "segredo123"
UTC = timezone.utc


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", tmp_path)
    monkeypatch.delenv("PSACC_STATIC_DIR", raising=False)
    monkeypatch.delenv("PSACC_FAKE", raising=False)


def two_cars() -> dict[str, FakeGateway]:
    return {
        "VINA": FakeGateway(dataclasses.replace(default_snapshot("VINA"), soc=70.0), name="Peugeot e-208"),
        "VINB": FakeGateway(dataclasses.replace(default_snapshot("VINB"), soc=30.0, plugged=False),
                            name="Peugeot e-2008"),
    }


@pytest.fixture
def gateways():
    return two_cars()


@pytest.fixture
def client(gateways):
    with TestClient(create_app("sqlite://", lambda: gateways), headers={CSRF_HEADER: "1"}) as c:
        assert c.post("/api/auth/setup", json={"password": PASSWORD}).status_code == 200
        yield c


def car_b(**kw):
    return {"X-PSACC-VIN": "VINB", **kw}


# ---- store ----------------------------------------------------------------------------------------------


def test_car_config_seeded_from_legacy_config_for_the_default_car():
    store.init_db("sqlite://")
    store.save_config(AppConfig(vin="VINA", offset_min=25, battery_limit=90, battery_capacity_kwh=60,
                                automation_enabled=False))
    a = store.get_car_config("VINA")
    assert (a.offset_min, a.battery_limit, a.battery_capacity_kwh, a.automation_enabled) == (25, 90, 60, False)
    assert store.get_car_config("VINB") == CarConfig(vin="VINB")  # another car starts from the defaults
    store.save_config(AppConfig(vin="VINA", offset_min=5))
    assert store.get_car_config("VINA").offset_min == 25  # stored on first read: no longer follows AppConfig


def test_legacy_state_key_fallback_for_the_default_car():
    store.init_db("sqlite://")
    store.save_config(AppConfig(vin="VINA"))
    legacy = Override(started_at=datetime(2026, 11, 1, tzinfo=UTC), reason="manual")
    store._set_state("override", legacy)  # written by the single-car version
    a, b = store.for_car("VINA"), store.for_car("VINB")
    assert a.get_override() == legacy
    assert b.get_override() is None
    a.set_override(None)
    assert a.get_override() is None  # the legacy key does not resurface
    assert store._get_state("override", Override) is None


def test_old_database_gets_vin_columns_and_backfill(tmp_path):
    path = tmp_path / "old.db"
    con = sqlite3.connect(path)
    con.executescript(
        """
        CREATE TABLE configrow (id INTEGER PRIMARY KEY, data VARCHAR NOT NULL);
        CREATE TABLE activityrow (id INTEGER PRIMARY KEY, at DATETIME NOT NULL, kind VARCHAR NOT NULL,
            message VARCHAR NOT NULL);
        CREATE TABLE batterysamplerow (id INTEGER PRIMARY KEY, at DATETIME NOT NULL, soc FLOAT NOT NULL,
            charging BOOLEAN NOT NULL);
        CREATE TABLE healthsamplerow (day DATE PRIMARY KEY, value FLOAT NOT NULL);
        CREATE TABLE chargesessionrow (id INTEGER PRIMARY KEY, started_at DATETIME NOT NULL, ended_at DATETIME,
            place_kind VARCHAR NOT NULL, place_name VARCHAR, soc_start FLOAT NOT NULL, soc_end FLOAT, kwh FLOAT,
            cost_eur FLOAT, price_override_eur_kwh FLOAT, partial BOOLEAN NOT NULL);
        CREATE TABLE triprow (id INTEGER PRIMARY KEY, departed_at DATETIME NOT NULL, arrived_at DATETIME NOT NULL,
            from_kind VARCHAR NOT NULL, from_name VARCHAR, to_kind VARCHAR NOT NULL, to_name VARCHAR,
            from_lat FLOAT, from_lon FLOAT, to_lat FLOAT, to_lon FLOAT, km FLOAT NOT NULL, soc_start FLOAT,
            soc_end FLOAT, kwh FLOAT, kwh_100km FLOAT);
        INSERT INTO activityrow (at, kind, message) VALUES ('2026-11-01 10:00:00', 'info', 'old');
        INSERT INTO batterysamplerow (at, soc, charging) VALUES ('2026-11-01 10:00:00', 55, 0);
        INSERT INTO healthsamplerow (day, value) VALUES ('2026-11-01', 96);
        INSERT INTO chargesessionrow (started_at, ended_at, place_kind, soc_start, soc_end, kwh, partial)
            VALUES ('2026-11-01 01:00:00', '2026-11-01 05:00:00', 'home', 20, 80, 27.6, 0);
        INSERT INTO triprow (departed_at, arrived_at, from_kind, to_kind, km)
            VALUES ('2026-11-01 08:00:00', '2026-11-01 08:30:00', 'home', 'work', 20);
        """
    )
    con.execute("INSERT INTO configrow (id, data) VALUES (1, ?)", (AppConfig(vin="VINA").model_dump_json(),))
    con.commit()
    con.close()

    store.init_db(f"sqlite:///{path}")
    a, b = store.for_car("VINA"), store.for_car("VINB")
    since = datetime(2026, 1, 1, tzinfo=UTC)
    assert [s.soc for s in a.battery_samples(since)] == [55]
    assert a.health_samples() == [(date(2026, 11, 1), 96)]
    assert [c.kwh for c in a.charge_sessions(10)] == [27.6]
    assert [t.km for t in a.trips(10)] == [20]
    assert (b.battery_samples(since), b.health_samples(), b.charge_sessions(10), b.trips(10)) == ([], [], [], [])
    assert [x.message for x in b.recent_activity()] == ["old"]  # activity stays global (vin NULL)
    b.add_health_sample(date(2026, 11, 1), 90)  # same day, other car: the key is now (vin, day)
    assert b.health_samples() == [(date(2026, 11, 1), 90)]


# ---- API --------------------------------------------------------------------------------------------------


def test_cars_lists_every_car_default_first(client):
    cars = client.get("/api/cars").json()
    assert [(c["vin"], c["name"], c["default"]) for c in cars] == [
        ("VINA", "Peugeot e-208", True),
        ("VINB", "Peugeot e-2008", False),
    ]
    assert set(cars[0]) == {"vin", "name", "soc", "plugged", "charging", "default"}
    assert client.get("/api/setup/state").json()["vins"] == ["VINA", "VINB"]


def test_cars_requires_login(gateways):
    with TestClient(create_app("sqlite://", lambda: gateways)) as c:
        assert c.get("/api/cars").status_code == 401


def test_default_car_follows_stored_vin(gateways, tmp_path):
    url = f"sqlite:///{tmp_path / 'psacc.db'}"
    store.init_db(url)
    store.save_config(AppConfig(vin="VINB"))
    with TestClient(create_app(url, lambda: gateways), headers={CSRF_HEADER: "1"}) as c:
        c.post("/api/auth/setup", json={"password": PASSWORD})
        assert [x["vin"] for x in c.get("/api/cars").json()] == ["VINB", "VINA"]
        assert c.app.state.gateway is gateways["VINB"]


def test_header_selects_car_for_status_and_automation(client):
    assert client.get("/api/status").json()["vin"] == "VINA"
    assert client.get("/api/status", headers=car_b()).json()["vin"] == "VINB"
    assert client.get("/api/status", headers={"X-PSACC-VIN": "NOPE"}).json()["vin"] == "VINA"  # unknown: default

    body = {"enabled": False, "offset_min": 30, "battery_limit": 70, "battery_limit_enabled": True}
    assert client.put("/api/automation", json=body, headers=car_b()).status_code == 200
    assert client.get("/api/automation", headers=car_b()).json()["offset_min"] == 30
    assert client.get("/api/automation").json()["offset_min"] == 10  # car A untouched
    automation = client.get("/api/status", headers=car_b()).json()["automation"]
    assert (automation["enabled"], automation["battery_limit"]) == (False, 70)

    base = {"discord_info": False, "refresh_min": 5}
    client.put("/api/settings", json={**base, "battery_capacity_kwh": 64}, headers=car_b())
    assert client.get("/api/settings", headers=car_b()).json()["battery_capacity_kwh"] == 64
    assert client.get("/api/settings").json()["battery_capacity_kwh"] == 46


def test_history_is_per_car(client):
    session = ChargeSession(
        started_at=datetime(2026, 11, 1, 1, tzinfo=UTC), ended_at=datetime(2026, 11, 1, 5, tzinfo=UTC),
        place_kind="work", soc_start=20, soc_end=60, kwh=18.4, cost_eur=0.0,
    )
    a_id = store.for_car("VINA").save_charge_session(session).id
    b_id = store.for_car("VINB").save_charge_session(session.model_copy(update={"kwh": 10.0})).id
    assert [c["id"] for c in client.get("/api/charges").json()] == [a_id]
    assert [c["id"] for c in client.get("/api/charges", headers=car_b()).json()] == [b_id]
    assert client.get("/api/charges/summary", params={"month": "2026-11"}, headers=car_b()).json()["kwh"] == 10.0
    # session ids are global: another car's id is not found
    assert client.get(f"/api/charges/{a_id}/samples", headers=car_b()).status_code == 404
    assert client.put(f"/api/charges/{a_id}/price", json={"eur_kwh": 0.2}, headers=car_b()).status_code == 404
    assert client.get(f"/api/charges/{a_id}/samples").status_code == 200


def test_activity_shows_the_car_and_global_entries(client):
    store.log_activity("info", "global")
    store.for_car("VINA").log_activity("info", "only A")
    store.for_car("VINB").log_activity("info", "only B")
    messages = [a["message"] for a in client.get("/api/activity", headers=car_b()).json()]
    assert "only B" in messages and "global" in messages and "only A" not in messages


def test_commands_go_to_the_selected_car_only(client, gateways):
    assert client.post("/api/control/horn", headers=car_b()).json()["ok"] is True
    assert ("horn",) in gateways["VINB"].calls
    assert ("horn",) not in gateways["VINA"].calls
    client.post("/api/control/charge-now")  # car A (plugged in)
    assert any(c[0] == "set_charge_mode" for c in gateways["VINA"].calls)
    assert not any(c[0] == "set_charge_mode" for c in gateways["VINB"].calls)
    assert store.for_car("VINA").get_override() is not None
    assert store.for_car("VINB").get_override() is None


def test_runtimes_are_isolated_per_car(client, gateways):
    runtimes = client.app.state.cars
    for vin in ("VINA", "VINB"):
        rt = runtimes[vin]
        assert rt.gateway is gateways[vin]
        assert rt.engine.gateway is gateways[vin] and rt.poller.gateway is gateways[vin]
        assert rt.engine.cars.vin == vin and rt.poller.cars.vin == vin
    assert runtimes["VINA"].poller.health_alerts and not runtimes["VINB"].poller.health_alerts
    assert client.app.state.engine is runtimes["VINA"].engine  # backward-compatible default car


def test_car_messages_are_prefixed_with_the_car_name(client):
    sent = []

    class Rec:
        def alert(self, msg):
            sent.append(msg)

        def info(self, msg):
            sent.append(msg)

    notifier = client.app.state.cars["VINB"].engine.notifier
    assert isinstance(notifier, CarNotifier)
    CarNotifier(Rec(), "Peugeot e-2008: ").info("Carga iniciada")
    assert sent == ["Peugeot e-2008: Carga iniciada"]


def test_fake_mode_has_two_cars(monkeypatch):
    monkeypatch.setenv("PSACC_FAKE", "1")
    with TestClient(create_app("sqlite://", None), headers={CSRF_HEADER: "1"}) as c:
        c.post("/api/auth/setup", json={"password": PASSWORD})
        cars = c.get("/api/cars").json()
        assert [x["vin"] for x in cars] == ["FAKEVIN1", "FAKEVIN2"]
        assert [x["name"] for x in cars] == ["Peugeot e-208", "Peugeot e-2008"]
        assert c.app.state.cars["FAKEVIN1"].gateway.snap.soc != c.app.state.cars["FAKEVIN2"].gateway.snap.soc
