from __future__ import annotations

from datetime import timedelta
from pathlib import Path

import httpx
import pytest

from app.container import build_container, set_container
from app.domain.errors import (
    ApprovalTimeoutError,
    InvalidStatusTransitionError,
    ProposalRejectedError,
    ScopeViolationError,
)
from app.domain.types import (
    Actor,
    ActorRole,
    GuestStatus,
    HazardTargetType,
    IncidentType,
    ProposalStatus,
)
from app.guards.token_auth import issue_actor_token, verify_actor_token
from app.main import app
from tests.conftest import build_harness


async def test_rr97_to_rr105_guest_status_and_soft_remove() -> None:
    h = build_harness()
    g_actor = Actor(role=ActorRole.GUEST, id="G-101", venue_id="V-1", guest_id="G-101")
    await h.incident_service.submit_distress_signal(
        g_actor, "V-1", "G-101", "SOS", idempotency_key="K-KEEP"
    )
    await h.guest_service.update_status(h.staff_v1, "V-1", "G-101", GuestStatus.EVACUATING)
    await h.guest_service.update_status(h.staff_v1, "V-1", "G-101", GuestStatus.SAFE)
    removed = await h.guest_service.remove_guest(h.staff_v1, "V-1", "G-101")
    assert removed.status == GuestStatus.REMOVED
    assert len(h.store.signals) == 1

    with pytest.raises(InvalidStatusTransitionError):
        await h.guest_service.update_status(h.staff_v1, "V-1", "G-101", GuestStatus.NEEDS_HELP)


async def test_rr106_to_rr118_langgraph_proposals_interrupt_and_resume() -> None:
    h = build_harness()
    prop, run_id = await h.agents.run_hazard_extraction_graph(
        h.staff_v1,
        venue_id="V-1",
        incident_id="INC-1",
        target_type=HazardTargetType.NODE,
        target_id="N-STAIR-A",
        hazard_type=IncidentType.FIRE,
    )
    assert prop is not None
    assert prop.status == ProposalStatus.PENDING
    assert len(h.store.hazards) == 0

    approved = await h.proposal_service.approve_proposal(h.staff_v1, "V-1", prop.id)
    resumed = await h.agents.resume_proposal_thread(run_id, approved=True)
    assert approved.status == ProposalStatus.APPROVED
    assert resumed["decision_approved"] is True
    assert len(h.store.hazards) == 1
    assert h.store.incidents["INC-1"].route_version == 2

    second = await h.proposal_service.approve_proposal(h.staff_v1, "V-1", prop.id)
    assert second.status == ProposalStatus.APPROVED
    assert len(h.store.hazards) == 1

    disp_prop, disp_run = await h.agents.run_dispatch_planner_graph(
        h.staff_v1,
        venue_id="V-1",
        incident_id="INC-1",
        responder_types=["fire", "medical"],
    )
    assert disp_prop is not None and len(h.store.dispatches) == 0
    await h.proposal_service.approve_proposal(h.staff_v1, "V-1", disp_prop.id)
    await h.agents.resume_proposal_thread(disp_run, approved=True)
    assert len(h.store.dispatches) == 2

    timeout_prop, _ = await h.agents.run_hazard_extraction_graph(
        h.staff_v1,
        venue_id="V-1",
        incident_id="INC-1",
        target_type=HazardTargetType.NODE,
        target_id="N-STAIR-B",
    )
    assert timeout_prop is not None
    with pytest.raises(ApprovalTimeoutError):
        await h.proposal_service.approve_proposal(
            h.staff_v1,
            "V-1",
            timeout_prop.id,
            now=timeout_prop.expires_at + timedelta(seconds=1),
        )

    h_auto = build_harness(auto_approve_v1=True)
    auto_prop, _ = await h_auto.agents.run_hazard_extraction_graph(
        h_auto.staff_v1,
        venue_id="V-1",
        incident_id="INC-1",
        target_type=HazardTargetType.NODE,
        target_id="N-STAIR-A",
    )
    assert auto_prop is not None and auto_prop.status == ProposalStatus.APPROVED
    assert len(h_auto.store.hazards) == 1

    with pytest.raises(ProposalRejectedError):
        await h_auto.agents.run_hazard_extraction_graph(
            h_auto.staff_v1,
            venue_id="V-1",
            incident_id="INC-1",
            target_type=HazardTargetType.NODE,
            target_id="N-V2-R1",
        )


async def test_rr119_to_rr134_toolkit_and_token_scope() -> None:
    h = build_harness()
    from app.agents.tools import AgentToolContext

    ctx = AgentToolContext(h.staff_v1, "V-1", "INC-1", "run-1")
    with pytest.raises(ScopeViolationError):
        await h.toolkit.invoke_tool("delete_all_signals", ctx, {})
    with pytest.raises(ScopeViolationError):
        await h.toolkit.invoke_tool("read_roster", ctx, {"venue_id": "V-2"})

    token = issue_actor_token(
        ActorRole.GUEST, "G-101", "V-1", guest_id="G-101", ttl_ms=10_000, now_ms=1_000_000
    )
    verify_actor_token(token, now_ms=1_009_999)
    with pytest.raises(ScopeViolationError):
        verify_actor_token(token, now_ms=1_010_000)
    with pytest.raises(ScopeViolationError):
        verify_actor_token(f"{token}x", now_ms=1_000_000)


async def test_fastapi_end_to_end_http_flow() -> None:
    set_container(build_container())
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        health_res = await client.get("/api/health")
        assert health_res.status_code == 200
        assert health_res.json()["providers"]["database"] is True

        checkin_res = await client.post(
            "/api/guest/checkin",
            json={"venue_id": "V-1", "name": "Priya", "room_code": "R305", "mobility_flag": False},
        )
        assert checkin_res.status_code == 201
        guest_id = checkin_res.json()["guest"]["id"]
        guest_token = checkin_res.json()["token"]

        sos_res = await client.post(
            "/api/guest/distress",
            headers={"Authorization": f"Bearer {guest_token}", "Idempotency-Key": "HTTP-K1"},
            json={"venue_id": "V-1", "guest_id": guest_id, "type": "SOS"},
        )
        assert sos_res.status_code == 201
        assert sos_res.json()["signal"]["triage_status"] == "PENDING"

        staff_res = await client.post(
            "/api/auth/session",
            json={"role": "STAFF", "actor_id": "S-1", "venue_id": "V-1"},
        )
        staff_token = staff_res.json()["token"]

        alarm_res = await client.post(
            "/api/staff/incident",
            headers={"Authorization": f"Bearer {staff_token}"},
            json={"venue_id": "V-1", "action": "RAISE", "type": "FIRE", "severity": 4},
        )
        assert alarm_res.status_code == 201

        route_res = await client.get(
            f"/api/guest/route?venue_id=V-1&guest_id={guest_id}",
            headers={"Authorization": f"Bearer {guest_token}"},
        )
        assert route_res.status_code == 200
        assert route_res.json()["routePlan"]["path"] == ["R305", "C3", "STAIR-A", "LOBBY", "EXIT-N"]


def test_rr161_domain_layer_purity() -> None:
    domain_dir = Path(__file__).resolve().parents[1] / "app" / "domain"
    for py_file in domain_dir.glob("*.py"):
        content = py_file.read_text(encoding="utf-8")
        assert "sqlalchemy" not in content
        assert "fastapi" not in content
        assert "langgraph" not in content
        assert "httpx" not in content
