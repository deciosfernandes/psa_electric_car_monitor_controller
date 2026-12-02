from datetime import UTC, date, datetime, time, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from .. import i18n
from ..store import CarStore
from . import TZ, require_car, to_json

router = APIRouter(prefix="/api")

_ALL = 1_000_000  # history is kept forever and is small (a car or two): aggregate in Python
_CAR = Depends(require_car)  # every history endpoint is about the selected car


class Price(BaseModel):
    eur_kwh: float | None = Field(ge=0, le=10)  # null clears the override


def _month(dt: datetime) -> str:
    return dt.astimezone(TZ).strftime("%Y-%m")


def _month_bounds(month: str) -> tuple[datetime, datetime]:
    """[start, end) of an Azores calendar month, as UTC."""
    year, mon = int(month[:4]), int(month[5:])
    start = datetime(year, mon, 1, tzinfo=TZ)
    end = datetime(year + (mon == 12), mon % 12 + 1, 1, tzinfo=TZ)
    return start.astimezone(UTC), end.astimezone(UTC)


def _l100(km: float, kwh: float) -> float | None:
    return kwh / km * 100 if km > 0 else None


_MONTH = r"^\d{4}-(0[1-9]|1[0-2])$"


@router.get("/charges")
def charges(
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    month: str | None = Query(None, pattern=_MONTH),
    cars: CarStore = _CAR,
) -> list:
    """Newest first; `month` (Azores, YYYY-MM) limits to sessions started in it. kwh and cost are frozen at the end."""
    if month is None:
        return to_json(cars.charge_sessions(limit, offset))
    return to_json(cars.charge_sessions_between(*_month_bounds(month))[offset : offset + limit])


@router.get("/charges/summary")
def charges_summary(month: str | None = Query(None, pattern=_MONTH), cars: CarStore = _CAR) -> dict:
    month = month or _month(datetime.now(UTC))
    rows = cars.charge_sessions_between(*_month_bounds(month))
    kwh = sum(c.kwh or 0.0 for c in rows)
    home = [c for c in rows if c.place_kind == "home"]
    home_kwh = sum(c.kwh or 0.0 for c in home)
    work_kwh = sum(c.kwh or 0.0 for c in rows if c.place_kind == "work")
    priced = [c for c in home if c.cost_eur is not None and c.kwh]  # unknown price is not 0 EUR
    priced_kwh = sum(c.kwh for c in priced)
    return {
        "kwh": kwh,
        "cost_eur": sum(c.cost_eur or 0.0 for c in rows),
        "work_pct": work_kwh / kwh * 100 if kwh > 0 else 0.0,
        "home_pct": home_kwh / kwh * 100 if kwh > 0 else 0.0,
        "avg_home_eur_kwh": sum(c.cost_eur for c in priced) / priced_kwh if priced_kwh > 0 else None,
        "unpriced": sum(1 for c in rows if c.cost_eur is None),  # counted as 0 EUR in cost_eur
        "partial": sum(1 for c in rows if c.partial),
    }


class Recalculate(BaseModel):
    since: date  # Azores calendar day; sessions started on or after it


@router.post("/charges/recalculate")
def recalculate(body: Recalculate, cars: CarStore = _CAR) -> dict:
    """Explicit rewrite of frozen history: kWh, "other" place price and cost of every ended session since `since`,
    with the capacity, place prices and tariff (incl. IVA) in force now. Price overrides are kept."""
    start = datetime.combine(body.since, time(), TZ).astimezone(UTC)
    if start > datetime.now(UTC):
        raise HTTPException(status_code=422, detail=i18n.t("history.future_date"))
    ended = [c for c in cars.charge_sessions_between(start, datetime.now(UTC) + timedelta(days=1)) if c.ended_at]
    for c in ended:
        cars.save_charge_session(cars.refresh_session_cost(c))
    return {"updated": len(ended)}


@router.get("/charges/{session_id}/samples")
def charge_samples(session_id: int, cars: CarStore = _CAR) -> list:
    if cars.get_charge_session(session_id) is None:
        raise HTTPException(status_code=404, detail=i18n.t("history.charge_not_found"))
    return to_json(cars.charge_samples(session_id))


@router.put("/charges/{session_id}/price")
def set_price(session_id: int, body: Price, cars: CarStore = _CAR) -> dict:
    c = cars.set_session_price(session_id, body.eur_kwh)
    if c is None:
        raise HTTPException(status_code=404, detail=i18n.t("history.charge_not_found"))
    return to_json(c)


@router.get("/trips")
def trips(
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    month: str | None = Query(None, pattern=_MONTH),
    cars: CarStore = _CAR,
) -> list:
    """Newest first; `month` (Azores, YYYY-MM) limits to trips that departed in it."""
    if month is None:
        return to_json(cars.trips(limit, offset))
    lo, hi = _month_bounds(month)
    rows = [t for t in cars.trips(_ALL) if lo <= t.departed_at.replace(tzinfo=t.departed_at.tzinfo or UTC) < hi]
    return to_json(rows[offset : offset + limit])


@router.delete("/trips/{trip_id}")
def delete_trip(trip_id: int, cars: CarStore = _CAR) -> dict:
    """For trips the detector got wrong (e.g. several legs joined): they cannot be recomputed."""
    if not cars.delete_trip(trip_id):
        raise HTTPException(status_code=404, detail=i18n.t("history.trip_not_found"))
    return {"ok": True}


@router.get("/consumption")
def consumption(start: date | None = None, end: date | None = None, cars: CarStore = _CAR) -> dict:
    """Driving and charging over [start, end] (Azores days, inclusive; default the last 30 days).

    Consumption uses only trips with known energy (unknown must not dilute the average). The series is per day for
    ranges up to 62 days, else per month, with empty buckets filled so the axis is continuous."""
    end = end or datetime.now(TZ).date()
    start = start or end - timedelta(days=29)
    if start > end:
        raise HTTPException(status_code=422, detail=i18n.t("history.bad_range"))
    lo = datetime.combine(start, time(), TZ).astimezone(UTC)
    hi = datetime.combine(end + timedelta(days=1), time(), TZ).astimezone(UTC)
    trips = [t for t in cars.trips(_ALL) if lo <= t.departed_at.replace(tzinfo=t.departed_at.tzinfo or UTC) < hi]
    known = [t for t in trips if t.kwh is not None]
    km_all = sum(t.km for t in trips)
    km, kwh = sum(t.km for t in known), sum(t.kwh for t in known)
    charges = [c for c in cars.charge_sessions_between(lo, hi) if c.kwh is not None]
    cost = sum(c.cost_eur or 0.0 for c in charges)

    daily = (end - start).days < 62
    key = (lambda d: d.isoformat()) if daily else (lambda d: d.strftime("%Y-%m"))
    buckets: dict[str, list[float]] = {}
    d = start
    while d <= end:  # every bucket of the range, empty ones included
        buckets.setdefault(key(d), [0.0, 0.0, 0.0])  # km (all), km (known energy), kWh
        d += timedelta(days=1)
    for t in trips:
        acc = buckets[key(t.departed_at.astimezone(TZ).date())]
        acc[0] += t.km
        if t.kwh is not None:
            acc[1] += t.km
            acc[2] += t.kwh
    # Charging per bucket, by the Azores day the session started: kWh per place kind and cost.
    charged: dict[str, dict[str, float]] = {k: {"home": 0.0, "work": 0.0, "other": 0.0, "cost": 0.0} for k in buckets}
    for c in charges:
        acc = charged[key(c.started_at.replace(tzinfo=c.started_at.tzinfo or UTC).astimezone(TZ).date())]
        if c.place_kind in ("home", "work", "other"):
            acc[c.place_kind] += c.kwh
        acc["cost"] += c.cost_eur or 0.0
    return {
        "start": start.isoformat(),
        "end": end.isoformat(),
        "bucket": "day" if daily else "month",
        "trips": len(trips),
        "unknown_trips": len(trips) - len(known),
        "km": km_all,
        "kwh": kwh,
        "kwh_100km": _l100(km, kwh),
        "charged_kwh": sum(c.kwh for c in charges),
        "charged_by_place": {k: sum(c.kwh for c in charges if c.place_kind == k) for k in ("home", "work", "other")},
        "cost_eur": cost,
        "unpriced": sum(1 for c in charges if c.cost_eur is None),
        "eur_100km": cost / km_all * 100 if km_all > 0 else None,  # charging cost of the period over its distance
        "series": [
            {
                "key": k,
                "km": v[0],
                "kwh": v[2],
                "kwh_100km": _l100(v[1], v[2]),
                "charged_home": charged[k]["home"],
                "charged_work": charged[k]["work"],
                "charged_other": charged[k]["other"],
                "cost_eur": charged[k]["cost"],
            }
            for k, v in buckets.items()
        ],
    }
