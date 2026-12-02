import json
import logging
import os
import secrets
from datetime import date, datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy import inspect, or_, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.pool import StaticPool
from sqlmodel import Field as SQLField
from sqlmodel import Session, SQLModel, create_engine, select

from . import settings
from .i18n import Currency, DateFormat, Language, Units, t
from .history.charges import ChargeSample, ChargeSession, session_kwh
from .history.cost import session_cost
from .history.trips import Trip
from .places import Place, PositionFix, distance_m
from .tariff.model import Tariff
from .tariff.presets import EDA_TRI_SEMANAL

logger = logging.getLogger(__name__)


class AppConfig(BaseModel):
    # legacy single-car fields: only seed a car's CarConfig the first time it is read (runtime uses CarConfig)
    automation_enabled: bool = True
    battery_limit_enabled: bool = True
    offset_min: int = Field(10, ge=0, le=60)
    battery_limit: int = Field(80, ge=50, le=100)
    discord_webhook: str | None = None
    discord_info: bool = False  # legacy: only the default of the "command_ok" notification (notify.py)
    notifications: dict[str, bool] = {}  # per-type switches set by the owner; missing keys take notify.py defaults
    refresh_min: int = 5
    password_hash: str | None = None
    session_secret: str = Field(default_factory=lambda: secrets.token_hex(32))
    vin: str | None = None  # the default car
    vins: list[str] = []  # every car of the PSA account, default car first (empty: from before multi-car)
    battery_capacity_kwh: float = Field(46, ge=10, le=150)  # legacy, see above
    session_epoch: int = 0  # bumped on password change: sessions issued before it stop being valid
    # locale (global): language of every server text, and how numbers/dates/distances/money are shown
    language: Language = "pt"
    date_format: DateFormat = "dmy"
    units: Units = "metric"
    currency: Currency = "EUR"  # symbol only: amounts are stored as entered, never converted


_CAR_FIELDS = {"automation_enabled", "battery_limit_enabled", "offset_min", "battery_limit", "battery_capacity_kwh"}


class CarConfig(BaseModel):
    """Per-car settings, stored in StateRow under ``car:<vin>``."""

    vin: str
    automation_enabled: bool = True
    battery_limit_enabled: bool = True
    offset_min: int = Field(10, ge=0, le=60)
    battery_limit: int = Field(80, ge=50, le=100)
    battery_capacity_kwh: float = Field(46, ge=10, le=150)  # usable capacity


ActivitySource = Literal["automation", "control"]


class Activity(BaseModel):
    at: datetime
    kind: Literal["info", "action", "error"]
    message: str
    source: ActivitySource = "automation"  # "control": a command sent from the Controlo page


class Override(BaseModel):
    started_at: datetime
    reason: str


class LastCommand(BaseModel):
    mode: Literal["charge", "defer"]
    at: datetime
    verified: bool
    attempts: int
    reason: str = ""
    alerted: bool = False  # failure alert already sent in this episode (reset on the next verified success)
    program_hour: tuple[int, int] | None = None  # (hour, minute) Azores local time sent with the command


class WorkEpisode(BaseModel):
    """The car is plugged in at Trabalho and the one "charge" of this plug-in episode was already sent."""

    charge_sent_at: datetime


class BatterySample(BaseModel):
    at: datetime
    soc: float
    charging: bool


class ConfigRow(SQLModel, table=True):
    id: int = SQLField(default=1, primary_key=True)
    data: str


class ActivityRow(SQLModel, table=True):
    id: int | None = SQLField(default=None, primary_key=True)
    at: datetime = SQLField(index=True)
    kind: str
    message: str
    source: str = "automation"
    vin: str | None = None  # None: global message (not about one car)


class StateRow(SQLModel, table=True):
    key: str = SQLField(primary_key=True)
    data: str


class BatterySampleRow(SQLModel, table=True):
    id: int | None = SQLField(default=None, primary_key=True)
    at: datetime = SQLField(index=True)
    soc: float
    charging: bool
    vin: str | None = None  # history rows: None only before the vin backfill


class HealthSampleRow(SQLModel, table=True):
    vin: str = SQLField(default="", primary_key=True)  # "" only for rows from before multi-car, until backfilled
    day: date = SQLField(primary_key=True)  # Azores local day
    value: float


class PlaceRow(SQLModel, table=True):
    id: int | None = SQLField(default=None, primary_key=True)
    name: str
    kind: str
    lat: float
    lon: float
    radius_m: int = 150
    price_eur_kwh: float | None = None


class ChargeSessionRow(SQLModel, table=True):
    id: int | None = SQLField(default=None, primary_key=True)
    started_at: datetime = SQLField(index=True)
    ended_at: datetime | None = None
    place_kind: str
    place_name: str | None = None
    soc_start: float
    soc_end: float | None = None
    kwh: float | None = None
    cost_eur: float | None = None
    price_override_eur_kwh: float | None = None
    place_price_eur_kwh: float | None = None
    partial: bool = False
    vin: str | None = None


class ChargeSampleRow(SQLModel, table=True):
    id: int | None = SQLField(default=None, primary_key=True)
    session_id: int = SQLField(index=True)
    at: datetime
    soc: float
    rate_kmh: float | None = None


class TripRow(SQLModel, table=True):
    id: int | None = SQLField(default=None, primary_key=True)
    departed_at: datetime = SQLField(index=True)
    arrived_at: datetime
    from_kind: str
    from_name: str | None = None
    to_kind: str
    to_name: str | None = None
    from_lat: float | None = None
    from_lon: float | None = None
    to_lat: float | None = None
    to_lon: float | None = None
    km: float
    soc_start: float | None = None
    soc_end: float | None = None
    kwh: float | None = None
    kwh_100km: float | None = None
    vin: str | None = None


_engine = None


def _utc(dt: datetime) -> datetime:
    """Normalise to aware UTC (naive values are assumed to be UTC)."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def init_db(url: str | None = None) -> None:
    global _engine
    url = url or f"sqlite:///{settings.DATA_DIR / 'psacc.db'}"
    kwargs = {"connect_args": {"check_same_thread": False}}
    if url in ("sqlite://", "sqlite:///:memory:"):
        kwargs["poolclass"] = StaticPool
    _engine = create_engine(url, **kwargs)
    SQLModel.metadata.create_all(_engine)
    _add_activity_source(_engine)
    _add_session_place_price(_engine)
    _add_vin_columns(_engine)
    _add_health_vin(_engine)
    _restrict_db_file(url)
    _ensure_config()
    if (vin := default_vin()) is not None:
        backfill_vin(vin)


_VIN_TABLES = ("batterysamplerow", "chargesessionrow", "triprow")  # history; activity NULL stays global


def _add_vin_columns(engine) -> None:
    """Databases from before multi-car get a nullable vin column on the history tables (filled by backfill_vin)."""
    for table in ("activityrow", *_VIN_TABLES):
        if "vin" in {c["name"] for c in inspect(engine).get_columns(table)}:
            continue
        with engine.begin() as conn:
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN vin VARCHAR"))


def _add_health_vin(engine) -> None:
    """The health table was keyed by day alone; rebuild it keyed by (vin, day), old rows with vin "" (backfilled)."""
    if "vin" in {c["name"] for c in inspect(engine).get_columns("healthsamplerow")}:
        return
    with engine.begin() as conn:  # SQLite cannot change a primary key in place
        conn.execute(text(
            "CREATE TABLE healthsamplerow_new (vin VARCHAR NOT NULL, day DATE NOT NULL, value FLOAT NOT NULL, "
            "PRIMARY KEY (vin, day))"
        ))
        conn.execute(text(
            "INSERT INTO healthsamplerow_new (vin, day, value) SELECT '', day, value FROM healthsamplerow"
        ))
        conn.execute(text("DROP TABLE healthsamplerow"))
        conn.execute(text("ALTER TABLE healthsamplerow_new RENAME TO healthsamplerow"))


def backfill_vin(vin: str) -> None:
    """Give the default car the history rows recorded before multi-car (idempotent)."""
    if _engine is None:
        init_db()
    with _engine.begin() as conn:
        for table in _VIN_TABLES:
            conn.execute(text(f"UPDATE {table} SET vin = :vin WHERE vin IS NULL"), {"vin": vin})
        conn.execute(text("UPDATE OR IGNORE healthsamplerow SET vin = :vin WHERE vin = ''"), {"vin": vin})


def _add_activity_source(engine) -> None:
    """Databases created before activity entries had a source get the column (existing rows: automation)."""
    if "source" in {c["name"] for c in inspect(engine).get_columns("activityrow")}:
        return
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE activityrow ADD COLUMN source VARCHAR NOT NULL DEFAULT 'automation'"))


def _add_session_place_price(engine) -> None:
    """Databases created before the place price was frozen on the session get the column (existing rows: none)."""
    if "place_price_eur_kwh" in {c["name"] for c in inspect(engine).get_columns("chargesessionrow")}:
        return
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE chargesessionrow ADD COLUMN place_price_eur_kwh FLOAT"))


def _restrict_db_file(url: str) -> None:
    """The database holds the password hash and the session secret: owner-only (best effort; on Windows chmod
    only toggles the read-only flag, and 0o600 keeps the file writable)."""
    prefix = "sqlite:///"
    if not url.startswith(prefix) or url == "sqlite:///:memory:":
        return
    try:
        os.chmod(url[len(prefix):], 0o600)
    except OSError as exc:
        logger.warning("could not restrict the database permissions: %s", type(exc).__name__)


def _ensure_config() -> None:
    """Create the config row (with its random session secret) if absent; a concurrent creator wins cleanly."""
    with _session() as s:
        if s.get(ConfigRow, 1) is not None:
            return
        s.add(ConfigRow(id=1, data=AppConfig().model_dump_json()))
        try:
            s.commit()
        except IntegrityError:
            s.rollback()  # another process/thread inserted it first: keep theirs


def is_open() -> bool:
    """The database was initialised (``init_db``); nothing is created by asking."""
    return _engine is not None


def _session() -> Session:
    if _engine is None:
        init_db()
    return Session(_engine)


def get_config() -> AppConfig:
    for _ in range(2):
        with _session() as s:
            row = s.get(ConfigRow, 1)
            if row:
                return AppConfig.model_validate_json(row.data)
        _ensure_config()  # only if the row was deleted behind our back
    raise RuntimeError("config row could not be created")


def save_config(cfg: AppConfig) -> None:
    with _session() as s:
        s.merge(ConfigRow(id=1, data=cfg.model_dump_json()))
        s.commit()


def default_vin() -> str | None:
    cfg = get_config()
    return cfg.vin or (cfg.vins[0] if cfg.vins else None)


def get_car_config(vin: str) -> CarConfig:
    """The car's settings, stored on first read: the default car (or any car while none is known) is seeded from the
    legacy AppConfig fields, so the car of a single-car install keeps its settings; other cars start from defaults
    (their battery capacity differs anyway)."""
    cfg = _get_state(f"car:{vin}", CarConfig)
    if cfg is None:
        default = default_vin()
        legacy = get_config().model_dump(include=_CAR_FIELDS) if default in (None, vin) else {}
        cfg = CarConfig(vin=vin, **legacy)
        save_car_config(cfg)
    return cfg


def save_car_config(cfg: CarConfig) -> None:
    _set_state(f"car:{cfg.vin}", cfg)


def _psa_path():
    return settings.DATA_DIR / "psa.json"


def get_psa() -> dict | None:
    try:
        return json.loads(_psa_path().read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except json.JSONDecodeError:
        logger.warning("psa.json is corrupt, ignoring it")
        return None


def save_psa(d: dict) -> None:
    path = _psa_path()
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(d, f)
        f.flush()
        os.fsync(f.fileno())  # tokens rotate: a power cut must not leave a spent or empty psa.json
    os.replace(tmp, path)


def log_activity(
    kind: Literal["info", "action", "error"],
    message: str,
    at: datetime | None = None,
    source: ActivitySource = "automation",
    vin: str | None = None,
) -> None:
    """``vin`` None: a global message, shown for every car."""
    at = at or datetime.now(timezone.utc)
    with _session() as s:
        s.add(ActivityRow(at=_utc(at), kind=kind, message=message, source=source, vin=vin))
        s.commit()


def recent_activity(limit: int = 50, vin: str | None = None) -> list[Activity]:
    """Newest first: the car's entries plus the global ones (every entry when ``vin`` is None)."""
    with _session() as s:
        q = select(ActivityRow)
        if vin is not None:
            q = q.where(or_(ActivityRow.vin == vin, ActivityRow.vin.is_(None)))
        rows = s.exec(q.order_by(ActivityRow.at.desc(), ActivityRow.id.desc()).limit(limit)).all()
        return [Activity(at=_utc(r.at), kind=r.kind, message=r.message, source=r.source) for r in rows]


def _get_state(key: str, model):
    with _session() as s:
        row = s.get(StateRow, key)
        return model.model_validate_json(row.data) if row else None


def _set_state(key: str, value: BaseModel | None) -> None:
    with _session() as s:
        if value is None:
            row = s.get(StateRow, key)
            if row:
                s.delete(row)
        else:
            s.merge(StateRow(key=key, data=value.model_dump_json()))
        s.commit()


def _get_car_state(key: str, vin: str, model):
    """Per-car state under ``<key>:<vin>``; the default car falls back to the single-car key ``<key>``."""
    value = _get_state(f"{key}:{vin}", model)
    if value is None and vin == default_vin():
        value = _get_state(key, model)
    return value


def _set_car_state(key: str, vin: str, value: BaseModel | None) -> None:
    _set_state(f"{key}:{vin}", value)
    if vin == default_vin():
        _set_state(key, None)  # migrated: the legacy key must not resurface once the per-car one is cleared


def get_override(vin: str) -> Override | None:
    return _get_car_state("override", vin, Override)


def set_override(vin: str, o: Override | None) -> None:
    _set_car_state("override", vin, o)


def get_last_command(vin: str) -> LastCommand | None:
    return _get_car_state("last_command", vin, LastCommand)


def set_last_command(vin: str, c: LastCommand | None) -> None:
    _set_car_state("last_command", vin, c)


def get_tariff() -> Tariff:
    return _get_state("tariff", Tariff) or EDA_TRI_SEMANAL


def save_tariff(t: Tariff) -> None:
    _set_state("tariff", t)


def add_battery_sample(vin: str, at: datetime, soc: float, charging: bool) -> None:
    with _session() as s:
        s.add(BatterySampleRow(at=_utc(at), soc=soc, charging=charging, vin=vin))
        s.commit()


def battery_samples(vin: str, since: datetime) -> list[BatterySample]:
    with _session() as s:
        q = select(BatterySampleRow).where(BatterySampleRow.vin == vin, BatterySampleRow.at >= _utc(since))
        rows = s.exec(q.order_by(BatterySampleRow.at)).all()
        return [BatterySample(at=_utc(r.at), soc=r.soc, charging=r.charging) for r in rows]


def add_health_sample(vin: str, day: date, value: float) -> None:
    """One battery-health sample per car and (Azores) day: a later value for the same day replaces it."""
    with _session() as s:
        s.merge(HealthSampleRow(vin=vin, day=day, value=value))
        s.commit()


def health_samples(vin: str) -> list[tuple[date, float]]:
    with _session() as s:
        q = select(HealthSampleRow).where(HealthSampleRow.vin == vin).order_by(HealthSampleRow.day)
        return [(r.day, r.value) for r in s.exec(q).all()]


def _place(row: PlaceRow) -> Place:
    return Place(**row.model_dump())


def list_places() -> list[Place]:
    with _session() as s:
        return [_place(r) for r in s.exec(select(PlaceRow).order_by(PlaceRow.id)).all()]


def save_place(p: Place) -> Place:
    """Insert (no id) or update; at most one home and one work place."""
    with _session() as s:
        if p.kind in ("home", "work"):
            clash = s.exec(select(PlaceRow).where(PlaceRow.kind == p.kind, PlaceRow.id != p.id)).first()
            if clash is not None:
                raise ValueError(t("places.home_exists" if p.kind == "home" else "places.work_exists"))
        row = PlaceRow(**p.model_dump())
        row = s.merge(row)
        s.commit()
        s.refresh(row)  # commit expires the instance
        return _place(row)


def delete_place(place_id: int) -> bool:
    with _session() as s:
        row = s.get(PlaceRow, place_id)
        if row is None:
            return False
        s.delete(row)
        s.commit()
        return True


def get_position_fix(vin: str) -> PositionFix | None:
    return _get_car_state("position_fix", vin, PositionFix)


def set_position_fix(vin: str, fix: PositionFix | None) -> None:
    _set_car_state("position_fix", vin, fix)


def get_work_episode(vin: str) -> WorkEpisode | None:
    return _get_car_state("work_episode", vin, WorkEpisode)


def set_work_episode(vin: str, e: WorkEpisode | None) -> None:
    _set_car_state("work_episode", vin, e)


def _charge_session(row: ChargeSessionRow) -> ChargeSession:
    d = row.model_dump()
    d["started_at"] = _utc(row.started_at)
    d["ended_at"] = _utc(row.ended_at) if row.ended_at else None
    return ChargeSession(**d)


def save_charge_session(vin: str, c: ChargeSession) -> ChargeSession:
    """Insert (no id) or update."""
    with _session() as s:
        row = s.merge(ChargeSessionRow(**c.model_dump(), vin=vin))
        s.commit()
        s.refresh(row)
        return _charge_session(row)


def open_charge_session(vin: str) -> ChargeSession | None:
    with _session() as s:
        q = select(ChargeSessionRow).where(ChargeSessionRow.vin == vin, ChargeSessionRow.ended_at.is_(None))
        row = s.exec(q.order_by(ChargeSessionRow.started_at.desc())).first()
        return _charge_session(row) if row else None


def charge_sessions(vin: str, limit: int, offset: int = 0) -> list[ChargeSession]:
    """Newest first."""
    with _session() as s:
        q = select(ChargeSessionRow).where(ChargeSessionRow.vin == vin)
        q = q.order_by(ChargeSessionRow.started_at.desc()).offset(offset).limit(limit)
        return [_charge_session(r) for r in s.exec(q).all()]


def charge_sessions_between(vin: str, start: datetime, end: datetime) -> list[ChargeSession]:
    """Sessions started in [start, end), newest first."""
    with _session() as s:
        q = select(ChargeSessionRow).where(
            ChargeSessionRow.vin == vin,
            ChargeSessionRow.started_at >= _utc(start),
            ChargeSessionRow.started_at < _utc(end),
        )
        return [_charge_session(r) for r in s.exec(q.order_by(ChargeSessionRow.started_at.desc())).all()]


def get_charge_session(vin: str, session_id: int) -> ChargeSession | None:
    """None also when the session belongs to another car (session ids are global)."""
    with _session() as s:
        row = s.get(ChargeSessionRow, session_id)
        return _charge_session(row) if row is not None and row.vin == vin else None


def add_charge_sample(session_id: int, at: datetime, soc: float, rate_kmh: float | None) -> None:
    with _session() as s:
        same = select(ChargeSampleRow).where(ChargeSampleRow.session_id == session_id, ChargeSampleRow.at == _utc(at))
        if s.exec(same).first() is not None:
            return  # e.g. the first snapshot after a restart repeats the last stored one
        s.add(ChargeSampleRow(session_id=session_id, at=_utc(at), soc=soc, rate_kmh=rate_kmh))
        s.commit()


def charge_samples(session_id: int) -> list[ChargeSample]:
    with _session() as s:
        q = select(ChargeSampleRow).where(ChargeSampleRow.session_id == session_id).order_by(ChargeSampleRow.at)
        return [ChargeSample(**{**r.model_dump(), "at": _utc(r.at)}) for r in s.exec(q).all()]


def _other_place_price(name: str | None) -> float | None:
    return next((p.price_eur_kwh for p in list_places() if p.name == name and p.kind == "other"), None)


def _priced(c: ChargeSession, capacity: float) -> ChargeSession:
    if c.place_kind == "other" and c.place_price_eur_kwh is None:  # row from before the price was stored
        c = c.model_copy(update={"place_price_eur_kwh": _other_place_price(c.place_name)})
    samples = charge_samples(c.id) if c.id is not None else []
    cost = session_cost(c, samples, get_tariff(), capacity, c.place_price_eur_kwh)
    return c.model_copy(update={"cost_eur": cost})


def refresh_session_cost(vin: str, c: ChargeSession) -> ChargeSession:
    """Live (open or just ended) session: kwh from the car's capacity in force now and, for an "other" place, that
    place's current price (kept when the place is gone), then the cost. Persisted by the caller; once the session
    has ended this is never called again, so later capacity or place changes do not rewrite history."""
    capacity = get_car_config(vin).battery_capacity_kwh
    if c.soc_end is not None:
        c = c.model_copy(update={"kwh": session_kwh(c.soc_start, c.soc_end, capacity)})
    if c.place_kind == "other":
        price = _other_place_price(c.place_name)
        if price is not None:
            c = c.model_copy(update={"place_price_eur_kwh": price})
    return _priced(c, capacity)


def set_session_price(vin: str, session_id: int, eur_kwh: float | None) -> ChargeSession | None:
    """Set (or clear, with None) the session's EUR/kWh override and recompute its cost (None: not this car's)."""
    with _session() as s:
        row = s.get(ChargeSessionRow, session_id)
        if row is None or row.vin != vin:
            return None
        row.price_override_eur_kwh = eur_kwh
        s.add(row)
        s.commit()
        s.refresh(row)
        c = _charge_session(row)
    # kwh and place price stay as frozen
    return save_charge_session(vin, _priced(c, get_car_config(vin).battery_capacity_kwh))


def _trip(row: TripRow) -> Trip:
    return Trip(**{**row.model_dump(), "departed_at": _utc(row.departed_at), "arrived_at": _utc(row.arrived_at)})


def save_trip(vin: str, t: Trip) -> Trip:
    with _session() as s:
        row = s.merge(TripRow(**t.model_dump(), vin=vin))
        s.commit()
        s.refresh(row)
        return _trip(row)


def label_trips(place: Place) -> int:
    """Give `place` to trip ends that were outside every place ("other", no name) and fall within its radius.

    Only fills blanks: named ends and "unknown" ends (stale position) are left as recorded. Returns ends changed."""
    changed = 0
    with _session() as s:
        # ponytail: scans every car's unnamed trips (places are shared); add a lat/lon index if it ever drags
        rows = s.exec(select(TripRow).where(or_(TripRow.from_name.is_(None), TripRow.to_name.is_(None)))).all()
        for row in rows:
            for end in ("from", "to"):
                lat, lon = getattr(row, f"{end}_lat"), getattr(row, f"{end}_lon")
                if getattr(row, f"{end}_kind") != "other" or getattr(row, f"{end}_name") is not None:
                    continue
                if lat is None or lon is None or distance_m(lat, lon, place.lat, place.lon) > place.radius_m:
                    continue
                setattr(row, f"{end}_kind", place.kind)
                setattr(row, f"{end}_name", place.name)
                s.add(row)
                changed += 1
        s.commit()
    return changed


def delete_trip(vin: str, trip_id: int) -> bool:
    """False also when the trip belongs to another car (trip ids are global)."""
    with _session() as s:
        row = s.get(TripRow, trip_id)
        if row is None or row.vin != vin:
            return False
        s.delete(row)
        s.commit()
        return True


def trips(vin: str, limit: int, offset: int = 0) -> list[Trip]:
    """Newest first."""
    with _session() as s:
        q = select(TripRow).where(TripRow.vin == vin)
        q = q.order_by(TripRow.departed_at.desc()).offset(offset).limit(limit)
        return [_trip(r) for r in s.exec(q).all()]


class CarStore:
    """The per-car store functions bound to one car (engine, poller and API use it instead of passing the vin)."""

    def __init__(self, vin: str):
        self.vin = vin

    def get_car_config(self) -> CarConfig:
        return get_car_config(self.vin)

    def save_car_config(self, cfg: CarConfig) -> None:
        save_car_config(cfg.model_copy(update={"vin": self.vin}))

    def get_override(self) -> Override | None:
        return get_override(self.vin)

    def set_override(self, o: Override | None) -> None:
        set_override(self.vin, o)

    def get_last_command(self) -> LastCommand | None:
        return get_last_command(self.vin)

    def set_last_command(self, c: LastCommand | None) -> None:
        set_last_command(self.vin, c)

    def get_position_fix(self) -> PositionFix | None:
        return get_position_fix(self.vin)

    def set_position_fix(self, fix: PositionFix | None) -> None:
        set_position_fix(self.vin, fix)

    def get_work_episode(self) -> WorkEpisode | None:
        return get_work_episode(self.vin)

    def set_work_episode(self, e: WorkEpisode | None) -> None:
        set_work_episode(self.vin, e)

    def log_activity(
        self,
        kind: Literal["info", "action", "error"],
        message: str,
        at: datetime | None = None,
        source: ActivitySource = "automation",
    ) -> None:
        log_activity(kind, message, at=at, source=source, vin=self.vin)

    def recent_activity(self, limit: int = 50) -> list[Activity]:
        return recent_activity(limit, vin=self.vin)

    def add_battery_sample(self, at: datetime, soc: float, charging: bool) -> None:
        add_battery_sample(self.vin, at, soc, charging)

    def battery_samples(self, since: datetime) -> list[BatterySample]:
        return battery_samples(self.vin, since)

    def add_health_sample(self, day: date, value: float) -> None:
        add_health_sample(self.vin, day, value)

    def health_samples(self) -> list[tuple[date, float]]:
        return health_samples(self.vin)

    def save_charge_session(self, c: ChargeSession) -> ChargeSession:
        return save_charge_session(self.vin, c)

    def open_charge_session(self) -> ChargeSession | None:
        return open_charge_session(self.vin)

    def charge_sessions(self, limit: int, offset: int = 0) -> list[ChargeSession]:
        return charge_sessions(self.vin, limit, offset)

    def charge_sessions_between(self, start: datetime, end: datetime) -> list[ChargeSession]:
        return charge_sessions_between(self.vin, start, end)

    def get_charge_session(self, session_id: int) -> ChargeSession | None:
        return get_charge_session(self.vin, session_id)

    def add_charge_sample(self, session_id: int, at: datetime, soc: float, rate_kmh: float | None) -> None:
        add_charge_sample(session_id, at, soc, rate_kmh)

    def charge_samples(self, session_id: int) -> list[ChargeSample]:
        return charge_samples(session_id) if self.get_charge_session(session_id) is not None else []

    def refresh_session_cost(self, c: ChargeSession) -> ChargeSession:
        return refresh_session_cost(self.vin, c)

    def set_session_price(self, session_id: int, eur_kwh: float | None) -> ChargeSession | None:
        return set_session_price(self.vin, session_id, eur_kwh)

    def save_trip(self, t: Trip) -> Trip:
        return save_trip(self.vin, t)

    def trips(self, limit: int, offset: int = 0) -> list[Trip]:
        return trips(self.vin, limit, offset)

    def delete_trip(self, trip_id: int) -> bool:
        return delete_trip(self.vin, trip_id)


def for_car(vin: str) -> CarStore:
    return CarStore(vin)
