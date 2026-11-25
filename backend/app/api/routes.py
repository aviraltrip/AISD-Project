from __future__ import annotations

import json
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Header, Query, Request
from fastapi.responses import JSONResponse, StreamingResponse

from app.config import settings
from app.container import get_container
from app.domain.types import ActorRole
from app.guards.scope_guard import resolve_and_authorize
from app.guards.token_auth import issue_actor_token

from .schemas import (
    CheckInRequest,
    DispatchRequest,
    DistressRequest,
    HazardClearRequest,
    HazardCreateRequest,
    IncidentActionRequest,
    ProposalActionRequest,
    ResponderAckRequest,
    RosterPatchRequest,
    SessionRequest,
    serialize_dataclass,
)

router = APIRouter(prefix="/api")

STATIC_FALLBACK_HELPLINES = [
    {"name": "National Emergency", "type": "EMERGENCY", "phone": "112"},
    {"name": "Fire & Rescue", "type": "FIRE_STATION", "phone": "101"},
    {"name": "Ambulance", "type": "HOSPITAL", "phone": "108"},
    {"name": "Police", "type": "POLICE", "phone": "100"},
]


def _extract_token(authorization: str | None, x_resqroute_token: str | None) -> str | None:
    if authorization and authorization.startswith("Bearer "):
        return authorization[7:].strip()
    return x_resqroute_token.strip() if x_resqroute_token else None


@router.get("/health")
async def health() -> dict[str, object]:
    c = get_container()
    db_healthy = True
    db_error: str | None = None
    try:
        await c.repos.venues.list_all()
    except Exception as exc:
        db_healthy = False
        db_error = str(exc)

    providers = {
        "openrouter": bool(settings.openrouter_api_key),
        "assemblyai": bool(settings.assemblyai_api_key),
        "twilio": bool(settings.twilio_account_sid and settings.twilio_auth_token),
        "overpass": True,
        "database": db_healthy,
    }
    degraded_mode = not db_healthy or not providers["openrouter"] or not providers["twilio"]
    return {
        "status": "ok" if db_healthy else "degraded",
        "degradedMode": degraded_mode,
        "dbError": db_error,
        "providers": providers,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.post("/auth/session")
async def create_session(body: SessionRequest) -> JSONResponse:
    c = get_container()
    venue = await c.repos.venues.find_by_id(body.venue_id)
    if venue is None:
        return JSONResponse({"error": "Venue not found"}, status_code=404)

    role = ActorRole(body.role.upper())
    incident_id = body.incident_id
    if role == ActorRole.RESPONDER and not incident_id:
        active = await c.repos.incidents.find_active_by_venue(body.venue_id)
        incident_id = active.id if active else None

    token = issue_actor_token(
        role=role,
        actor_id=body.actor_id,
        venue_id=body.venue_id,
        incident_id=incident_id,
    )
    return JSONResponse(
        {
            "token": token,
            "role": role.value,
            "actorId": body.actor_id,
            "venueId": body.venue_id,
            "incidentId": incident_id,
        }
    )


@router.get("/venues")
async def list_venues(venue_id: str | None = Query(default=None)) -> dict[str, object]:
    c = get_container()
    venues = await c.repos.venues.list_all()
    if venue_id:
        nodes, edges = await c.repos.graph.get_venue_graph(venue_id)
        active = await c.repos.incidents.find_active_by_venue(venue_id)
        return {
            "venues": serialize_dataclass(venues),
            "selectedVenueId": venue_id,
            "graph": {
                "nodes": serialize_dataclass(nodes),
                "edges": serialize_dataclass(edges),
            },
            "activeIncident": serialize_dataclass(active),
        }
    return {"venues": serialize_dataclass(venues)}


@router.post("/guest/checkin", status_code=201)
async def guest_checkin(body: CheckInRequest) -> dict[str, object]:
    c = get_container()
    guest, token = await c.guest_service.check_in(
        venue_id=body.venue_id,
        name=body.name,
        room_code=body.room_code,
        mobility_flag=body.mobility_flag,
        qr_code=body.qr_code,
    )
    return {"guest": serialize_dataclass(guest), "token": token}


@router.post("/guest/distress")
async def guest_distress(
    body: DistressRequest,
    background_tasks: BackgroundTasks,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
    idempotency_key: str | None = Header(default=None),
) -> JSONResponse:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.GUEST, ActorRole.STAFF),
        venue_id=body.venue_id,
        repos=c.repos,
        guest_id=body.guest_id,
    )
    signal, created = await c.incident_service.submit_distress_signal(
        actor=actor,
        venue_id=body.venue_id,
        guest_id=body.guest_id,
        signal_type=body.type,
        raw_text=body.raw_text,
        audio_ref=body.audio_ref,
        audio_duration_sec=body.audio_duration_sec,
        audio_byte_length=body.audio_byte_length,
        idempotency_key=idempotency_key,
    )
    if created:
        background_tasks.add_task(c.triage_service.enrich_signal, body.venue_id, signal.id)

    return JSONResponse(
        {"signal": serialize_dataclass(signal), "created": created},
        status_code=201 if created else 200,
    )


@router.get("/guest/route")
async def guest_route(
    venue_id: str,
    guest_id: str,
    incident_id: str | None = None,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> dict[str, object]:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.GUEST, ActorRole.STAFF),
        venue_id=venue_id,
        repos=c.repos,
        guest_id=guest_id,
    )

    resolved_incident_id = incident_id
    if not resolved_incident_id:
        active = await c.repos.incidents.find_active_by_venue(venue_id)
        resolved_incident_id = active.id if active else None

    venue = await c.repos.venues.find_by_id(venue_id)
    helplines = STATIC_FALLBACK_HELPLINES
    helpline_degraded = False
    if venue and venue.latitude is not None and venue.longitude is not None:
        try:
            live = await c.helpline_locator.find_nearby(venue.latitude, venue.longitude)
            if live:
                helplines = [
                    {"name": h.name, "type": h.type, "phone": h.phone or "112"}
                    for h in live
                ]
        except Exception:
            helpline_degraded = True

    if not resolved_incident_id:
        return {
            "routePlan": None,
            "message": "No active incident at this venue",
            "helplines": helplines,
            "helplineDegraded": helpline_degraded,
        }

    plan = await c.routing_service.get_route_for_guest(
        actor=actor,
        venue_id=venue_id,
        incident_id=resolved_incident_id,
        guest_id=guest_id,
    )
    return {
        "routePlan": serialize_dataclass(plan),
        "helplines": helplines,
        "helplineDegraded": helpline_degraded,
    }


@router.get("/guest/status")
async def guest_status(
    venue_id: str,
    guest_id: str,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> dict[str, object]:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.GUEST, ActorRole.STAFF),
        venue_id=venue_id,
        repos=c.repos,
        guest_id=guest_id,
    )
    guest, signals = await c.guest_service.get_guest_state(actor, venue_id, guest_id)
    active = await c.repos.incidents.find_active_by_venue(venue_id)
    return {
        "guest": serialize_dataclass(guest),
        "signals": serialize_dataclass(signals),
        "activeIncident": serialize_dataclass(active),
    }


@router.get("/staff/incident")
async def staff_get_incident(
    venue_id: str,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> dict[str, object]:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.STAFF,),
        venue_id=venue_id,
        repos=c.repos,
    )
    active = await c.repos.incidents.find_active_by_venue(venue_id)
    signals = await c.repos.signals.list_by_venue(venue_id)
    events = (
        await c.repos.audit.list_by_incident(venue_id, active.id)
        if active
        else await c.repos.audit.list_by_venue(venue_id)
    )
    hazards = (
        await c.repos.hazards.list_by_incident(venue_id, active.id) if active else []
    )
    return {
        "activeIncident": serialize_dataclass(active),
        "signals": serialize_dataclass(signals),
        "hazards": serialize_dataclass(hazards),
        "events": serialize_dataclass(events),
    }


@router.post("/staff/incident")
async def staff_mutate_incident(
    body: IncidentActionRequest,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> JSONResponse:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.STAFF,),
        venue_id=body.venue_id,
        repos=c.repos,
        incident_id=body.incident_id,
    )
    action = body.action.upper()
    if action == "ESCALATE":
        incident = await c.incident_service.escalate_incident(
            actor, body.venue_id, body.incident_id or "", body.severity
        )
        return JSONResponse({"incident": serialize_dataclass(incident)})
    if action == "CLOSE":
        incident = await c.incident_service.close_incident(
            actor, body.venue_id, body.incident_id or ""
        )
        return JSONResponse({"incident": serialize_dataclass(incident)})

    incident, created = await c.incident_service.raise_alarm(
        actor, body.venue_id, body.type, body.severity
    )
    return JSONResponse(
        {"incident": serialize_dataclass(incident), "created": created},
        status_code=201 if created else 200,
    )


@router.get("/staff/roster")
async def staff_get_roster(
    venue_id: str,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> dict[str, object]:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.STAFF,),
        venue_id=venue_id,
        repos=c.repos,
    )
    roster = await c.guest_service.list_roster(actor, venue_id)
    return {"roster": serialize_dataclass(roster)}


@router.patch("/staff/roster")
async def staff_patch_roster(
    body: RosterPatchRequest,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> dict[str, object]:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.STAFF,),
        venue_id=body.venue_id,
        repos=c.repos,
    )
    guest = await c.guest_service.update_status(
        actor, body.venue_id, body.guest_id, body.status
    )
    return {"guest": serialize_dataclass(guest)}


@router.post("/staff/hazards", status_code=201)
async def staff_create_hazard(
    body: HazardCreateRequest,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> dict[str, object]:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.STAFF,),
        venue_id=body.venue_id,
        repos=c.repos,
        incident_id=body.incident_id,
    )
    hazard, route_version = await c.routing_service.create_hazard(
        actor=actor,
        venue_id=body.venue_id,
        incident_id=body.incident_id,
        target_type=body.target_type,
        target_id=body.target_id,
        hazard_type=body.hazard_type,
        description=body.description,
        starts_at=body.starts_at,
        ends_at=body.ends_at,
    )
    return {"hazard": serialize_dataclass(hazard), "routeVersion": route_version}


@router.delete("/staff/hazards")
async def staff_clear_hazard(
    body: HazardClearRequest,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> dict[str, object]:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.STAFF,),
        venue_id=body.venue_id,
        repos=c.repos,
        incident_id=body.incident_id,
    )
    hazard, route_version = await c.routing_service.clear_hazard(
        actor, body.venue_id, body.incident_id, body.hazard_id
    )
    return {"hazard": serialize_dataclass(hazard), "routeVersion": route_version}


@router.get("/staff/dispatch")
async def staff_list_dispatch(
    venue_id: str,
    incident_id: str,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> dict[str, object]:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.STAFF,),
        venue_id=venue_id,
        repos=c.repos,
        incident_id=incident_id,
    )
    orders = await c.dispatch_service.list_orders(actor, venue_id, incident_id)
    return {"orders": serialize_dataclass(orders)}


@router.post("/staff/dispatch", status_code=201)
async def staff_trigger_dispatch(
    body: DispatchRequest,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> dict[str, object]:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.STAFF,),
        venue_id=body.venue_id,
        repos=c.repos,
        incident_id=body.incident_id,
    )
    orders = await c.dispatch_service.dispatch_for_incident(
        actor=actor,
        venue_id=body.venue_id,
        incident_id=body.incident_id,
        responder_types=body.responder_types,
        force_manual=body.force_manual,
    )
    return {"orders": serialize_dataclass(orders)}


@router.get("/staff/proposals")
async def staff_list_proposals(
    venue_id: str,
    incident_id: str,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> dict[str, object]:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.STAFF,),
        venue_id=venue_id,
        repos=c.repos,
        incident_id=incident_id,
    )
    proposals = await c.proposal_service.list_proposals(actor, venue_id, incident_id)
    runs = await c.repos.agent_runs.list_by_incident(venue_id, incident_id)
    return {
        "proposals": serialize_dataclass(proposals),
        "agentRuns": serialize_dataclass(runs),
    }


@router.post("/staff/proposals")
async def staff_proposal_action(
    body: ProposalActionRequest,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> JSONResponse:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.STAFF,),
        venue_id=body.venue_id,
        repos=c.repos,
        incident_id=body.incident_id,
    )
    action = body.action.upper()
    if action == "RUN_HAZARD_AGENT":
        proposal, run_id = await c.agents.run_hazard_extraction_graph(
            actor=actor,
            venue_id=body.venue_id,
            incident_id=body.incident_id,
            target_type=body.target_type,
            target_id=body.target_id,
            hazard_type=body.hazard_type,
            description=body.description,
        )
        return JSONResponse(
            {"proposal": serialize_dataclass(proposal), "agentRunId": run_id},
            status_code=201,
        )
    if action == "RUN_DISPATCH_AGENT":
        proposal, run_id = await c.agents.run_dispatch_planner_graph(
            actor=actor,
            venue_id=body.venue_id,
            incident_id=body.incident_id,
            responder_types=body.responder_types,
        )
        return JSONResponse(
            {"proposal": serialize_dataclass(proposal), "agentRunId": run_id},
            status_code=201,
        )
    if action == "APPROVE":
        proposal = await c.proposal_service.approve_proposal(
            actor, body.venue_id, body.proposal_id or ""
        )
        await c.agents.resume_proposal_thread(proposal.agent_run_id, approved=True)
        return JSONResponse({"proposal": serialize_dataclass(proposal)})
    if action == "REJECT":
        proposal = await c.proposal_service.reject_proposal(
            actor,
            body.venue_id,
            body.proposal_id or "",
            body.reason or "Rejected by staff",
        )
        await c.agents.resume_proposal_thread(proposal.agent_run_id, approved=False)
        return JSONResponse({"proposal": serialize_dataclass(proposal)})
    return JSONResponse({"error": "Unsupported action"}, status_code=400)


@router.get("/responder/orders")
async def responder_list_orders(
    venue_id: str,
    incident_id: str,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> dict[str, object]:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.RESPONDER, ActorRole.STAFF),
        venue_id=venue_id,
        repos=c.repos,
        incident_id=incident_id,
    )
    orders = await c.dispatch_service.list_orders(actor, venue_id, incident_id)
    incident = await c.repos.incidents.find_by_id(venue_id, incident_id)
    return {
        "incident": serialize_dataclass(incident),
        "orders": serialize_dataclass(orders),
    }


@router.post("/responder/orders")
async def responder_ack_order(
    body: ResponderAckRequest,
    authorization: str | None = Header(default=None),
    x_resqroute_token: str | None = Header(default=None),
) -> dict[str, object]:
    c = get_container()
    token = _extract_token(authorization, x_resqroute_token)
    actor = await resolve_and_authorize(
        token=token,
        allowed_roles=(ActorRole.RESPONDER, ActorRole.STAFF),
        venue_id=body.venue_id,
        repos=c.repos,
        incident_id=body.incident_id,
    )
    order = await c.dispatch_service.acknowledge_order(
        actor, body.venue_id, body.incident_id, body.order_id
    )
    return {"order": serialize_dataclass(order)}


@router.post("/cron/triage-sweeper")
async def run_triage_sweeper() -> dict[str, object]:
    c = get_container()
    outcomes = await c.triage_service.sweep_stale_pending()
    return {
        "processed": len(outcomes),
        "outcomes": [
            {
                "signalId": o.signal.id,
                "triageStatus": o.signal.triage_status.value,
                "degradedMode": o.degraded_mode,
            }
            for o in outcomes
        ],
    }


@router.get("/events/stream")
async def stream_venue_events(venue_id: str, request: Request) -> StreamingResponse:
    c = get_container()

    async def event_generator():
        yield f"data: {json.dumps({'type': 'connected', 'venueId': venue_id})}\n\n"
        async for event_name in c.bus.subscribe(venue_id):
            if await request.is_disconnected():
                break
            yield f"data: {json.dumps({'type': event_name, 'venueId': venue_id})}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")
