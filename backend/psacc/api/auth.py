import threading

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from .. import store
from ..i18n import Language, t, use_language
from ..auth import (
    MAX_PASSWORD_LEN,
    MIN_PASSWORD_LEN,
    LoginRateLimiter,
    hash_password,
    is_logged_in,
    start_session,
    verify_password,
)

router = APIRouter(prefix="/api/auth")

_setup_lock = threading.Lock()  # two concurrent first-run setups must not both set a password


class PasswordIn(BaseModel):
    password: str = Field(max_length=MAX_PASSWORD_LEN)  # scrypt cost must not depend on attacker-sized input


class SetupIn(PasswordIn):
    language: Language | None = None  # chosen on the first-run screen; None keeps the default (pt)


class PasswordChangeIn(BaseModel):
    current: str = Field(max_length=MAX_PASSWORD_LEN)
    new: str = Field(max_length=MAX_PASSWORD_LEN)


@router.get("/state")
def auth_state(request: Request) -> dict:
    """Public: the login screen renders in the stored language before anyone signs in."""
    cfg = store.get_config()
    return {"configured": cfg.password_hash is not None, "logged_in": is_logged_in(request), "language": cfg.language}


@router.post("/setup")
def setup_password(body: SetupIn, request: Request) -> dict:
    with use_language(body.language):  # errors of this request already in the language being chosen
        if len(body.password) < MIN_PASSWORD_LEN:
            raise HTTPException(422, t("auth.password_too_short", n=MIN_PASSWORD_LEN))
        with _setup_lock:
            cfg = store.get_config()
            if cfg.password_hash is not None:
                raise HTTPException(409, t("auth.password_already_set"))
            cfg.password_hash = hash_password(body.password)
            if body.language is not None:  # date format, units and currency keep their defaults for both
                cfg.language = body.language
            store.save_config(cfg)
    start_session(request, cfg.session_epoch)
    return {"ok": True}


@router.post("/login")
def login(body: PasswordIn, request: Request) -> dict:
    limiter: LoginRateLimiter = request.app.state.login_limiter
    stored = store.get_config().password_hash
    if stored is None:
        raise HTTPException(409, t("auth.password_not_set"))
    if not limiter.try_acquire():
        raise HTTPException(429, t("auth.too_many_attempts"))
    ok = False
    try:
        ok = verify_password(body.password, stored)
    finally:
        limiter.release(ok)
    if not ok:
        raise HTTPException(401, t("auth.wrong_password"))
    start_session(request, store.get_config().session_epoch)
    return {"ok": True}


@router.post("/password")
def change_password(body: PasswordChangeIn, request: Request) -> dict:
    if not is_logged_in(request):
        raise HTTPException(401, t("auth.invalid_session"))
    if len(body.new) < MIN_PASSWORD_LEN:
        raise HTTPException(422, t("auth.password_too_short", n=MIN_PASSWORD_LEN))
    limiter: LoginRateLimiter = request.app.state.login_limiter
    cfg = store.get_config()
    if cfg.password_hash is None:
        raise HTTPException(409, t("auth.password_not_set"))
    if not limiter.try_acquire():
        raise HTTPException(429, t("auth.too_many_attempts"))
    ok = False
    try:
        ok = verify_password(body.current, cfg.password_hash)
    finally:
        limiter.release(ok)
    if not ok:
        raise HTTPException(401, t("auth.wrong_current_password"))
    cfg.password_hash = hash_password(body.new)
    cfg.session_epoch += 1  # revokes every other session
    store.save_config(cfg)
    start_session(request, cfg.session_epoch)
    return {"ok": True}


@router.post("/logout")
def logout(request: Request) -> dict:
    request.session.clear()
    return {"ok": True}
