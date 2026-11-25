from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from datetime import datetime, timezone

from app.config import settings
from app.domain.errors import ScopeViolationError
from app.domain.types import Actor, ActorRole


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def _sign(encoded: str, secret: str) -> str:
    digest = hmac.new(secret.encode("utf-8"), encoded.encode("utf-8"), hashlib.sha256).digest()
    return _b64url_encode(digest)


def issue_actor_token(
    role: ActorRole,
    actor_id: str,
    venue_id: str,
    guest_id: str | None = None,
    incident_id: str | None = None,
    ttl_ms: int = 24 * 60 * 60 * 1000,
    now_ms: int | None = None,
    secret: str | None = None,
) -> str:
    current_ms = now_ms if now_ms is not None else int(time.time() * 1000)
    payload: dict[str, object] = {
        "role": role.value,
        "id": actor_id,
        "venueId": venue_id,
        "exp": current_ms + ttl_ms,
    }
    if guest_id is not None:
        payload["guestId"] = guest_id
    if incident_id is not None:
        payload["incidentId"] = incident_id

    encoded = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signature = _sign(encoded, secret or settings.auth_secret)
    return f"{encoded}.{signature}"


def verify_actor_token(
    token: str | None,
    now_ms: int | None = None,
    secret: str | None = None,
) -> Actor:
    if not token or not isinstance(token, str) or len(token.strip()) == 0:
        raise ScopeViolationError("Missing authentication token")

    parts = token.strip().split(".")
    if len(parts) != 2 or not parts[0] or not parts[1]:
        raise ScopeViolationError("Malformed authentication token")

    encoded, provided_sig = parts
    expected_sig = _sign(encoded, secret or settings.auth_secret)
    if not hmac.compare_digest(provided_sig.encode("utf-8"), expected_sig.encode("utf-8")):
        raise ScopeViolationError("Invalid authentication token signature")

    try:
        parsed = json.loads(_b64url_decode(encoded).decode("utf-8"))
    except Exception as exc:
        raise ScopeViolationError("Corrupted authentication token payload") from exc

    if (
        not isinstance(parsed, dict)
        or not isinstance(parsed.get("role"), str)
        or not isinstance(parsed.get("id"), str)
        or not isinstance(parsed.get("venueId"), str)
        or not isinstance(parsed.get("exp"), (int, float))
    ):
        raise ScopeViolationError("Incomplete authentication token payload")

    current_ms = now_ms if now_ms is not None else int(time.time() * 1000)
    if current_ms >= parsed["exp"]:
        raise ScopeViolationError("Authentication token has expired")

    return Actor(
        role=ActorRole(parsed["role"]),
        id=parsed["id"],
        venue_id=parsed["venueId"],
        guest_id=parsed.get("guestId"),
        incident_id=parsed.get("incidentId"),
        expires_at=datetime.fromtimestamp(parsed["exp"] / 1000.0, tz=timezone.utc),
    )
