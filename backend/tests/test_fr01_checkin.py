from __future__ import annotations

from datetime import datetime, timezone

import pytest

from app.domain.errors import ScopeViolationError, ValidationError, VenueNotFoundError
from app.domain.types import ActorRole
from app.guards.scope_guard import resolve_and_authorize
from app.guards.token_auth import verify_actor_token
from tests.conftest import build_harness


async def test_rr1_checkin_creates_checked_in_guest_and_scoped_token() -> None:
    h = build_harness()
    before = datetime.now(timezone.utc)
    guest, token = await h.guest_service.check_in(
        venue_id="V-1", name="Alice", room_code="R305", mobility_flag=False
    )
    after = datetime.now(timezone.utc)

    assert guest.status.value == "CHECKED_IN"
    assert guest.venue_id == "V-1"
    assert guest.room_code == "R305"
    assert guest.floor == 3

    actor = verify_actor_token(token)
    assert actor.role == ActorRole.GUEST
    assert actor.venue_id == "V-1"
    assert actor.guest_id == guest.id

    event = next(
        e for e in h.store.events if e.event_type == "GUEST_CHECKED_IN" and e.actor_id == guest.id
    )
    assert before <= event.created_at <= after


async def test_rr2_persists_mobility_flag_true() -> None:
    h = build_harness()
    guest, _ = await h.guest_service.check_in(
        venue_id="V-1", name="Bob", room_code="R305", mobility_flag=True
    )
    assert guest.mobility_flag is True
    roster = await h.guest_service.list_roster(h.staff_v1, "V-1")
    saved = next(g for g in roster if g.id == guest.id)
    assert saved.mobility_flag is True


async def test_rr3_unknown_venue_raises_venue_not_found() -> None:
    h = build_harness()
    before = len(h.store.guests)
    with pytest.raises(VenueNotFoundError):
        await h.guest_service.check_in(venue_id="99999", name="Alice", room_code="R305")
    assert len(h.store.guests) == before


async def test_rr4_cross_venue_room_raises_scope_violation() -> None:
    h = build_harness()
    before = len(h.store.guests)
    with pytest.raises(ScopeViolationError):
        await h.guest_service.check_in(venue_id="V-1", name="Alice", room_code="R-V2-1")
    assert len(h.store.guests) == before


async def test_rr5_blank_name_or_room_raises_validation_error() -> None:
    h = build_harness()
    before = len(h.store.guests)
    with pytest.raises(ValidationError):
        await h.guest_service.check_in(venue_id="V-1", name="   ", room_code="R305")
    with pytest.raises(ValidationError):
        await h.guest_service.check_in(venue_id="V-1", name="Alice", room_code="")
    assert len(h.store.guests) == before


async def test_rr6_duplicate_qr_scan_is_idempotent() -> None:
    h = build_harness()
    first, _ = await h.guest_service.check_in(
        venue_id="V-1", name="Alice", room_code="R305", qr_code="QR-UNIQUE-1"
    )
    count_after = len(h.store.guests)
    second, _ = await h.guest_service.check_in(
        venue_id="V-1", name="Alice", room_code="R305", qr_code="QR-UNIQUE-1"
    )
    assert second.id == first.id
    assert len(h.store.guests) == count_after


async def test_uj1_token_resolves_only_to_that_guest_and_venue() -> None:
    h = build_harness()
    guest, token = await h.guest_service.check_in(
        venue_id="V-1", name="Charlie", room_code="R305"
    )
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.GUEST,),
        venue_id="V-1",
        repos=h.repos,  # type: ignore[arg-type]
        guest_id=guest.id,
    )
    state, _ = await h.guest_service.get_guest_state(actor, "V-1", guest.id)
    assert state.id == guest.id

    with pytest.raises(ScopeViolationError):
        await resolve_and_authorize(
            token=token,
            allowed_roles=(ActorRole.GUEST,),
            venue_id="V-1",
            repos=h.repos,  # type: ignore[arg-type]
            guest_id="G-102",
        )
    with pytest.raises(ScopeViolationError):
        await resolve_and_authorize(
            token=token,
            allowed_roles=(ActorRole.GUEST,),
            venue_id="V-2",
            repos=h.repos,  # type: ignore[arg-type]
            guest_id=guest.id,
        )
    with pytest.raises(ScopeViolationError):
        await resolve_and_authorize(
            token=f"{token}tampered",
            allowed_roles=(ActorRole.GUEST,),
            venue_id="V-1",
            repos=h.repos,  # type: ignore[arg-type]
            guest_id=guest.id,
        )
