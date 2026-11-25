from __future__ import annotations

import uuid

from app.domain.errors import (
    GuestNotFoundError,
    ScopeViolationError,
    ValidationError,
    VenueNotFoundError,
)
from app.domain.guest_status import validate_guest_status_transition
from app.domain.types import Actor, ActorRole, DistressSignal, Guest, GuestStatus
from app.events_bus import VenueEventBus
from app.guards.scope_guard import enforce_scope
from app.guards.token_auth import issue_actor_token
from app.ports.repositories import Repositories


class GuestService:
    def __init__(self, repos: Repositories, bus: VenueEventBus | None = None) -> None:
        self.repos = repos
        self.bus = bus

    async def check_in(
        self,
        venue_id: str,
        name: str,
        room_code: str,
        mobility_flag: bool = False,
        qr_code: str | None = None,
    ) -> tuple[Guest, str]:
        clean_name = name.strip()
        clean_room = room_code.strip()
        if not clean_name or not clean_room:
            raise ValidationError("Guest name and room code are required")

        venue = await self.repos.venues.find_by_id(venue_id)
        if venue is None:
            raise VenueNotFoundError(f"Venue '{venue_id}' not found")

        room_node = await self.repos.graph.find_node_by_code(venue_id, clean_room)
        if room_node is None:
            raise ScopeViolationError(
                f"Room '{clean_room}' does not belong to venue '{venue_id}'"
            )

        if qr_code:
            existing = await self.repos.guests.find_by_qr_code(venue_id, qr_code)
            if existing is not None:
                token = issue_actor_token(
                    role=ActorRole.GUEST,
                    actor_id=existing.id,
                    venue_id=existing.venue_id,
                    guest_id=existing.id,
                )
                return existing, token

        async def _tx(ctx: object) -> Guest:
            created = await self.repos.guests.create(
                guest_id=f"guest-{uuid.uuid4()}",
                venue_id=venue_id,
                name=clean_name,
                room_code=room_node.code,
                floor=room_node.floor,
                mobility_flag=bool(mobility_flag),
                status=GuestStatus.CHECKED_IN,
                qr_code=qr_code,
                ctx=ctx,
            )
            await self.repos.audit.append_event(
                event_id=f"evt-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=None,
                event_type="GUEST_CHECKED_IN",
                actor_type=ActorRole.GUEST,
                actor_id=created.id,
                payload={
                    "guestId": created.id,
                    "roomCode": created.room_code,
                    "mobilityFlag": created.mobility_flag,
                },
                ctx=ctx,
            )
            return created

        guest = await self.repos.uow.run_in_transaction(_tx)
        if self.bus:
            await self.bus.publish(venue_id, "roster_updated")

        token = issue_actor_token(
            role=ActorRole.GUEST,
            actor_id=guest.id,
            venue_id=guest.venue_id,
            guest_id=guest.id,
        )
        return guest, token

    async def update_status(
        self,
        actor: Actor,
        venue_id: str,
        guest_id: str,
        status: GuestStatus,
    ) -> Guest:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.STAFF, ActorRole.SYSTEM),
            venue_id=venue_id,
            repos=self.repos,
        )

        async def _tx(ctx: object) -> Guest:
            guest = await self.repos.guests.find_by_id(venue_id, guest_id, ctx)
            if guest is None:
                raise GuestNotFoundError(f"Guest '{guest_id}' not found")

            outcome = validate_guest_status_transition(guest.status, status)
            if not outcome.changed:
                return guest

            updated = await self.repos.guests.update_status(
                venue_id, guest.id, outcome.next_status, ctx
            )
            active = await self.repos.incidents.find_active_by_venue(venue_id, ctx)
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
                    "nextStatus": outcome.next_status.value,
                },
                ctx=ctx,
            )
            return updated

        updated = await self.repos.uow.run_in_transaction(_tx)
        if self.bus:
            await self.bus.publish(venue_id, "roster_updated")
        return updated

    async def remove_guest(self, actor: Actor, venue_id: str, guest_id: str) -> Guest:
        return await self.update_status(actor, venue_id, guest_id, GuestStatus.REMOVED)

    async def list_roster(self, actor: Actor, venue_id: str) -> list[Guest]:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.STAFF, ActorRole.SYSTEM),
            venue_id=venue_id,
            repos=self.repos,
        )
        return await self.repos.guests.list_by_venue(venue_id)

    async def get_guest_state(
        self, actor: Actor, venue_id: str, guest_id: str
    ) -> tuple[Guest, list[DistressSignal]]:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.GUEST, ActorRole.STAFF, ActorRole.SYSTEM),
            venue_id=venue_id,
            repos=self.repos,
            guest_id=guest_id,
        )
        guest = await self.repos.guests.find_by_id(venue_id, guest_id)
        if guest is None:
            raise GuestNotFoundError(f"Guest '{guest_id}' not found")
        signals = await self.repos.signals.list_by_guest(venue_id, guest_id)
        return guest, signals
