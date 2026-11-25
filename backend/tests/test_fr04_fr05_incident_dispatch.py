from __future__ import annotations

import asyncio

import pytest

from app.domain.errors import (
    DispatchDeliveryError,
    IncidentNotActiveError,
    InvalidStatusTransitionError,
    ScopeViolationError,
    ValidationError,
)
from app.domain.types import Actor, ActorRole, DispatchStatus, IncidentStatus, IncidentType
from app.ports.providers import NotificationProvider, NotificationSendResult
from tests.conftest import build_harness


async def test_rr41_to_rr51_one_active_incident_and_lifecycle() -> None:
    h = build_harness(seed_active_incident=False)
    r1, r2, r3 = await asyncio.gather(
        h.incident_service.raise_alarm(h.staff_v1, "V-1", IncidentType.FIRE, 4),
        h.incident_service.raise_alarm(h.staff_v1, "V-1", IncidentType.MEDICAL, 5),
        h.incident_service.raise_alarm(h.staff_v1, "V-1", IncidentType.SECURITY, 3),
    )
    active = [
        i
        for i in h.store.incidents.values()
        if i.venue_id == "V-1" and i.status == IncidentStatus.ACTIVE
    ]
    assert len(active) == 1
    assert len({r1[0].id, r2[0].id, r3[0].id}) == 1

    with pytest.raises(ValidationError):
        await h.incident_service.raise_alarm(h.staff_v1, "V-1", IncidentType.FIRE, 6)

    esc = await h.incident_service.escalate_incident(h.staff_v1, "V-1", active[0].id, 5)
    assert esc.severity == 5

    closed = await h.incident_service.close_incident(h.staff_v1, "V-1", active[0].id)
    assert closed.status == IncidentStatus.CLOSED

    with pytest.raises(IncidentNotActiveError):
        await h.dispatch_service.dispatch_for_incident(h.staff_v1, "V-1", closed.id)


async def test_rr52_to_rr63_idempotent_dispatch_retries_and_ack() -> None:
    h = build_harness()
    orders1 = await h.dispatch_service.dispatch_for_incident(h.staff_v1, "V-1", "INC-1")
    orders2 = await h.dispatch_service.dispatch_for_incident(h.staff_v1, "V-1", "INC-1")
    assert len(orders1) == 1
    assert orders1[0].status == DispatchStatus.SENT
    assert orders2[0].id == orders1[0].id

    resp_actor = Actor(role=ActorRole.RESPONDER, id="R-1", venue_id="V-1", incident_id="INC-1")
    acked = await h.dispatch_service.acknowledge_order(resp_actor, "V-1", "INC-1", orders1[0].id)
    assert acked.status == DispatchStatus.ACKED

    other_resp = Actor(role=ActorRole.RESPONDER, id="R-2", venue_id="V-1", incident_id="INC-999")
    with pytest.raises(ScopeViolationError):
        await h.dispatch_service.acknowledge_order(other_resp, "V-1", "INC-1", orders1[0].id)

    h_retry = build_harness()
    attempts = {"count": 0}

    class _FlakyNotify(NotificationProvider):
        name = "flaky"

        async def send(self, channel: str, contact: str, message: str, dispatch_key: str):
            attempts["count"] += 1
            if attempts["count"] < 3:
                raise RuntimeError("Transient 503")
            return NotificationSendResult(external_id=dispatch_key)

    h_retry.notify_mock[0] = _FlakyNotify()
    retried = await h_retry.dispatch_service.dispatch_for_incident(h_retry.staff_v1, "V-1", "INC-1")
    assert retried[0].status == DispatchStatus.SENT
    assert retried[0].attempts == 3

    h_fail = build_harness()
    h_fail.notify_mock[0] = None
    with pytest.raises(DispatchDeliveryError):
        await h_fail.dispatch_service.dispatch_for_incident(h_fail.staff_v1, "V-1", "INC-1")

    failed_order = next(iter(h_fail.store.dispatches.values()))
    with pytest.raises(InvalidStatusTransitionError):
        await h_fail.dispatch_service.acknowledge_order(
            h_fail.staff_v1, "V-1", "INC-1", failed_order.id
        )
