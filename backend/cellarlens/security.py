"""One shared password for the household, kept in a signed cookie."""

import hashlib
import hmac
import secrets
import time
from pathlib import Path

from fastapi import HTTPException, Request

COOKIE = "cellar_session"
SESSION_SECONDS = 180 * 24 * 3600
MAX_FAILURES = 10
FAILURE_WINDOW = 300


class Guard:
    def __init__(self, password: str, data_dir: Path):
        self.password = password
        self._failures: list[float] = []
        secret_file = data_dir / "session.key"
        if not secret_file.exists():
            secret_file.touch(mode=0o600)
            secret_file.write_text(secrets.token_hex(32))
        # Mixing in the password signs everyone out when it changes.
        self._key = hashlib.sha256(f"{secret_file.read_text()}:{password}".encode()).digest()

    @property
    def enabled(self) -> bool:
        return bool(self.password)

    def login(self, attempt: str) -> str:
        now = time.time()
        self._failures = [t for t in self._failures if now - t < FAILURE_WINDOW]
        if len(self._failures) >= MAX_FAILURES:
            raise HTTPException(429, "Too many attempts, wait a few minutes")
        if not hmac.compare_digest(attempt.encode(), self.password.encode()):
            self._failures.append(now)
            raise HTTPException(401, "Wrong password")
        expires = str(int(now) + SESSION_SECONDS)
        return f"{expires}.{self._sign(expires)}"

    def accepts(self, token: str | None) -> bool:
        if not self.enabled:
            return True
        expires, _, signature = (token or "").partition(".")
        if not hmac.compare_digest(signature.encode(), self._sign(expires).encode()):
            return False
        return int(expires) > time.time()

    def _sign(self, value: str) -> str:
        return hmac.new(self._key, value.encode(), hashlib.sha256).hexdigest()


def require_login(request: Request) -> None:
    if not request.app.state.guard.accepts(request.cookies.get(COOKIE)):
        raise HTTPException(401, "Password required")
