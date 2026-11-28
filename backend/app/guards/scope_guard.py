from __future__ import annotations

import uuid

from app.domain.errors import ScopeViolationError
from app.domain.types import Actor, ActorRole, GuestStatus
from app.ports.repositories import Repositories

from .token_auth import verify_actor_token


async def enforce_scope(
    actor: Actor,
    allowed_roles: tuple[ActorRole, ...],
    venue_id: str,
    repos: Repositories,
    incident_id: str | None = None,
    guest_id: str | None = None,
) -> None:
    if actor.role not in allowed_roles:
        raise ScopeViolationError(
            f"Role '{actor.role.value}' is not permitted for this operation"
        )

    if actor.venue_id != venue_id:
        raise ScopeViolationError(
            f"Actor venue '{actor.venue_id}' does not match target venue '{venue_id}'"
        )

    if actor.role == ActorRole.GUEST:
        actor_guest_id = actor.guest_id or actor.id
        guest = await repos.guests.find_by_id(actor.venue_id, actor_guest_id)
        if guest is None or guest.status == GuestStatus.REMOVED:
            raise ScopeViolationError("Guest session is no longer active")
        if guest_id is not None and guest_id != actor_guest_id:
            raise ScopeViolationError("Guest cannot access or modify another guest")

    if (
        actor.role == ActorRole.RESPONDER
        and incident_id is not None
        and actor.incident_id != incident_id
    ):
        raise ScopeViolationError("Responder token is not scoped to this incident")


async def resolve_and_authorize(
    token: str | None,
    allowed_roles: tuple[ActorRole, ...],
    venue_id: str,
    repos: Repositories,
    incident_id: str | None = None,
    guest_id: str | None = None,
    now_ms: int | None = None,
) -> Actor:
    actor = verify_actor_token(token, now_ms=now_ms)
    await enforce_scope(
        actor=actor,
        allowed_roles=allowed_roles,
        venue_id=venue_id,
        repos=repos,
        incident_id=incident_id,
        guest_id=guest_id,
    )
    return actor


def normalize_idempotency_key(raw_key: str | None) -> str:
    if isinstance(raw_key, str) and len(raw_key.strip()) > 0:
        return raw_key.strip()
    return f"srv-{uuid.uuid4()}"
