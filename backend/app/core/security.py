import hashlib
import hmac
import time
from datetime import UTC, datetime, timedelta

import bcrypt
import jwt

from app.core.config import get_settings


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(subject: str | int, role: str) -> tuple[str, int]:
    settings = get_settings()
    expires_in = settings.jwt_access_token_expire_minutes * 60
    now = datetime.now(UTC)
    payload = {
        "sub": str(subject),
        "role": role,
        "iat": now,
        "exp": now + timedelta(seconds=expires_in),
        "type": "access",
    }
    token = jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    return token, expires_in


def decode_access_token(token: str) -> dict:
    settings = get_settings()
    payload = jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
    if payload.get("type") != "access":
        raise jwt.InvalidTokenError("Unexpected token type")
    return payload


# --- Signed file URLs -------------------------------------------------------
# Image files are served through short-lived HMAC-signed URLs so that plain
# <img> tags can load them without exposing storage paths or bearer tokens.


def _file_signature(resource: str, expires: int) -> str:
    key = get_settings().file_url_signing_key.encode("utf-8")
    msg = f"{resource}:{expires}".encode()
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def sign_file_resource(resource: str) -> tuple[int, str]:
    expires = int(time.time()) + get_settings().file_url_ttl_seconds
    return expires, _file_signature(resource, expires)


def verify_file_signature(resource: str, expires: int, signature: str) -> bool:
    if expires < int(time.time()):
        return False
    return hmac.compare_digest(_file_signature(resource, expires), signature)
