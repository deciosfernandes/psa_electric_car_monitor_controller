import logging
import queue
import threading
from collections.abc import Callable
from dataclasses import dataclass

import requests

from psacc.store import AppConfig

logger = logging.getLogger(__name__)

DISCORD_CONTENT_LIMIT = 2000
TIMEOUT_S = 10


@dataclass(frozen=True)
class NotificationType:
    key: str
    group: str
    label: str
    description: str
    default: bool


# Ordered as the Notificações tab lists them. A key missing from AppConfig.notifications takes its default here.
NOTIFICATION_TYPES: tuple[NotificationType, ...] = (
    NotificationType(
        "psa_auth", "Falhas", "Sessão PSA perdida",
        "A sessão da conta PSA expirou e é preciso refazer o login.",
        True,
    ),
    NotificationType(
        "mqtt", "Falhas", "Ligação MQTT em baixo",
        "A ligação MQTT à PSA está em baixo há mais de 15 minutos.",
        True,
    ),
    NotificationType(
        "command_failed", "Falhas", "Comando falhado",
        "Um comando da automação falhou após todas as tentativas.",
        True,
    ),
    NotificationType(
        "charge_started", "Carga", "Carga iniciada",
        "Início de uma carga, com o local e a bateria.",
        True,
    ),
    NotificationType(
        "charge_ended", "Carga", "Carga terminada",
        "Fim de uma carga, com kWh, custo, bateria final e duração.",
        True,
    ),
    NotificationType(
        "command_ok", "Automação", "Comando confirmado",
        "Um comando da automação (diferido ligado ou desligado) foi confirmado.",
        False,
    ),
    NotificationType(
        "manual_ended", "Automação", "Carga manual terminada",
        "O \"Carregar agora\" terminou (cancelado, cabo desligado ou limite).",
        False,
    ),
    NotificationType(
        "cable_plugged", "Cabo e limite", "Cabo ligado",
        "O cabo de carga foi ligado.",
        False,
    ),
    NotificationType(
        "cable_unplugged", "Cabo e limite", "Cabo desligado",
        "O cabo de carga foi desligado.",
        False,
    ),
    NotificationType(
        "battery_limit", "Cabo e limite", "Limite da bateria atingido",
        "A carga parou no limite da bateria.",
        False,
    ),
)
NOTIFICATION_KEYS = frozenset(t.key for t in NOTIFICATION_TYPES)


def notification_settings(cfg: AppConfig) -> dict[str, bool]:
    """Every type's on/off switch, in catalog order: the stored value, else the default. ``command_ok`` without a
    stored value follows the legacy ``discord_info`` switch (its only remaining use)."""
    defaults = {t.key: t.default for t in NOTIFICATION_TYPES} | {"command_ok": cfg.discord_info}
    return {k: bool(cfg.notifications.get(k, d)) for k, d in defaults.items()}


class DiscordNotifier:
    def __init__(self, get_cfg: Callable[[], AppConfig]):
        self._get_cfg = get_cfg

    def send(self, kind: str, msg: str) -> None:
        """Post ``msg`` if a webhook is set and the ``kind`` switch is on (read now, so changes apply at once)."""
        if kind not in NOTIFICATION_KEYS:
            logger.warning("unknown notification type %r dropped", kind)
            return
        cfg = self._get_cfg()
        if cfg.discord_webhook and notification_settings(cfg)[kind]:
            self._post(cfg.discord_webhook, msg)

    def test(self) -> bool:
        url = self._get_cfg().discord_webhook
        if not url:
            return False
        return self._post(url, "✅ PSACC ligado ao Discord")

    def _post(self, url: str, msg: str) -> bool:
        if len(msg) > DISCORD_CONTENT_LIMIT:
            msg = msg[: DISCORD_CONTENT_LIMIT - 1] + "…"
        try:
            response = requests.post(url, json={"content": msg}, timeout=TIMEOUT_S)
            response.raise_for_status()
        except Exception as exc:
            # Never log str(exc): requests errors can embed the webhook URL (a secret).
            logger.warning("Falha ao enviar notificação para o Discord: %s", type(exc).__name__)
            return False
        return True


class QueuedNotifier:
    """Delivers through ``inner`` on a daemon thread, so slow webhooks never block the engine or the poller.

    Errors from ``inner`` are logged and dropped.
    """

    def __init__(self, inner):
        self._inner = inner
        self._queue: queue.Queue[tuple[str, str] | None] = queue.Queue()
        self._thread = threading.Thread(target=self._run, name="notifier", daemon=True)
        self._thread.start()

    def send(self, kind: str, msg: str) -> None:
        self._queue.put((kind, msg))

    def stop(self) -> None:
        """Let the delivery thread exit once the messages queued so far were handled."""
        self._queue.put(None)

    def join(self) -> None:
        """Block until every queued message was handled (tests)."""
        self._queue.join()

    def _run(self) -> None:
        while True:
            item = self._queue.get()
            if item is None:
                self._queue.task_done()
                return
            kind, msg = item
            try:
                self._inner.send(kind, msg)
            except Exception as exc:
                # not logger.exception: the error text may embed the webhook URL (a secret)
                logger.warning("notification failed: %s", type(exc).__name__)
            finally:
                self._queue.task_done()
