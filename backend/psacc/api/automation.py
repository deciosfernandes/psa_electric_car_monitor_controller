from datetime import UTC, datetime

from fastapi import APIRouter, BackgroundTasks, Body, Depends, FastAPI, Query, Request
from pydantic import BaseModel, ValidationError

from .. import store
from ..store import CarConfig, CarStore
from ..tariff.model import Tariff
from ..tariff.presets import EDA_TRI_SEMANAL
from ..tariff.schedule import planned_events
from . import require_car, selected_vin, to_json, unprocessable

router = APIRouter(prefix="/api")


class AutomationIn(BaseModel):
    enabled: bool
    offset_min: int
    battery_limit: int
    battery_limit_enabled: bool = True


def _automation(cfg: CarConfig) -> dict:
    return {
        "enabled": cfg.automation_enabled,
        "battery_limit_enabled": cfg.battery_limit_enabled,
        "offset_min": cfg.offset_min,
        "battery_limit": cfg.battery_limit,
    }


def _tick_current(app: FastAPI, vin: str | None) -> None:
    # resolved when the task runs: the runtime may have been rebuilt meanwhile
    runtimes = [app.state.cars[vin]] if vin in app.state.cars else list(app.state.cars.values())
    for rt in runtimes:
        rt.engine.tick()


def _retick(request: Request, background: BackgroundTasks, vin: str | None = None) -> None:
    """Re-evaluate the automation of one car (None: every car, e.g. the shared tariff changed) after the response
    (the engine may talk to the car)."""
    background.add_task(_tick_current, request.app, vin)


@router.get("/automation")
def get_automation(cars: CarStore = Depends(require_car)) -> dict:
    return _automation(cars.get_car_config())


@router.put("/automation")
def put_automation(
    body: AutomationIn, request: Request, background: BackgroundTasks, cars: CarStore = Depends(require_car)
) -> dict:
    current = cars.get_car_config()
    try:  # CarConfig holds the valid ranges
        cfg = CarConfig.model_validate(
            {
                **current.model_dump(),
                "automation_enabled": body.enabled,
                "battery_limit_enabled": body.battery_limit_enabled,
                "offset_min": body.offset_min,
                "battery_limit": body.battery_limit,
            }
        )
    except ValidationError as exc:
        raise unprocessable(exc) from None
    cars.save_car_config(cfg)
    _retick(request, background, cars.vin)
    return _automation(cfg)


@router.get("/tariff")
def get_tariff() -> dict:
    return to_json(store.get_tariff())


@router.put("/tariff")
def put_tariff(request: Request, background: BackgroundTasks, payload: dict = Body(...)) -> dict:
    try:
        tariff = Tariff.model_validate(payload)
    except ValidationError as exc:
        raise unprocessable(exc) from None
    store.save_tariff(tariff)
    _retick(request, background)
    return to_json(tariff)


@router.post("/tariff/reset")
def reset_tariff(request: Request, background: BackgroundTasks) -> dict:
    # Keep the user's prices and IVA; add preset prices for (period, date) pairs the user has none for.
    current = store.get_tariff()
    have = {(p.period, p.valid_from) for p in current.prices}
    prices = current.prices + [p for p in EDA_TRI_SEMANAL.prices if (p.period, p.valid_from) not in have]
    tariff = EDA_TRI_SEMANAL.model_copy(update={"prices": prices, "vat_pct": current.vat_pct})
    store.save_tariff(tariff)
    _retick(request, background)
    return to_json(tariff)


@router.get("/tariff/events")
def tariff_events(request: Request, days: int = Query(7, ge=1, le=31)) -> list:
    """The selected car's charge/defer events (its offset applies to the shared tariff)."""
    vin = selected_vin(request)
    offset = store.get_car_config(vin).offset_min if vin is not None else CarConfig(vin="").offset_min
    return to_json(planned_events(store.get_tariff(), offset, datetime.now(UTC), days=days))
