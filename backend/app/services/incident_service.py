from __future__ import annotations

import uuid
from datetime import datetime, timezone

from app.domain.errors import (
    GuestNotFoundError,
    IncidentNotActiveError,
    IncidentNotFoundError,
    ValidationError,
)
from app.domain.signal_validation import validate_distress_signal_input
from app.domain.triage_rules import classify_by_rules
from app.domain.types import (
    Actor,
    ActorRole,
    DistressSignal,
    GuestStatus,
    Incident,
    IncidentStatus,
    IncidentType,
    Limits,
    TriageStatus,
)
from app.events_bus import VenueEventBus
from app.guards.scope_guard import enforce_scope, normalize_idempotency_key
from app.ports.repositories import Repositories


class IncidentService:
    def __init__(self, repos: Repositories, bus: VenueEventBus | None = None) -> None:
        self.repos = repos
        self.bus = bus

    async def submit_distress_signal(
        self,
        actor: Actor,
        venue_id: str,
        guest_id: str,
        signal_type: str,
        raw_text: str | None = None,
        audio_ref: str | None = None,
        audio_duration_sec: float | None = None,
        audio_byte_length: int | None = None,
        idempotency_key: str | None = None,
    ) -> tuple[DistressSignal, bool]:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.GUEST, ActorRole.STAFF),
            venue_id=venue_id,
            repos=self.repos,
            guest_id=guest_id,
        )

        validated = validate_distress_signal_input(
            signal_type=signal_type,
            raw_text=raw_text,
            audio_ref=audio_ref,
            audio_duration_sec=audio_duration_sec,
            audio_byte_length=audio_byte_length,
        )
        key = normalize_idempotency_key(idempotency_key)
        provisional = classify_by_rules(validated.type, validated.raw_text)

        async def _tx(ctx: object) -> tuple[DistressSignal, bool]:
            existing = await self.repos.signals.find_by_idempotency_key(venue_id, key, ctx)
            if existing is not None:
                return existing, False

            guest = await self.repos.guests.find_by_id(venue_id, guest_id, ctx)
            if guest is None:
                raise GuestNotFoundError(f"Guest '{guest_id}' not found")

            active = await self.repos.incidents.find_active_by_venue(venue_id, ctx)
            signal, created = await self.repos.signals.create(
                signal_id=f"sig-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=active.id if active else None,
                guest_id=guest_id,
                signal_type=validated.type,
                raw_text=validated.raw_text,
                audio_ref=validated.audio_ref,
                audio_duration_sec=validated.audio_duration_sec,
                language=provisional.language,
                triage_status=TriageStatus.PENDING,
                severity=provisional.severity,
                provisional_severity=provisional.severity,
                category=provisional.category,
                provisional_category=provisional.category,
                idempotency_key=key,
                ctx=ctx,
            )
            if not created:
                return signal, False

            if guest.status in (GuestStatus.CHECKED_IN, GuestStatus.SAFE):
                await self.repos.guests.update_status(
                    venue_id, guest.id, GuestStatus.NEEDS_HELP, ctx
                )
                await self.repos.audit.append_event(
                    event_id=f"evt-{uuid.uuid4()}",
                    venue_id=venue_id,
                    incident_id=active.id if active else None,
                    event_type="GUEST_STATUS_CHANGED",
                    actor_type=actor.role,
                    actor_id=actor.id,
                    payload={
                        "guestId": guest.id,
                        "previousStatus": guest.status.value,
                        "nextStatus": GuestStatus.NEEDS_HELP.value,
                    },
                    ctx=ctx,
                )

            await self.repos.audit.append_event(
                event_id=f"evt-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=active.id if active else None,
                event_type="SIGNAL_SUBMITTED",
                actor_type=actor.role,
                actor_id=actor.id,
                payload={
                    "signalId": signal.id,
                    "guestId": guest.id,
                    "type": signal.type.value,
                    "provisionalSeverity": signal.provisional_severity,
                    "provisionalCategory": signal.provisional_category.value,
                },
                ctx=ctx,
            )
            return signal, True

        result = await self.repos.uow.run_in_transaction(_tx)
        if result[1] and self.bus:
            await self.bus.publish(venue_id, "signal_submitted")
        return result

    async def raise_alarm(
        self,
        actor: Actor,
        venue_id: str,
        incident_type: IncidentType,
        severity: int,
    ) -> tuple[Incident, bool]:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.STAFF,),
            venue_id=venue_id,
            repos=self.repos,
        )
        if (
            isinstance(severity, bool)
            or not isinstance(severity, int)
            or severity < Limits.MIN_SEVERITY
            or severity > Limits.MAX_SEVERITY
        ):
            raise ValidationError(
                f"Incident severity must be an integer between {Limits.MIN_SEVERITY} and {Limits.MAX_SEVERITY}"
            )

        async def _tx(ctx: object) -> tuple[Incident, bool]:
            incident, created = await self.repos.incidents.create_active(
                incident_id=f"inc-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_type=incident_type,
                severity=severity,
                raised_by=actor.id,
                ctx=ctx,
            )
            if created:
                await self.repos.audit.append_event(
                    event_id=f"evt-{uuid.uuid4()}",
                    venue_id=venue_id,
                    incident_id=incident.id,
                    event_type="INCIDENT_RAISED",
                    actor_type=actor.role,
                    actor_id=actor.id,
                    payload={
                        "incidentId": incident.id,
                        "type": incident.type.value,
                        "severity": incident.severity,
                    },
                    ctx=ctx,
                )
            return incident, created

        res = await self.repos.uow.run_in_transaction(_tx)
        if res[1] and self.bus:
            await self.bus.publish(venue_id, "incident_raised")
        return res

    async def escalate_incident(
        self, actor: Actor, venue_id: str, incident_id: str, severity: int
    ) -> Incident:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.STAFF,),
            venue_id=venue_id,
            repos=self.repos,
            incident_id=incident_id,
        )
        if (
            isinstance(severity, bool)
            or not isinstance(severity, int)
            or severity < Limits.MIN_SEVERITY
            or severity > Limits.MAX_SEVERITY
        ):
            raise ValidationError(
                f"Incident severity must be an integer between {Limits.MIN_SEVERITY} and {Limits.MAX_SEVERITY}"
            )

        async def _tx(ctx: object) -> Incident:
            existing = await self.repos.incidents.find_by_id(venue_id, incident_id, ctx)
            if existing is None:
                raise IncidentNotFoundError(f"Incident '{incident_id}' not found")
            if existing.status != IncidentStatus.ACTIVE:
                raise IncidentNotActiveError("Cannot escalate a closed incident")
            updated = await self.repos.incidents.update_severity(
                venue_id, existing.id, severity, ctx
            )
            await self.repos.audit.append_event(
                event_id=f"evt-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=updated.id,
                event_type="INCIDENT_ESCALATED",
                actor_type=actor.role,
                actor_id=actor.id,
                payload={
                    "previousSeverity": existing.severity,
                    "nextSeverity": updated.severity,
                },
                ctx=ctx,
            )
            return updated

        updated = await self.repos.uow.run_in_transaction(_tx)
        if self.bus:
            await self.bus.publish(venue_id, "incident_escalated")
        return updated

    async def close_incident(self, actor: Actor, venue_id: str, incident_id: str) -> Incident:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.STAFF,),
            venue_id=venue_id,
            repos=self.repos,
            incident_id=incident_id,
        )

        async def _tx(ctx: object) -> Incident:
            existing = await self.repos.incidents.find_by_id(venue_id, incident_id, ctx)
            if existing is None:
                raise IncidentNotFoundError(f"Incident '{incident_id}' not found")
            if existing.status != IncidentStatus.ACTIVE:
                raise IncidentNotActiveError("Incident is already closed")
            closed = await self.repos.incidents.close(
                venue_id, existing.id, datetime.now(timezone.utc), ctx
            )
            await self.repos.audit.append_event(
                event_id=f"evt-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=closed.id,
                event_type="INCIDENT_CLOSED",
                actor_type=actor.role,
                actor_id=actor.id,
                payload={"incidentId": closed.id},
                ctx=ctx,
            )
            return closed

        closed = await self.repos.uow.run_in_transaction(_tx)
        if self.bus:
            await self.bus.publish(venue_id, "incident_closed")
        return closed

    async def list_signals(
        self, actor: Actor, venue_id: str, incident_id: str | None = None
    ) -> list[DistressSignal]:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.STAFF, ActorRole.SYSTEM),
            venue_id=venue_id,
            repos=self.repos,
        )
        return await self.repos.signals.list_by_venue(venue_id, incident_id)
