"""Tariff model: seasons by month, day types with period slots, and dated prices."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from ..i18n import t

PeriodType = Literal["vazio", "cheias", "ponta"]
DayType = Literal["weekday", "saturday", "sunday"]

DAY_TYPES: tuple[DayType, ...] = ("weekday", "saturday", "sunday")
MINUTES_PER_DAY = 1440
GRANULARITY = 15


def day_label(day: DayType) -> str:
    return t(f"day.{day}")


def period_label(period: PeriodType) -> str:
    return t(f"period.{period}")


def hhmm(minute: int) -> str:
    return f"{minute // 60:02d}:{minute % 60:02d}"


def _span(start: int, end: int) -> str:
    return f"{hhmm(start)}–{hhmm(end)}"


class Slot(BaseModel):
    start: int  # minutes of local day, 0..1440
    end: int
    period: PeriodType


class Season(BaseModel):
    name: str
    months: list[int]
    days: dict[DayType, list[Slot]]


class Price(BaseModel):
    period: PeriodType
    eur_kwh: float
    valid_from: date


def _check_day(label: str, slots: list[Slot]) -> None:
    cursor = 0
    for slot in slots:
        if not (0 <= slot.start < slot.end <= MINUTES_PER_DAY):
            raise ValueError(t("tariff.slot_invalid", label=label, span=_span(slot.start, slot.end)))
        if slot.start % GRANULARITY or slot.end % GRANULARITY:
            raise ValueError(t("tariff.slot_granularity", label=label, n=GRANULARITY))
        if slot.start < cursor:
            raise ValueError(t("tariff.slot_overlap", label=label, span=_span(slot.start, slot.end)))
        if slot.start > cursor:
            raise ValueError(t("tariff.slot_gap", label=label, span=_span(cursor, slot.start)))
        cursor = slot.end
    if cursor < MINUTES_PER_DAY:
        raise ValueError(t("tariff.slot_gap", label=label, span=_span(cursor, MINUTES_PER_DAY)))


class Tariff(BaseModel):
    name: str
    seasons: list[Season]
    prices: list[Price] = []  # EUR/kWh without IVA, as EDA publishes them
    vat_pct: float = Field(16, ge=0, le=100)  # IVA added to the tariff prices (Açores: 16 %)

    @model_validator(mode="after")
    def validate_full(self) -> "Tariff":
        owner: dict[int, str] = {}
        for season in self.seasons:
            for month in season.months:
                if not 1 <= month <= 12:
                    raise ValueError(t("tariff.month_invalid", season=season.name, month=month))
                if month in owner:
                    raise ValueError(t("tariff.month_twice", month=month, first=owner[month], second=season.name))
                owner[month] = season.name
        for month in range(1, 13):
            if month not in owner:
                raise ValueError(t("tariff.month_missing", month=month))
        for season in self.seasons:
            missing = [day_label(d) for d in DAY_TYPES if d not in season.days]
            if missing:
                raise ValueError(t("tariff.days_missing", season=season.name, days=", ".join(missing)))
            for d in DAY_TYPES:
                _check_day(f"{season.name} / {day_label(d)}", season.days[d])
        periods = {slot.period for season in self.seasons for slots in season.days.values() for slot in slots}
        if "vazio" not in periods:
            raise ValueError(t("tariff.no_vazio"))  # nothing to charge in
        return self

    def season_for(self, month: int) -> Season:
        for season in self.seasons:
            if month in season.months:
                return season
        raise ValueError(t("tariff.month_missing", month=month))

    def price_at(self, period: PeriodType, on: date) -> float | None:
        """EUR/kWh with IVA in force on that day, or None when no price applies yet."""
        valid = [p for p in self.prices if p.period == period and p.valid_from <= on]
        return max(valid, key=lambda p: p.valid_from).eur_kwh * (1 + self.vat_pct / 100) if valid else None
