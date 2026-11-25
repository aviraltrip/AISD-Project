from __future__ import annotations

import uuid
from datetime import datetime, timezone

from app.domain.dispatch_policy import (
    PlannedDispatch,
    build_dispatch_key,
    is_valid_e164_phone,
    select_dispatches_from_policy,
    validate_dispatch_status_transition,
)
from app.domain.errors import (
    DispatchDeliveryError,
    IncidentNotActiveError,
    IncidentNotFoundError,
    ValidationError,
)
from app.domain.types import (
    Actor,
    ActorRole,
    DispatchOrder,
    DispatchStatus,
    IncidentStatus,
    Limits,
)
from app.events_bus import VenueEventBus
from app.guards.scope_guard import enforce_scope
from app.ports.providers import NotificationProvider
from app.ports.repositories import Repositories


class DispatchService:
    def __init__(
        self,
        repos: Repositories,
        notification_provider: NotificationProvider | None,
        bus: VenueEventBus | None = None,
    ) -> None:
        self.repos = repos
        self.notification_provider = notification_provider
        self.bus = bus

    async def dispatch_for_incident(
        self,
        actor: Actor,
        venue_id: str,
        incident_id: str,
        responder_types: list[str] | None = None,
        force_manual: bool = False,
    ) -> list[DispatchOrder]:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.STAFF, ActorRole.SYSTEM, ActorRole.POLICY),
            venue_id=venue_id,
            repos=self.repos,
            incident_id=incident_id,
        )

        incident = await self.repos.incidents.find_by_id(venue_id, incident_id)
        if incident is None:
            raise IncidentNotFoundError(f"Incident '{incident_id}' not found")
        if incident.status != IncidentStatus.ACTIVE:
            raise IncidentNotActiveError("Cannot dispatch for a closed incident")

        policy = await self.repos.venues.get_policy(venue_id, incident.type)
        planned: list[PlannedDispatch] = []

        if responder_types:
            channels = policy.channels if policy and policy.channels else ["SMS"]
            for rt in responder_types:
                contact = policy.responder_contacts.get(rt, "") if policy else ""
                for ch in channels:
                    planned.append(
                        PlannedDispatch(
                            responder_type=rt,
                            channel=ch,
                            contact=contact,
                            dispatch_key=build_dispatch_key(incident.id, rt, ch),
                        )
                    )
        elif policy is not None:
            planned = select_dispatches_from_policy(
                incident.id,
                Limits.MAX_SEVERITY if force_manual else incident.severity,
                policy,
            )

        if not planned:
            return []

        orders: list[DispatchOrder] = []
        for item in planned:
            async def _tx_create(ctx: object, current_item: PlannedDispatch = item) -> tuple[DispatchOrder, bool]:
                order, created = await self.repos.dispatches.create_or_get(
                    order_id=f"dsp-{uuid.uuid4()}",
                    venue_id=venue_id,
                    incident_id=incident.id,
                    responder_type=current_item.responder_type,
                    channel=current_item.channel,
                    contact=current_item.contact,
                    dispatch_key=current_item.dispatch_key,
                    ctx=ctx,
                )
                if created:
                    await self.repos.audit.append_event(
                        event_id=f"evt-{uuid.uuid4()}",
                        venue_id=venue_id,
                        incident_id=incident.id,
                        event_type="DISPATCH_QUEUED",
                        actor_type=actor.role,
                        actor_id=actor.id,
                        payload={
                            "orderId": order.id,
                            "responderType": order.responder_type,
                            "channel": order.channel,
                            "dispatchKey": order.dispatch_key,
                        },
                        ctx=ctx,
                    )
                return order, created

            order, created = await self.repos.uow.run_in_transaction(_tx_create)
            if not created and order.status != DispatchStatus.QUEUED:
                orders.append(order)
                continue

            delivered = await self._deliver_order(
                actor, order, incident.type.value, incident.severity
            )
            orders.append(delivered)

        if self.bus:
            await self.bus.publish(venue_id, "dispatch_updated")
        return orders

    async def _deliver_order(
        self,
        actor: Actor,
        order: DispatchOrder,
        incident_type: str,
        severity: int,
    ) -> DispatchOrder:
        if not order.contact or not is_valid_e164_phone(order.contact):
            await self._record_failure(
                actor, order, order.attempts, "Missing or invalid responder contact"
            )
            raise DispatchDeliveryError(
                f"Dispatch failed for {order.responder_type}: invalid or missing contact"
            )

        if self.notification_provider is None:
            await self._record_failure(
                actor, order, order.attempts, "Notification provider unavailable"
            )
            raise DispatchDeliveryError(
                f"Dispatch failed for {order.responder_type}: provider unavailable"
            )

        attempts = order.attempts
        last_error = ""
        while attempts < Limits.MAX_DISPATCH_ATTEMPTS:
            attempts += 1
            try:
                await self.notification_provider.send(
                    channel=order.channel,
                    contact=order.contact,
                    message=(
                        f"ResQRoute ALERT: {incident_type} incident "
                        f"(severity {severity}/5) at venue {order.venue_id}."
                    ),
                    dispatch_key=order.dispatch_key,
                )

                async def _tx_sent(ctx: object, current_attempts: int = attempts) -> DispatchOrder:
                    updated = await self.repos.dispatches.update_delivery(
                        venue_id=order.venue_id,
                        order_id=order.id,
                        status=DispatchStatus.SENT,
                        attempts=current_attempts,
                        last_error=None,
                        ctx=ctx,
                    )
                    await self.repos.audit.append_event(
                        event_id=f"evt-{uuid.uuid4()}",
                        venue_id=order.venue_id,
                        incident_id=order.incident_id,
                        event_type="DISPATCH_SENT",
                        actor_type=actor.role,
                        actor_id=actor.id,
                        payload={
                            "orderId": updated.id,
                            "responderType": updated.responder_type,
                            "attempts": current_attempts,
                        },
                        ctx=ctx,
                    )
                    return updated

                return await self.repos.uow.run_in_transaction(_tx_sent)
            except Exception as exc:
                last_error = str(exc)

        await self._record_failure(actor, order, attempts, last_error)
        raise DispatchDeliveryError(
            f"Dispatch failed after {attempts} attempts for {order.responder_type}: {last_error}"
        )

    async def _record_failure(
        self, actor: Actor, order: DispatchOrder, attempts: int, reason: str
    ) -> DispatchOrder:
        async def _tx_fail(ctx: object) -> DispatchOrder:
            updated = await self.repos.dispatches.update_delivery(
                venue_id=order.venue_id,
                order_id=order.id,
                status=DispatchStatus.FAILED,
                attempts=attempts,
                last_error=reason,
                ctx=ctx,
            )
            await self.repos.audit.append_event(
                event_id=f"evt-{uuid.uuid4()}",
                venue_id=order.venue_id,
                incident_id=order.incident_id,
                event_type="DISPATCH_FAILED",
                actor_type=actor.role,
                actor_id=actor.id,
                payload={
                    "orderId": order.id,
                    "responderType": order.responder_type,
                    "attempts": attempts,
                    "reason": reason,
                },
                ctx=ctx,
            )
            return updated

        return await self.repos.uow.run_in_transaction(_tx_fail)

    async def acknowledge_order(
        self, actor: Actor, venue_id: str, incident_id: str, order_id: str
    ) -> DispatchOrder:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.RESPONDER, ActorRole.STAFF),
            venue_id=venue_id,
            repos=self.repos,
            incident_id=incident_id,
        )

        async def _tx(ctx: object) -> DispatchOrder:
            order = await self.repos.dispatches.find_by_id(venue_id, order_id, ctx)
            if order is None or order.incident_id != incident_id:
                raise ValidationError(f"Dispatch order '{order_id}' not found")

            validate_dispatch_status_transition(order.status, DispatchStatus.ACKED)
            if order.status == DispatchStatus.ACKED:
                return order

            updated = await self.repos.dispatches.update_delivery(
                venue_id=venue_id,
                order_id=order.id,
                status=DispatchStatus.ACKED,
                attempts=order.attempts,
                acked_by=actor.id,
                acked_at=datetime.now(timezone.utc),
                ctx=ctx,
            )
            await self.repos.audit.append_event(
                event_id=f"evt-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=incident_id,
                event_type="DISPATCH_ACKED",
                actor_type=actor.role,
                actor_id=actor.id,
                payload={"orderId": updated.id, "responderType": updated.responder_type},
                ctx=ctx,
            )
            return updated

        updated = await self.repos.uow.run_in_transaction(_tx)
        if self.bus:
            await self.bus.publish(venue_id, "dispatch_updated")
        return updated

    async def list_orders(
        self, actor: Actor, venue_id: str, incident_id: str
    ) -> list[DispatchOrder]:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.RESPONDER, ActorRole.STAFF, ActorRole.SYSTEM),
            venue_id=venue_id,
            repos=self.repos,
            incident_id=incident_id,
        )
        return await self.repos.dispatches.list_by_incident(venue_id, incident_id)
