"""HTTP API: shared helpers (JSON encoding, pt-PT validation errors) and the car runtime wiring.

The car runtime lives on ``app.state``: ``cars`` (vin -> CarRuntime, default car first; empty while no PSA
account is configured), ``default_vin``, the shared ``notifier``, and ``gateway``/``engine``/``poller`` pointing at
the default car's runtime. ``start_car``/``stop_car`` (re)build and tear it down. A request picks its car with the
``X-PSACC-VIN`` header (missing or unknown: the default car).
"""

import dataclasses
import logging
import threading
from datetime import date, datetime
from typing import Any, Callable, Mapping

from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, ValidationError

from .. import store
from ..automation.engine import Engine
from ..gateway import CarGateway, PsaGateway
from ..poller import Poller, psa_token_saver
from ..settings import TZ

logger = logging.getLogger(__name__)

NO_PSA = "Conta PSA não configurada"

VIN_HEADER = "X-PSACC-VIN"

# one gateway (a single car) or vin -> gateway (every car of the account); None: no PSA account
GatewayFactory = Callable[[], CarGateway | Mapping[str, CarGateway] | None]

_FIELD_LABELS = {
    "enabled": "Automação",
    "offset_min": "Desvio",
    "battery_limit": "Limite de bateria",
    "password": "Palavra-passe",
    "refresh_min": "Intervalo de atualização",
    "discord_webhook": "Webhook do Discord",
    "name": "Nome",
    "lat": "Latitude",
    "lon": "Longitude",
    "radius_m": "Raio",
    "price_eur_kwh": "Preço (EUR/kWh)",
    "kind": "Tipo",
    "seasons": "Estações",
    "months": "Meses",
    "days": "Dias",
    "start": "Início",
    "end": "Fim",
    "period": "Período",
    "prices": "Preços",
    "eur_kwh": "Preço (EUR/kWh)",
    "valid_from": "Data de início",
}


# ---- JSON ---------------------------------------------------------------------------------------------


def to_json(obj: Any) -> Any:
    """JSON-ready value; datetimes become ISO-8601 in the display timezone (always with an offset)."""
    if isinstance(obj, datetime):
        return obj.astimezone(TZ).isoformat()
    if isinstance(obj, date):
        return obj.isoformat()
    if isinstance(obj, BaseModel):
        return to_json(obj.model_dump())
    if dataclasses.is_dataclass(obj) and not isinstance(obj, type):
        return to_json(dataclasses.asdict(obj))
    if isinstance(obj, dict):
        return {k: to_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [to_json(v) for v in obj]
    return obj


# ---- validation errors in pt-PT -----------------------------------------------------------------------


def _error_text(err: dict) -> str:
    ctx = err.get("ctx") or {}
    kind = err.get("type", "")
    if kind == "value_error" and "error" in ctx:
        return str(ctx["error"])
    field = next((str(p) for p in reversed(err.get("loc", ())) if isinstance(p, str) and p != "body"), "")
    label = _FIELD_LABELS.get(field, field or "Pedido")
    if kind == "missing":
        return f"{label}: valor em falta"
    if kind in ("greater_than_equal", "greater_than"):
        return f"{label}: tem de ser pelo menos {ctx.get('ge', ctx.get('gt'))}"
    if kind in ("less_than_equal", "less_than"):
        return f"{label}: tem de ser no máximo {ctx.get('le', ctx.get('lt'))}"
    if kind.startswith("int_"):
        return f"{label}: tem de ser um número inteiro"
    if kind.startswith("float_"):
        return f"{label}: tem de ser um número"
    if kind.startswith("bool_"):
        return f"{label}: tem de ser verdadeiro ou falso"
    if kind == "string_too_long":
        return f"{label}: demasiado longo (máximo {ctx.get('max_length')} caracteres)"
    if kind == "string_too_short":
        return f"{label}: demasiado curto (mínimo {ctx.get('min_length')} caracteres)"
    if kind == "json_invalid":
        return "Pedido inválido: JSON mal formado"
    return f"{label}: valor inválido"


def pt_detail(errors: list[dict]) -> str:
    """One pt-PT sentence for a list of pydantic errors (``ValidationError.errors()``)."""
    return "; ".join(dict.fromkeys(_error_text(e) for e in errors)) or "Pedido inválido"


def unprocessable(exc: ValidationError) -> HTTPException:
    return HTTPException(status_code=422, detail=pt_detail(exc.errors()))


# ---- car runtime ----------------------------------------------------------------------------------------


@dataclasses.dataclass(frozen=True)
class CarRuntime:
    vin: str
    gateway: CarGateway
    engine: Engine
    poller: Poller


class CarNotifier:
    """Prefixes the car's name to its messages, so they can be told apart when the account has several cars."""

    def __init__(self, notifier, prefix: str):
        self._notifier, self._prefix = notifier, prefix

    def alert(self, msg: str) -> None:
        self._notifier.alert(self._prefix + msg)

    def info(self, msg: str) -> None:
        self._notifier.info(self._prefix + msg)


def _gateways(loaded: CarGateway | Mapping[str, CarGateway] | None) -> dict[str, CarGateway]:
    """vin -> gateway, the default car (``AppConfig.vin`` if present, else the first one) first."""
    if loaded is None:
        return {}
    gateways = dict(loaded) if isinstance(loaded, Mapping) else {loaded.vin: loaded}
    default = store.get_config().vin
    if default in gateways:
        gateways = {default: gateways[default], **gateways}
    return gateways


def _car_name(gateway: CarGateway) -> str:
    try:
        return gateway.name() or gateway.vin
    except Exception:
        return gateway.vin


def _close_gateways(gateways: list[CarGateway]) -> None:
    clients = {id(g.client): g.client for g in gateways if isinstance(g, PsaGateway)}  # the cars share one client
    for client in clients.values():
        try:
            client.remote_client.stop()  # MQTT of a replaced client must not keep running
        except Exception as exc:
            logger.warning("could not stop MQTT: %s", type(exc).__name__)


def _shutdown(runtimes: list[CarRuntime]) -> None:
    """Terminal: a stopped poller and a closed engine never act again, even if a poll was still in flight."""
    for rt in runtimes:
        rt.poller.stop()
    for rt in runtimes:
        rt.engine.close()
    _close_gateways([rt.gateway for rt in runtimes])


def _install(state, cars: dict[str, CarRuntime]) -> list[CarRuntime]:
    """Swap in the new runtimes at once; returns the old ones."""
    old = list(state.cars.values())
    default = next(iter(cars.values()), None)
    state.cars = cars
    state.default_vin = default.vin if default else None
    state.gateway = default.gateway if default else None
    state.engine = default.engine if default else None
    state.poller = default.poller if default else None
    return old


def stop_car(app: FastAPI) -> None:
    state = app.state
    with state.car_lock:
        _shutdown(_install(state, {}))


def start_car(app: FastAPI) -> None:
    """(Re)build one gateway, engine and poller per car from the stored PSA account; a fresh PSAClient resets auth
    flags. The cars share the PSA client and its MQTT connection; only the default car's poller saves the rotated
    tokens and raises the account-wide health alerts.

    The new runtime is built first and swapped in at once (requests never see a transient "no account"), then
    the old one is shut down before the new pollers start, so only one poller/engine ever commands each car.
    """
    state = app.state
    with state.car_lock:
        try:
            gateways = _gateways(state.gateway_factory())
        except Exception as exc:
            logger.warning("could not load the PSA gateway: %s", type(exc).__name__)
            gateways = {}
        cars: dict[str, CarRuntime] = {}
        for vin, gateway in gateways.items():
            primary = not cars
            notifier = CarNotifier(state.notifier, f"{_car_name(gateway)}: ") if len(gateways) > 1 else state.notifier
            save_tokens = psa_token_saver(gateway.client) if primary and isinstance(gateway, PsaGateway) else None
            car_store = store.for_car(vin)
            engine = Engine(gateway, notifier, cars=car_store)
            poller = Poller(gateway, engine, state.notifier, save_tokens=save_tokens, health_alerts=primary,
                            cars=car_store)
            cars[vin] = CarRuntime(vin, gateway, engine, poller)
        if not cars:
            logger.info("no PSA account configured, car features disabled")
        _shutdown(_install(state, cars))
        for rt in cars.values():
            rt.poller.start()


def init_state(app: FastAPI, gateway_factory: GatewayFactory, notifier) -> None:
    app.state.gateway_factory = gateway_factory
    app.state.notifier = notifier
    app.state.car_lock = threading.Lock()
    app.state.cars = {}
    app.state.default_vin = None
    app.state.gateway = app.state.engine = app.state.poller = None


# ---- car selection ------------------------------------------------------------------------------------


def selected_vin(request: Request) -> str | None:
    """The car the request is about: the ``X-PSACC-VIN`` header when it names a known car, else the default car
    (None: no car configured). Known cars are the running ones and, without a runtime, the stored ones."""
    state = request.app.state
    cfg = store.get_config()
    known = list(state.cars) or cfg.vins or ([cfg.vin] if cfg.vin else [])
    vin = request.headers.get(VIN_HEADER)
    if vin in known:
        return vin
    return state.default_vin or store.default_vin()


def selected_runtime(request: Request) -> CarRuntime | None:
    return request.app.state.cars.get(selected_vin(request))


def require_car(request: Request) -> store.CarStore:
    """The selected car's store (503 when no car is configured at all)."""
    vin = selected_vin(request)
    if vin is None:
        raise HTTPException(status_code=503, detail=NO_PSA)
    return store.for_car(vin)


def require_gateway(request: Request) -> CarGateway:
    rt = selected_runtime(request)
    if rt is None:
        raise HTTPException(status_code=503, detail=NO_PSA)
    return rt.gateway


def require_engine(request: Request) -> Engine:
    rt = selected_runtime(request)
    if rt is None:
        raise HTTPException(status_code=503, detail=NO_PSA)
    return rt.engine
