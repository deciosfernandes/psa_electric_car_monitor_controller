from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Query, Request

from .. import store
from ..automation.decide import not_home_reason
from ..store import CarConfig, CarStore
from ..tariff.schedule import period_at, planned_events
from . import require_car, selected_runtime, selected_vin, to_json

router = APIRouter(prefix="/api")


@router.get("/status")
def status(request: Request) -> dict:
    now = datetime.now(UTC)
    vin, rt = selected_vin(request), selected_runtime(request)
    cars = store.for_car(vin) if vin is not None else None
    cfg = cars.get_car_config() if cars is not None else CarConfig(vin="")  # no car: defaults, not stored
    tariff = store.get_tariff()
    events = planned_events(tariff, cfg.offset_min, now, days=8)
    gateway = rt.gateway if rt is not None else None
    car = rt.poller.latest() if rt is not None else None
    engine = rt.engine if rt is not None else None
    fix = cars.get_position_fix() if cars is not None else None
    pos_at = (car.position_at if car is not None else None) or (fix.at if fix is not None else None)
    if pos_at is not None and pos_at.tzinfo is None:
        pos_at = pos_at.replace(tzinfo=UTC)
    where = (engine.last_where if engine is not None else None) or "unknown"
    place_name = engine.last_place.name if engine is not None and engine.last_place else None
    return to_json(
        {
            "vin": vin,
            "car": car,
            "car_name": gateway.name() if gateway is not None else None,
            "where": where,
            "place_name": place_name,
            "paused_reason": None if where == "home" else not_home_reason(where, place_name),
            "mileage_km": car.mileage_km if car is not None else None,
            "position_age_min": max(0, int((now - pos_at).total_seconds() // 60)) if pos_at is not None else None,
            "period": period_at(tariff, now),
            "next_event": events[0] if events else None,
            "automation": {
                "enabled": cfg.automation_enabled,
                "battery_limit_enabled": cfg.battery_limit_enabled,
                "offset_min": cfg.offset_min,
                "battery_limit": cfg.battery_limit,
            },
            "override": cars.get_override() if cars is not None else None,
            "last_command": cars.get_last_command() if cars is not None else None,
            "mqtt_connected": gateway is not None and gateway.mqtt_connected(),
            "psa_connected": gateway is not None and gateway.auth_ok(),
            "updated_at": now,
        }
    )


@router.get("/battery")
def battery(hours: int = Query(24, ge=1, le=24 * 31), cars: CarStore = Depends(require_car)) -> list:
    return to_json(cars.battery_samples(datetime.now(UTC) - timedelta(hours=hours)))


@router.get("/battery-health")
def battery_health(cars: CarStore = Depends(require_car)) -> list:
    return to_json([{"day": d, "value": v} for d, v in cars.health_samples()])


@router.get("/activity")
def activity(request: Request, limit: int = Query(50, ge=1, le=500)) -> list:
    """The selected car's entries plus the global ones."""
    vin = selected_vin(request)
    return to_json(store.recent_activity(limit, vin=vin) if vin is not None else store.recent_activity(limit))


@router.get("/cars")
def cars(request: Request) -> list:
    """Every car of the account (default first), for the car selector."""
    out = []
    for vin, rt in request.app.state.cars.items():
        snap = rt.poller.latest()
        try:
            name = rt.gateway.name()
        except Exception:
            name = None
        out.append({
            "vin": vin,
            "name": name,
            "soc": snap.soc if snap else None,
            "plugged": snap.plugged if snap else None,
            "charging": snap.charging if snap else None,
            "default": vin == request.app.state.default_vin,
        })
    return out
