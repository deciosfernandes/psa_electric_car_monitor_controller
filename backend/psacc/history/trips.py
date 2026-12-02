"""Trips: the model and the detector that derives them from odometer changes in the snapshots the poller gets.

Pure: the detector keeps its own small state and never touches the store or the car. A trip in progress is not
persisted; after a restart the next snapshot simply becomes the new parked reference.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta

from pydantic import BaseModel

from ..gateway import CarSnapshot
from ..places import Place, Where

MIN_KM = 0.5  # shorter movements are odometer/GPS noise
MIN_STILL = timedelta(minutes=10)  # odometer unchanged this long, across two fresh snapshots, ends the trip


class Trip(BaseModel):
    id: int | None = None
    departed_at: datetime
    arrived_at: datetime
    from_kind: Where
    from_name: str | None = None
    to_kind: Where
    to_name: str | None = None
    from_lat: float | None = None
    from_lon: float | None = None
    to_lat: float | None = None
    to_lon: float | None = None
    km: float
    soc_start: float | None = None
    soc_end: float | None = None
    kwh: float | None = None  # None = unknown (no SoC at one end)
    kwh_100km: float | None = None


@dataclass
class _Point:
    snap: CarSnapshot
    where: Where
    place: Place | None

    @property
    def km(self) -> float:
        return self.snap.mileage_km  # type: ignore[return-value]  # only built with a known odometer


class TripDetector:
    def __init__(self, capacity_kwh: float):
        self.capacity = capacity_kwh
        self._last_rest: tuple[datetime, float] | None = None  # (REST timestamp, odometer) of the last consumed one
        self._parked: _Point | None = None  # last snapshot seen without movement
        self._moving = False
        self._first_move: _Point | None = None  # first snapshot of the trip where the odometer had advanced
        self._last_move: _Point | None = None  # last snapshot where the odometer had advanced

    def stop_check_at(self) -> datetime | None:
        """When a fresh read would confirm the stop of the trip in progress (None: no trip open)."""
        return self._last_move.snap.at + MIN_STILL if self._moving and self._last_move else None

    def feed(self, snap: CarSnapshot, where: Where, place: Place | None) -> Trip | None:
        if snap.mileage_km is None:
            return None  # unknown odometer is not movement
        # MQTT-merged snapshots get a new `at` but keep the REST odometer and energy_at: not a fresh reading
        at = snap.energy_at or snap.at
        if self._last_rest is not None:
            last_at, last_km = self._last_rest
            if at <= last_at and snap.mileage_km == last_km:
                return None
        self._last_rest = (at, snap.mileage_km)
        at = snap.at
        pt = _Point(snap, where, place)
        if self._parked is None:
            self._parked = pt
            return None
        if not self._moving:
            if pt.km > self._parked.km:
                self._moving, self._first_move, self._last_move = True, pt, pt
            else:
                self._parked = pt  # also after an odometer reset or a non-increasing reading
            return None
        last = self._last_move
        if pt.km < last.km:  # odometer went backwards: abandon the trip
            self._moving, self._first_move, self._last_move, self._parked = False, None, None, pt
            return None
        if pt.km > last.km:
            if not pt.snap.plugged:
                self._last_move = pt
                return None
            last = pt  # plugged in on arrival with the final odometer
        elif not pt.snap.plugged and at - last.snap.at < MIN_STILL:
            return None  # plugged in: the car has stopped (PSA can freeze the status for hours while it charges)
        trip = self._finish(self._parked, self._first_move, last, pt)
        self._moving, self._first_move, self._last_move, self._parked = False, None, None, pt
        return trip

    def _finish(self, start: _Point, first: _Point, moved: _Point, end: _Point) -> Trip | None:
        km = moved.km - start.km
        if km < MIN_KM:
            return None
        # The last parked read can be an hour old (an unplugged car is not woken): back off the km already driven
        # at the first moving read at the speed of the rest of the trip, never before that parked read.
        # ponytail: assumes a steady speed; one moving read only -> the parked read's time
        departed = start.snap.at
        if moved.km > first.km and moved.snap.at > first.snap.at:
            per_km = (moved.snap.at - first.snap.at) / (moved.km - first.km)
            departed = max(departed, first.snap.at - per_km * (first.km - start.km))
        s0, s1 = start.snap.soc, moved.snap.soc  # soc at arrival: later charging must not hide the drive's use
        kwh = max(0.0, s0 - s1) / 100 * self.capacity if s0 is not None and s1 is not None else None
        return Trip(
            departed_at=departed,
            arrived_at=moved.snap.at,
            from_kind=start.where,
            from_name=start.place.name if start.place else None,
            to_kind=end.where,
            to_name=end.place.name if end.place else None,
            from_lat=start.snap.latitude,
            from_lon=start.snap.longitude,
            to_lat=end.snap.latitude,
            to_lon=end.snap.longitude,
            km=km,
            soc_start=s0,
            soc_end=s1,
            kwh=kwh,
            kwh_100km=kwh / km * 100 if kwh is not None else None,
        )
