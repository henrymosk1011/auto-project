import hashlib
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

from .config import get_settings

settings = get_settings()
ALGORITHM = "HS256"


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), password_hash.encode())
    except ValueError:
        return False


def _encode(payload: dict, lifetime: timedelta) -> str:
    now = datetime.now(timezone.utc)
    body = {**payload, "iat": now, "exp": now + lifetime}
    return jwt.encode(body, settings.secret_key, algorithm=ALGORITHM)


def create_access_token(user_id: int, org_id: int) -> str:
    return _encode({"sub": str(user_id), "org": org_id, "typ": "access"}, timedelta(minutes=settings.access_token_minutes))


def create_refresh_token(user_id: int, token_version: int) -> str:
    return _encode({"sub": str(user_id), "ver": token_version, "typ": "refresh"}, timedelta(days=settings.refresh_token_days))


def decode_token(token: str, expected_type: str) -> dict:
    data = jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM])
    if data.get("typ") != expected_type:
        raise jwt.InvalidTokenError("wrong token type")
    return data


# Personal access tokens: shown once, stored as a SHA256 hash

TOKEN_PREFIX = "bdk_"


def new_api_token() -> tuple[str, str, str]:
    """Return (plaintext, display_prefix, sha256_hash)."""
    raw = TOKEN_PREFIX + secrets.token_urlsafe(32)
    return raw, raw[:10], hash_api_token(raw)


def hash_api_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


# Simple in memory login rate limiter. Use Redis when running more than one instance.


class RateLimiter:
    def __init__(self, max_attempts: int, window_seconds: int):
        self.max_attempts = max_attempts
        self.window = window_seconds
        self._hits: dict[str, deque] = defaultdict(deque)

    def hit(self, key: str) -> bool:
        """Record an attempt. Return False when the key is over the limit."""
        now = time.monotonic()
        q = self._hits[key]
        while q and now - q[0] > self.window:
            q.popleft()
        if len(q) >= self.max_attempts:
            return False
        q.append(now)
        return True

    def reset(self, key: str) -> None:
        self._hits.pop(key, None)


login_limiter = RateLimiter(max_attempts=8, window_seconds=300)
