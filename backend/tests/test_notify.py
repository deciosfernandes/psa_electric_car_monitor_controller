import logging
from unittest.mock import MagicMock

import pytest

from psacc import notify
from psacc.notify import NOTIFICATION_TYPES, DiscordNotifier, notification_settings
from psacc.store import AppConfig

URL = "https://discord.com/api/webhooks/123/SECRET-TOKEN"


def make(cfg: AppConfig) -> DiscordNotifier:
    return DiscordNotifier(lambda: cfg)


@pytest.fixture
def post(monkeypatch):
    mock = MagicMock()
    monkeypatch.setattr(notify.requests, "post", mock)
    return mock


def test_send_posts_content(post):
    make(AppConfig(discord_webhook=URL)).send("command_failed", "falha")

    post.assert_called_once_with(URL, json={"content": "falha"}, timeout=10)


def test_defaults():
    on = {k for k, v in notification_settings(AppConfig()).items() if v}
    assert on == {"psa_auth", "mqtt", "command_failed", "charge_started", "charge_ended"}
    assert list(notification_settings(AppConfig())) == [t.key for t in NOTIFICATION_TYPES]


def test_legacy_discord_info_seeds_command_ok():
    assert notification_settings(AppConfig(discord_info=True))["command_ok"] is True
    assert notification_settings(AppConfig(discord_info=False))["command_ok"] is False
    # an explicit choice wins over the legacy switch
    explicit = AppConfig(discord_info=True, notifications={"command_ok": False})
    assert notification_settings(explicit)["command_ok"] is False


def test_missing_keys_take_defaults():
    got = notification_settings(AppConfig(notifications={"mqtt": False}))
    assert got["mqtt"] is False and got["psa_auth"] is True and got["cable_plugged"] is False


def test_switched_off_kind_suppressed(post):
    notifier = make(AppConfig(discord_webhook=URL, notifications={"charge_started": False}))

    notifier.send("charge_started", "carga iniciada")
    notifier.send("command_ok", "confirmado")  # off by default
    post.assert_not_called()
    notifier.send("charge_ended", "carga terminada")
    post.assert_called_once_with(URL, json={"content": "carga terminada"}, timeout=10)


def test_switch_read_at_send_time(post):
    cfg = AppConfig(discord_webhook=URL)
    notifier = make(cfg)
    notifier.send("cable_plugged", "a")
    cfg.notifications = {"cable_plugged": True}
    notifier.send("cable_plugged", "b")
    post.assert_called_once_with(URL, json={"content": "b"}, timeout=10)


def test_unknown_kind_dropped(post):
    make(AppConfig(discord_webhook=URL)).send("nope", "x")
    post.assert_not_called()


def test_no_webhook_noop(post):
    notifier = make(AppConfig(discord_webhook=None, discord_info=True))

    notifier.send("command_failed", "falha")
    notifier.send("command_ok", "carga iniciada")

    assert notifier.test() is False
    post.assert_not_called()


def test_notifier_swallows_errors(post, caplog):
    post.side_effect = ConnectionError(f"Max retries exceeded with url: {URL}")

    with caplog.at_level(logging.WARNING, logger="psacc.notify"):
        make(AppConfig(discord_webhook=URL)).send("command_failed", "falha")

    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1
    assert "SECRET-TOKEN" not in caplog.text
    assert URL not in caplog.text


def test_long_message_truncated_to_discord_limit(post):
    make(AppConfig(discord_webhook=URL)).send("mqtt", "x" * 5000)

    content = post.call_args.kwargs["json"]["content"]
    assert len(content) == 2000
    assert content.endswith("…")


def test_test_sends_confirmation(post):
    assert make(AppConfig(discord_webhook=URL)).test() is True

    post.assert_called_once_with(URL, json={"content": "✅ PSACC ligado ao Discord"}, timeout=10)


def test_queued_notifier_delivers_in_background_and_swallows_errors():
    import threading

    from psacc.notify import QueuedNotifier

    class Inner:
        def __init__(self):
            self.sent = []
            self.threads = set()

        def send(self, kind, msg):
            self.threads.add(threading.current_thread())
            if msg == "boom":
                raise RuntimeError("down")
            self.sent.append((kind, msg))

    inner = Inner()
    queued = QueuedNotifier(inner)
    queued.send("mqtt", "boom")
    queued.send("mqtt", "a")
    queued.send("command_ok", "i")
    queued.join()
    assert inner.sent == [("mqtt", "a"), ("command_ok", "i")]
    assert threading.current_thread() not in inner.threads


def test_queued_notifier_stop_ends_thread_after_queued_messages():
    from psacc.notify import QueuedNotifier

    inner = MagicMock()
    queued = QueuedNotifier(inner)
    queued.send("mqtt", "a")
    queued.stop()
    queued._thread.join(timeout=5)
    assert not queued._thread.is_alive()
    inner.send.assert_called_once_with("mqtt", "a")
