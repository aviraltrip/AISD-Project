from __future__ import annotations

import uuid
from datetime import datetime, timezone

from app.domain.errors import (
    IncidentNotActiveError,
    IncidentNotFoundError,
    NoSafeRouteError,
    ScopeViolationError,
    ValidationError,
)
from app.domain.hazard_rules import validate_hazard_period
from app.domain.routing import compute_evacuation_route
from app.domain.types import (
    Actor,
    ActorRole,
    GuestStatus,
    Hazard,
    HazardTargetType,
    Incident,
    IncidentStatus,
    IncidentType,
    RoutePlan,
    RoutePlanStatus,
)
from app.events_bus import VenueEventBus
from app.guards.scope_guard import enforce_scope
from app.ports.repositories import Repositories


class RoutingService:
    def __init__(self, repos: Repositories, bus: VenueEventBus | None = None) -> None:
        self.repos = repos
        self.bus = bus

    async def create_hazard(
        self,
        actor: Actor,
        venue_id: str,
        incident_id: str,
        target_type: HazardTargetType,
        target_id: str,
        hazard_type: IncidentType,
        description: str | None = None,
        starts_at: datetime | None = None,
        ends_at: datetime | None = None,
    ) -> tuple[Hazard, int]:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.STAFF, ActorRole.POLICY, ActorRole.SYSTEM),
            venue_id=venue_id,
            repos=self.repos,
            incident_id=incident_id,
        )

        effective_start = starts_at or datetime.now(timezone.utc)
        validate_hazard_period(effective_start, ends_at)

        async def _tx(ctx: object) -> tuple[Hazard, int]:
            incident = await self.repos.incidents.find_by_id(venue_id, incident_id, ctx)
            if incident is None:
                raise IncidentNotFoundError(f"Incident '{incident_id}' not found")
            if incident.status != IncidentStatus.ACTIVE:
                raise IncidentNotActiveError("Cannot add hazard to closed incident")

            if target_type == HazardTargetType.NODE:
                node = await self.repos.graph.find_node_by_id(venue_id, target_id, ctx)
                if node is None:
                    raise ScopeViolationError(
                        f"Hazard target node '{target_id}' not found in venue '{venue_id}'"
                    )
            else:
                edge = await self.repos.graph.find_edge_by_id(venue_id, target_id, ctx)
                if edge is None:
                    raise ScopeViolationError(
                        f"Hazard target edge '{target_id}' not found in venue '{venue_id}'"
                    )

            hazard = await self.repos.hazards.create(
                hazard_id=f"haz-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=incident.id,
                target_type=target_type,
                target_id=target_id,
                hazard_type=hazard_type,
                description=description,
                starts_at=effective_start,
                ends_at=ends_at,
                created_by=actor.id,
                ctx=ctx,
            )
            updated_inc = await self.repos.incidents.increment_route_version(
                venue_id, incident.id, ctx
            )
            await self._recompute_all_guest_routes(updated_inc, ctx)
            await self.repos.audit.append_event(
                event_id=f"evt-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=incident.id,
                event_type="HAZARD_CREATED",
                actor_type=actor.role,
                actor_id=actor.id,
                payload={
                    "hazardId": hazard.id,
                    "targetType": hazard.target_type.value,
                    "targetId": hazard.target_id,
                    "routeVersion": updated_inc.route_version,
                },
                ctx=ctx,
            )
            return hazard, updated_inc.route_version

        result = await self.repos.uow.run_in_transaction(_tx)
        if self.bus:
            await self.bus.publish(venue_id, "hazard_updated")
        return result

    async def clear_hazard(
        self, actor: Actor, venue_id: str, incident_id: str, hazard_id: str
    ) -> tuple[Hazard, int]:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.STAFF,),
            venue_id=venue_id,
            repos=self.repos,
            incident_id=incident_id,
        )

        async def _tx(ctx: object) -> tuple[Hazard, int]:
            incident = await self.repos.incidents.find_by_id(venue_id, incident_id, ctx)
            if incident is None:
                raise IncidentNotFoundError(f"Incident '{incident_id}' not found")
            if incident.status != IncidentStatus.ACTIVE:
                raise IncidentNotActiveError("Cannot clear hazard on closed incident")

            existing = await self.repos.hazards.find_by_id(venue_id, hazard_id, ctx)
            if existing is None or existing.incident_id != incident.id:
                raise ValidationError(f"Hazard '{hazard_id}' not found")

            cleared = await self.repos.hazards.clear(
                venue_id, existing.id, datetime.now(timezone.utc), ctx
            )
            updated_inc = await self.repos.incidents.increment_route_version(
                venue_id, incident.id, ctx
            )
            await self._recompute_all_guest_routes(updated_inc, ctx)
            await self.repos.audit.append_event(
                event_id=f"evt-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=incident.id,
                event_type="HAZARD_CLEARED",
                actor_type=actor.role,
                actor_id=actor.id,
                payload={"hazardId": cleared.id, "routeVersion": updated_inc.route_version},
                ctx=ctx,
            )
            return cleared, updated_inc.route_version

        result = await self.repos.uow.run_in_transaction(_tx)
        if self.bus:
            await self.bus.publish(venue_id, "hazard_updated")
        return result

    async def get_route_for_guest(
        self, actor: Actor, venue_id: str, incident_id: str, guest_id: str
    ) -> RoutePlan:
        await enforce_scope(
            actor=actor,
            allowed_roles=(ActorRole.GUEST, ActorRole.STAFF, ActorRole.SYSTEM),
            venue_id=venue_id,
            repos=self.repos,
            incident_id=incident_id,
            guest_id=guest_id,
        )

        incident = await self.repos.incidents.find_by_id(venue_id, incident_id)
        if incident is None:
            raise IncidentNotFoundError(f"Incident '{incident_id}' not found")
        if incident.status != IncidentStatus.ACTIVE:
            raise IncidentNotActiveError("Cannot get route for a closed incident")

        stored = await self.repos.route_plans.get_latest_for_guest(
            venue_id, incident.id, guest_id
        )
        if stored is not None and stored.version == incident.route_version:
            if stored.status == RoutePlanStatus.NO_SAFE_ROUTE:
                raise NoSafeRouteError(f"No safe evacuation route for guest '{guest_id}'")
            return stored

        guest = await self.repos.guests.find_by_id(venue_id, guest_id)
        if guest is None:
            raise ValidationError(f"Guest '{guest_id}' not found")

        nodes, edges = await self.repos.graph.get_venue_graph(venue_id)
        hazards = await self.repos.hazards.list_by_incident(venue_id, incident.id)

        try:
            computed = compute_evacuation_route(
                nodes=nodes,
                edges=edges,
                hazards=hazards,
                origin_code=guest.room_code,
                mobility_flag=guest.mobility_flag,
                incident_type=incident.type,
            )
            return await self.repos.route_plans.save(
                plan_id=f"rp-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=incident.id,
                guest_id=guest.id,
                version=incident.route_version,
                path=computed.path,
                total_cost=computed.total_cost,
                status=RoutePlanStatus.SAFE,
            )
        except NoSafeRouteError:
            await self.repos.route_plans.save(
                plan_id=f"rp-{uuid.uuid4()}",
                venue_id=venue_id,
                incident_id=incident.id,
                guest_id=guest.id,
                version=incident.route_version,
                path=[],
                total_cost=None,
                status=RoutePlanStatus.NO_SAFE_ROUTE,
            )
            raise

    async def _recompute_all_guest_routes(self, incident: Incident, ctx: object) -> None:
        guests = await self.repos.guests.list_by_venue(incident.venue_id, ctx)
        nodes, edges = await self.repos.graph.get_venue_graph(incident.venue_id, ctx)
        hazards = await self.repos.hazards.list_by_incident(
            incident.venue_id, incident.id, ctx
        )
        now = datetime.now(timezone.utc)

        for guest in guests:
            if guest.status in (GuestStatus.REMOVED, GuestStatus.SAFE):
                continue
            try:
                computed = compute_evacuation_route(
                    nodes=nodes,
                    edges=edges,
                    hazards=hazards,
                    origin_code=guest.room_code,
                    mobility_flag=guest.mobility_flag,
                    incident_type=incident.type,
                    now=now,
                )
                await self.repos.route_plans.save(
                    plan_id=f"rp-{uuid.uuid4()}",
                    venue_id=incident.venue_id,
                    incident_id=incident.id,
                    guest_id=guest.id,
                    version=incident.route_version,
                    path=computed.path,
                    total_cost=computed.total_cost,
                    status=RoutePlanStatus.SAFE,
                    ctx=ctx,
                )
            except NoSafeRouteError:
                await self.repos.route_plans.save(
                    plan_id=f"rp-{uuid.uuid4()}",
                    venue_id=incident.venue_id,
                    incident_id=incident.id,
                    guest_id=guest.id,
                    version=incident.route_version,
                    path=[],
                    total_cost=None,
                    status=RoutePlanStatus.NO_SAFE_ROUTE,
                    ctx=ctx,
                )
