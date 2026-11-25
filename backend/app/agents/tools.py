from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from app.domain.errors import ScopeViolationError, ValidationError
from app.domain.types import Actor, Guest, HazardTargetType, IncidentType, Proposal, ProposalType
from app.services.guest_service import GuestService
from app.services.proposal_service import ProposalService

ALLOWED_AGENT_TOOLS = ("read_roster", "propose_hazard", "propose_dispatch")


@dataclass(frozen=True)
class AgentToolContext:
    actor: Actor
    venue_id: str
    incident_id: str
    agent_run_id: str


class AgentToolkit:
    def __init__(
        self,
        guest_service: GuestService,
        proposal_service: ProposalService,
    ) -> None:
        self.guest_service = guest_service
        self.proposal_service = proposal_service

    async def invoke_tool(
        self,
        tool_name: str,
        ctx: AgentToolContext,
        args: dict[str, Any],
    ) -> Any:
        if tool_name not in ALLOWED_AGENT_TOOLS:
            raise ScopeViolationError(
                f"Agent tool '{tool_name}' is not permitted; allowed tools: {', '.join(ALLOWED_AGENT_TOOLS)}"
            )

        if tool_name == "read_roster":
            target_venue_id = str(args.get("venue_id") or ctx.venue_id)
            if target_venue_id != ctx.venue_id or ctx.actor.venue_id != target_venue_id:
                raise ScopeViolationError(
                    f"Agent cannot read roster for venue '{target_venue_id}'"
                )
            return await self.read_roster(ctx.actor, target_venue_id)

        if tool_name == "propose_hazard":
            return await self.propose_hazard(
                ctx=ctx,
                target_type=HazardTargetType(str(args.get("target_type", "NODE"))),
                target_id=str(args.get("target_id", "")),
                hazard_type=IncidentType(str(args.get("hazard_type", "FIRE"))),
                description=args.get("description")
                if isinstance(args.get("description"), str)
                else None,
                starts_at=args.get("starts_at")
                if isinstance(args.get("starts_at"), str)
                else None,
                ends_at=args.get("ends_at") if isinstance(args.get("ends_at"), str) else None,
            )

        responder_types = args.get("responder_types", [])
        return await self.propose_dispatch(
            ctx=ctx,
            responder_types=[str(r) for r in responder_types]
            if isinstance(responder_types, list)
            else [],
            rationale=args.get("rationale") if isinstance(args.get("rationale"), str) else None,
        )

    async def read_roster(self, actor: Actor, venue_id: str) -> list[Guest]:
        if actor.venue_id != venue_id:
            raise ScopeViolationError("Cross-venue roster access denied")
        return await self.guest_service.list_roster(actor, venue_id)

    async def propose_hazard(
        self,
        ctx: AgentToolContext,
        target_type: HazardTargetType,
        target_id: str,
        hazard_type: IncidentType,
        description: str | None = None,
        starts_at: str | None = None,
        ends_at: str | None = None,
    ) -> Proposal:
        if ctx.actor.venue_id != ctx.venue_id:
            raise ScopeViolationError("Cross-venue hazard proposal denied")
        if not target_id:
            raise ValidationError("Hazard proposal requires target_id")
        return await self.proposal_service.create_proposal(
            venue_id=ctx.venue_id,
            incident_id=ctx.incident_id,
            agent_run_id=ctx.agent_run_id,
            proposal_type=ProposalType.HAZARD,
            payload={
                "targetType": target_type.value,
                "targetId": target_id,
                "hazardType": hazard_type.value,
                "description": description,
                "startsAt": starts_at or datetime.now(timezone.utc).isoformat(),
                "endsAt": ends_at,
            },
        )

    async def propose_dispatch(
        self,
        ctx: AgentToolContext,
        responder_types: list[str],
        rationale: str | None = None,
    ) -> Proposal:
        if ctx.actor.venue_id != ctx.venue_id:
            raise ScopeViolationError("Cross-venue dispatch proposal denied")
        return await self.proposal_service.create_proposal(
            venue_id=ctx.venue_id,
            incident_id=ctx.incident_id,
            agent_run_id=ctx.agent_run_id,
            proposal_type=ProposalType.DISPATCH,
            payload={
                "responderTypes": responder_types,
                "rationale": rationale,
            },
        )
