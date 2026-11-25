from __future__ import annotations

import re
from dataclasses import dataclass

from .errors import InvalidStatusTransitionError
from .types import DispatchStatus, Limits, VenuePolicy

E164_PATTERN = re.compile(r"^\+[1-9]\d{6,14}$")

ALLOWED_DISPATCH_TRANSITIONS: dict[DispatchStatus, tuple[DispatchStatus, ...]] = {
    DispatchStatus.QUEUED: (DispatchStatus.SENT, DispatchStatus.FAILED),
    DispatchStatus.SENT: (DispatchStatus.ACKED, DispatchStatus.FAILED),
    DispatchStatus.ACKED: (),
    DispatchStatus.FAILED: (),
}


@dataclass(frozen=True)
class PlannedDispatch:
    responder_type: str
    channel: str
    contact: str
    dispatch_key: str


def build_dispatch_key(incident_id: str, responder_type: str, channel: str) -> str:
    return f"{incident_id}:{responder_type.upper()}:{channel.upper()}"


def is_valid_e164_phone(contact: str) -> bool:
    return bool(E164_PATTERN.match(contact.strip()))


def select_dispatches_from_policy(
    incident_id: str,
    severity: int,
    policy: VenuePolicy,
) -> list[PlannedDispatch]:
    threshold = policy.dispatch_threshold or Limits.DEFAULT_DISPATCH_SEVERITY_THRESHOLD
    if severity < threshold:
        return []

    channels = policy.channels if policy.channels else ["SMS"]
    planned: list[PlannedDispatch] = []
    for responder_type in policy.responder_types:
        contact = policy.responder_contacts.get(responder_type, "")
        for channel in channels:
            planned.append(
                PlannedDispatch(
                    responder_type=responder_type,
                    channel=channel,
                    contact=contact,
                    dispatch_key=build_dispatch_key(incident_id, responder_type, channel),
                )
            )
    return planned


def validate_dispatch_status_transition(
    current: DispatchStatus,
    target: DispatchStatus,
) -> None:
    if current == target:
        return
    if target not in ALLOWED_DISPATCH_TRANSITIONS[current]:
        raise InvalidStatusTransitionError(
            f"Invalid dispatch order transition from {current.value} to {target.value}"
        )
