from typing import Literal

from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ValidationError

from .. import store
from ..i18n import t
from ..places import Place, fix_is_stale
from . import require_car, selected_runtime, to_json, unprocessable

router = APIRouter(prefix="/api/places")


class FromCar(BaseModel):
    name: str
    kind: Literal["home", "work", "other"]


def _save(place: Place) -> dict:
    try:
        saved = store.save_place(place)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    store.label_trips(saved)  # unnamed trip ends inside the new/moved place take its name
    return to_json(saved)


@router.get("")
def list_places() -> list:
    return to_json(store.list_places())


@router.post("")
def create_place(body: Place) -> dict:
    return _save(body.model_copy(update={"id": None}))


@router.put("/{place_id}")
def update_place(place_id: int, body: Place) -> dict:
    if not any(p.id == place_id for p in store.list_places()):
        raise HTTPException(status_code=404, detail=t("places.not_found"))
    return _save(body.model_copy(update={"id": place_id}))


@router.delete("/{place_id}")
def delete_place(place_id: int) -> dict:
    if not store.delete_place(place_id):
        raise HTTPException(status_code=404, detail=t("places.not_found"))
    return {"ok": True}


@router.post("/from-car")
def place_from_car(body: FromCar, request: Request) -> dict:
    fix = require_car(request).get_position_fix()  # the selected car's position
    if fix is None:
        raise HTTPException(status_code=409, detail=t("places.position_unknown"))
    rt = selected_runtime(request)
    car = rt.poller.latest() if rt is not None else None
    if fix_is_stale(datetime.now(UTC), fix, car.mileage_km if car is not None else None):
        raise HTTPException(status_code=409, detail=t("places.position_stale"))
    try:
        place = Place(name=body.name, kind=body.kind, lat=fix.lat, lon=fix.lon)
    except ValidationError as exc:
        raise unprocessable(exc) from None
    return _save(place)
