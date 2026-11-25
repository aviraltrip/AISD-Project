from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from app.domain.errors import (
    ApprovalTimeoutError,
    IncidentNotActiveError,
    IncidentNotFoundError,
    ProposalRejectedError,
    ValidationError,
)
from app.domain.hazard_rules import validate_hazard_period
from app.domain.types import (
    Actor,
    ActorRole,
    HazardTargetType,
    IncidentStatus,
    IncidentType,
    Limits,
    Proposal,
    ProposalStatus,
    ProposalType,
)
from app.events_bus import VenueEventBus
from app.guards.scope_guard import enforce_scope
from app.ports.repositories import Repositories

from .dispatch_service import DispatchService
from .routing_service import RoutingService


class ProposalService:
    def __init__(
        self,
        repos: Repositories,
        routing_service: RoutingService,
        dispatch_service: DispatchService,
        bus: VenueEventBus | None = None,
    ) -> None:
        self.repos = repos
        self.routing_service = routing_service
        self.dispatch_service = dispatch_service
        self.bus = bus

    async def create_proposal(
        self,
        venue_id: str,
        incident_id: str,
        agent_run_id: str,
        proposal_type: ProposalType,
        payload: dict[str, Any],
        timeout_ms: int = Limits.APPROVAL_TIMEOUT_MS,
    ) -> Proposal:
        incident = await self.repos.incidents.find_by_id(venue_id, incident_id)
        if incident is None:
            raise IncidentNotFoundError(f"Incident '{incident_id}' not found")
        if incident.status != IncidentStatus.ACTIVE:
            raise IncidentNotActiveError("Cannot propose for a closed incident")

        expires_at = datetime.now(timezone.utc) + timedelta(milliseconds=timeout_ms)

        async def _tx(ctx: object) -> Proposal:
            created = await self.repos.proposals.create(
                proposal_id=f"prop-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=incident_id,
                agent_run_id=agent_run_id,
                proposal_type=proposal_type,
                payload=payload,
                expires_at=expires_at,
                ctx=ctx,
            )
            await self.repos.audit.append_event(
                event_id=f"evt-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=incident_id,
                event_type="PROPOSAL_CREATED",
                actor_type=ActorRole.SYSTEM,
                actor_id=agent_run_id,
                payload={"proposalId": created.id, "proposalType": created.proposal_type.value},
                ctx=ctx,
            )
            return created

        proposal = await self.repos.uow.run_in_transaction(_tx)
        if self.bus:
            await self.bus.publish(venue_id, "proposal_created")

        venue = await self.repos.venues.find_by_id(venue_id)
        if venue and venue.auto_approve_proposals:
            return await self.approve_proposal(
                actor=Actor(role=ActorRole.POLICY, id="venue-auto-approve-policy", venue_id=venue_id),
                venue_id=venue_id,
                proposal_id=proposal.id,
            )
        return proposal

    async def approve_proposal(
        self,
        actor: Actor,
        venue_id: str,
        proposal_id: str,
        now: datetime | None = None,
    ) -> Proposal:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.STAFF, ActorRole.POLICY),
            venue_id=venue_id,
            repos=self.repos,
        )

        eval_now = now or datetime.now(timezone.utc)
        proposal = await self.repos.proposals.find_by_id(venue_id, proposal_id)
        if proposal is None:
            raise ValidationError(f"Proposal '{proposal_id}' not found")

        incident = await self.repos.incidents.find_by_id(venue_id, proposal.incident_id)
        if incident is None or incident.status != IncidentStatus.ACTIVE:
            raise IncidentNotActiveError("Cannot approve proposal for a closed incident")

        if proposal.status in (ProposalStatus.APPROVED, ProposalStatus.REJECTED):
            return proposal

        if (
            proposal.status == ProposalStatus.EXPIRED
            or eval_now.timestamp() >= proposal.expires_at.timestamp()
        ):
            async def _tx_expire(ctx: object) -> None:
                if proposal.status == ProposalStatus.PENDING:
                    await self.repos.proposals.decide(
                        venue_id,
                        proposal.id,
                        ProposalStatus.EXPIRED,
                        actor.id,
                        "Approval timeout exceeded",
                        eval_now,
                        ctx,
                    )
                    await self.repos.agent_runs.complete(
                        venue_id,
                        proposal.agent_run_id,
                        completed_at=eval_now,
                        approval_outcome="EXPIRED",
                        ctx=ctx,
                    )
                    await self.repos.audit.append_event(
                        event_id=f"evt-{uuid.uuid4()}",
                        venue_id=venue_id,
                        incident_id=proposal.incident_id,
                        event_type="PROPOSAL_EXPIRED",
                        actor_type=actor.role,
                        actor_id=actor.id,
                        payload={"proposalId": proposal.id},
                        ctx=ctx,
                    )

            await self.repos.uow.run_in_transaction(_tx_expire)
            raise ApprovalTimeoutError("Proposal approval window has expired")

        try:
            await self._validate_and_commit_payload(actor, proposal)
        except Exception as exc:
            reason = str(exc)

            async def _tx_reject(ctx: object) -> None:
                await self.repos.proposals.decide(
                    venue_id,
                    proposal.id,
                    ProposalStatus.REJECTED,
                    actor.id,
                    reason,
                    eval_now,
                    ctx,
                )
                await self.repos.agent_runs.complete(
                    venue_id,
                    proposal.agent_run_id,
                    completed_at=eval_now,
                    approval_outcome="REJECTED",
                    error=reason,
                    ctx=ctx,
                )

            await self.repos.uow.run_in_transaction(_tx_reject)
            raise ProposalRejectedError(reason) from exc

        async def _tx_approve(ctx: object) -> Proposal:
            decided = await self.repos.proposals.decide(
                venue_id, proposal.id, ProposalStatus.APPROVED, actor.id, None, eval_now, ctx
            )
            await self.repos.agent_runs.complete(
                venue_id,
                proposal.agent_run_id,
                completed_at=eval_now,
                approval_outcome="APPROVED",
                ctx=ctx,
            )
            await self.repos.audit.append_event(
                event_id=f"evt-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=proposal.incident_id,
                event_type="PROPOSAL_APPROVED",
                actor_type=actor.role,
                actor_id=actor.id,
                payload={
                    "proposalId": proposal.id,
                    "proposalType": proposal.proposal_type.value,
                    "approver": actor.id,
                },
                ctx=ctx,
            )
            return decided

        decided = await self.repos.uow.run_in_transaction(_tx_approve)
        if self.bus:
            await self.bus.publish(venue_id, "proposal_decided")
        return decided

    async def _validate_and_commit_payload(self, actor: Actor, proposal: Proposal) -> None:
        if proposal.proposal_type == ProposalType.HAZARD:
            target_type_raw = proposal.payload.get("targetType")
            target_id = proposal.payload.get("targetId")
            if target_type_raw not in ("NODE", "EDGE") or not isinstance(target_id, str) or not target_id:
                raise ProposalRejectedError("Invalid hazard proposal target")

            target_type = HazardTargetType(target_type_raw)
            hazard_type = IncidentType(str(proposal.payload.get("hazardType", "FIRE")))
            starts_raw = proposal.payload.get("startsAt")
            ends_raw = proposal.payload.get("endsAt")
            starts_at = (
                datetime.fromisoformat(starts_raw)
                if isinstance(starts_raw, str)
                else datetime.now(timezone.utc)
            )
            ends_at = datetime.fromisoformat(ends_raw) if isinstance(ends_raw, str) else None
            validate_hazard_period(starts_at, ends_at)

            await self.routing_service.create_hazard(
                actor=actor,
                venue_id=proposal.venue_id,
                incident_id=proposal.incident_id,
                target_type=target_type,
                target_id=target_id,
                hazard_type=hazard_type,
                description=proposal.payload.get("description")
                if isinstance(proposal.payload.get("description"), str)
                else None,
                starts_at=starts_at,
                ends_at=ends_at,
            )
            return

        if proposal.proposal_type == ProposalType.DISPATCH:
            responder_types = proposal.payload.get("responderTypes")
            if (
                not isinstance(responder_types, list)
                or len(responder_types) == 0
                or any(not isinstance(r, str) or len(r.strip()) == 0 for r in responder_types)
            ):
                raise ProposalRejectedError(
                    "Dispatch proposal requires at least one valid responder type"
                )
            valid_types = {"fire", "medical", "police"}
            normalized = [r.lower() for r in responder_types]
            for rt in normalized:
                if rt not in valid_types:
                    raise ProposalRejectedError(f"Unknown responder type: {rt}")

            await self.dispatch_service.dispatch_for_incident(
                actor=actor,
                venue_id=proposal.venue_id,
                incident_id=proposal.incident_id,
                responder_types=normalized,
                force_manual=True,
            )
            return

        raise ProposalRejectedError(f"Unsupported proposal type: {proposal.proposal_type.value}")

    async def reject_proposal(
        self, actor: Actor, venue_id: str, proposal_id: str, reason: str
    ) -> Proposal:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.STAFF,),
            venue_id=venue_id,
            repos=self.repos,
        )
        proposal = await self.repos.proposals.find_by_id(venue_id, proposal_id)
        if proposal is None:
            raise ValidationError(f"Proposal '{proposal_id}' not found")

        now = datetime.now(timezone.utc)

        async def _tx(ctx: object) -> Proposal:
            rejected = await self.repos.proposals.decide(
                venue_id, proposal.id, ProposalStatus.REJECTED, actor.id, reason, now, ctx
            )
            await self.repos.agent_runs.complete(
                venue_id,
                proposal.agent_run_id,
                completed_at=now,
                approval_outcome="REJECTED",
                ctx=ctx,
            )
            await self.repos.audit.append_event(
                event_id=f"evt-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=proposal.incident_id,
                event_type="PROPOSAL_REJECTED",
                actor_type=actor.role,
                actor_id=actor.id,
                payload={"proposalId": proposal.id, "reason": reason},
                ctx=ctx,
            )
            return rejected

        rejected = await self.repos.uow.run_in_transaction(_tx)
        if self.bus:
            await self.bus.publish(venue_id, "proposal_decided")
        return rejected

    async def list_proposals(
        self, actor: Actor, venue_id: str, incident_id: str
    ) -> list[Proposal]:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.STAFF, ActorRole.SYSTEM),
            venue_id=venue_id,
            repos=self.repos,
            incident_id=incident_id,
        )
        return await self.repos.proposals.list_by_incident(venue_id, incident_id)
