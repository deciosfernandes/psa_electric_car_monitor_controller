import logging
from typing import Callable

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from .. import store
from ..automation.engine import Engine
from ..gateway import CarGateway
from ..i18n import t
from . import require_engine, require_gateway

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/control")


class PreconditionIn(BaseModel):
    on: bool


class LockIn(BaseModel):
    locked: bool


def _result(ok: bool, message: str) -> dict:
    return {"ok": ok, "message": message}


def _command(gateway: CarGateway, name: str, done: str, send: Callable[[], bool]) -> dict:
    """Send one car command; the outcome is logged in the car's activity log. ``name``/``done``: catalogue keys."""
    try:
        ok = bool(send())
    except Exception as exc:
        logger.warning("%s command failed: %s", name, type(exc).__name__)
        ok = False
    message = t(done) if ok else t("control.failed", name=t(name))
    store.log_activity("action" if ok else "error", message, source="control", vin=gateway.vin)
    return _result(ok, message)


@router.post("/charge-now")
def charge_now(engine: Engine = Depends(require_engine)) -> dict:
    cars = engine.cars
    before = cars.get_last_command()
    engine.manual_charge()
    if cars.get_override() is not None:
        return _result(True, t("engine.manual_started"))
    if cars.get_last_command() != before:  # automation off: the engine sent "charge" without an override
        return _result(True, t("control.charge_requested"))
    return _result(False, t("control.manual_not_started"))  # e.g. cable unplugged


@router.post("/cancel-override")
def cancel_override(engine: Engine = Depends(require_engine)) -> dict:
    engine.cancel_override()
    return _result(True, t("engine.manual_cancelled"))


@router.post("/precondition")
def precondition(body: PreconditionIn, gateway: CarGateway = Depends(require_gateway)) -> dict:
    done = "control.precondition_on" if body.on else "control.precondition_off"
    return _command(gateway, "control.precondition", done, lambda: gateway.precondition(body.on))


@router.post("/lock")
def lock(body: LockIn, gateway: CarGateway = Depends(require_gateway)) -> dict:
    done = "control.locked" if body.locked else "control.unlocked"
    name = "control.lock" if body.locked else "control.unlock"
    return _command(gateway, name, done, lambda: gateway.lock(body.locked))


@router.post("/horn")
def horn(gateway: CarGateway = Depends(require_gateway)) -> dict:
    return _command(gateway, "control.horn", "control.horn_done", gateway.horn)


@router.post("/lights")
def lights(gateway: CarGateway = Depends(require_gateway)) -> dict:
    return _command(gateway, "control.lights", "control.lights_done", gateway.lights)


@router.post("/wakeup")
def wakeup(gateway: CarGateway = Depends(require_gateway)) -> dict:
    def send() -> bool:
        return gateway.snapshot(refresh=True) is not None

    return _command(gateway, "control.wakeup", "control.wakeup_done", send)
