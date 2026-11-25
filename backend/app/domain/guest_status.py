from __future__ import annotations

from dataclasses import dataclass

from .errors import InvalidStatusTransitionError
from .types import GuestStatus

ALLOWED_TRANSITIONS: dict[GuestStatus, tuple[GuestStatus, ...]] = {
    GuestStatus.CHECKED_IN: (
        GuestStatus.NEEDS_HELP,
        GuestStatus.EVACUATING,
        GuestStatus.SAFE,
        GuestStatus.REMOVED,
    ),
    GuestStatus.NEEDS_HELP: (
        GuestStatus.EVACUATING,
        GuestStatus.SAFE,
        GuestStatus.REMOVED,
    ),
    GuestStatus.EVACUATING: (
        GuestStatus.SAFE,
        GuestStatus.NEEDS_HELP,
        GuestStatus.REMOVED,
    ),
    GuestStatus.SAFE: (
        GuestStatus.NEEDS_HELP,
        GuestStatus.EVACUATING,
        GuestStatus.REMOVED,
    ),
    GuestStatus.REMOVED: (),
}


@dataclass(frozen=True)
class StatusTransitionOutcome:
    changed: bool
    next_status: GuestStatus


def validate_guest_status_transition(
    current_status: GuestStatus,
    target_status: GuestStatus,
) -> StatusTransitionOutcome:
    if current_status == GuestStatus.REMOVED:
        raise InvalidStatusTransitionError(
            f"Cannot transition guest from terminal status REMOVED to {target_status.value}"
        )

    if current_status == target_status:
        return StatusTransitionOutcome(changed=False, next_status=current_status)

    allowed = ALLOWED_TRANSITIONS[current_status]
    if target_status not in allowed:
        raise InvalidStatusTransitionError(
            f"Invalid guest status transition from {current_status.value} to {target_status.value}"
        )

    return StatusTransitionOutcome(changed=True, next_status=target_status)
