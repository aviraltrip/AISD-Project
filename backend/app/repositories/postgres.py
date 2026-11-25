from __future__ import annotations

from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
from typing import Any, TypeVar

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.domain.types import (
    ActorRole,
    AgentRun,
    DispatchOrder,
    DispatchStatus,
    DistressSignal,
    EdgeType,
    GraphEdge,
    GraphNode,
    Guest,
    GuestStatus,
    Hazard,
    HazardTargetType,
    Incident,
    IncidentEvent,
    IncidentStatus,
    IncidentType,
    NodeType,
    Proposal,
    ProposalStatus,
    ProposalType,
    RoutePlan,
    RoutePlanStatus,
    SignalType,
    TriageStatus,
    Venue,
    VenuePolicy,
)
from app.ports.repositories import (
    AgentRunRepository,
    AuditRepository,
    DispatchRepository,
    GraphRepository,
    GuestRepository,
    HazardRepository,
    IncidentRepository,
    ProposalRepository,
    Repositories,
    RoutePlanRepository,
    SignalRepository,
    UnitOfWork,
    VenueRepository,
)

from .models import (
    AgentRunModel,
    DispatchOrderModel,
    DistressSignalModel,
    GraphEdgeModel,
    GraphNodeModel,
    GuestModel,
    HazardModel,
    IncidentEventModel,
    IncidentModel,
    ProposalModel,
    RoutePlanModel,
    VenueModel,
    VenuePolicyModel,
)

T = TypeVar("T")


def _to_guest(r: GuestModel) -> Guest:
    return Guest(
        id=r.id,
        venue_id=r.venue_id,
        qr_code=r.qr_code,
        name=r.name,
        room_code=r.room_code,
        floor=r.floor,
        mobility_flag=r.mobility_flag,
        status=GuestStatus(r.status),
        checked_in_at=r.checked_in_at,
        updated_at=r.updated_at,
    )


def _to_incident(r: IncidentModel) -> Incident:
    return Incident(
        id=r.id,
        venue_id=r.venue_id,
        type=IncidentType(r.type),
        status=IncidentStatus(r.status),
        severity=r.severity,
        raised_by=r.raised_by,
        route_version=r.route_version,
        created_at=r.created_at,
        closed_at=r.closed_at,
    )


def _to_signal(r: DistressSignalModel) -> DistressSignal:
    return DistressSignal(
        id=r.id,
        venue_id=r.venue_id,
        incident_id=r.incident_id,
        guest_id=r.guest_id,
        type=SignalType(r.type),
        raw_text=r.raw_text,
        audio_ref=r.audio_ref,
        audio_duration_sec=r.audio_duration_sec,
        transcript=r.transcript,
        language=r.language,
        triage_status=TriageStatus(r.triage_status),
        severity=r.severity,
        provisional_severity=r.provisional_severity,
        category=IncidentType(r.category),
        provisional_category=IncidentType(r.provisional_category),
        idempotency_key=r.idempotency_key,
        created_at=r.created_at,
        triaged_at=r.triaged_at,
    )


def _to_hazard(r: HazardModel) -> Hazard:
    return Hazard(
        id=r.id,
        venue_id=r.venue_id,
        incident_id=r.incident_id,
        target_type=HazardTargetType(r.target_type),
        target_id=r.target_id,
        hazard_type=IncidentType(r.hazard_type),
        description=r.description,
        starts_at=r.starts_at,
        ends_at=r.ends_at,
        cleared_at=r.cleared_at,
        created_by=r.created_by,
        created_at=r.created_at,
    )


def _to_dispatch(r: DispatchOrderModel) -> DispatchOrder:
    return DispatchOrder(
        id=r.id,
        venue_id=r.venue_id,
        incident_id=r.incident_id,
        responder_type=r.responder_type,
        channel=r.channel,
        contact=r.contact,
        dispatch_key=r.dispatch_key,
        status=DispatchStatus(r.status),
        attempts=r.attempts,
        last_error=r.last_error,
        acked_by=r.acked_by,
        acked_at=r.acked_at,
        created_at=r.created_at,
        updated_at=r.updated_at,
    )


def _to_proposal(r: ProposalModel) -> Proposal:
    return Proposal(
        id=r.id,
        venue_id=r.venue_id,
        incident_id=r.incident_id,
        agent_run_id=r.agent_run_id,
        proposal_type=ProposalType(r.proposal_type),
        payload=r.payload_json,
        status=ProposalStatus(r.status),
        expires_at=r.expires_at,
        decided_by=r.decided_by,
        decision_reason=r.decision_reason,
        decided_at=r.decided_at,
        created_at=r.created_at,
    )


class _SessionHelper:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._factory = session_factory

    async def run(self, ctx: Any, fn: Callable[[AsyncSession], Awaitable[T]]) -> T:
        if isinstance(ctx, AsyncSession):
            return await fn(ctx)
        async with self._factory() as session:
            return await fn(session)


class _PgUnitOfWork(UnitOfWork):
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._factory = session_factory

    async def run_in_transaction(self, fn: Callable[[Any], Awaitable[T]]) -> T:
        async with self._factory() as session:
            async with session.begin():
                return await fn(session)


class _PgVenueRepo(VenueRepository):
    def __init__(self, helper: _SessionHelper) -> None:
        self._h = helper

    async def find_by_id(self, venue_id: str, ctx: Any = None) -> Venue | None:
        async def _q(s: AsyncSession) -> Venue | None:
            r = await s.get(VenueModel, venue_id)
            if r is None:
                return None
            return Venue(
                id=r.id,
                name=r.name,
                venue_type=r.venue_type,
                auto_approve_proposals=r.auto_approve_proposals,
                latitude=r.latitude,
                longitude=r.longitude,
            )

        return await self._h.run(ctx, _q)

    async def list_all(self, ctx: Any = None) -> list[Venue]:
        async def _q(s: AsyncSession) -> list[Venue]:
            rows = (await s.execute(select(VenueModel).order_by(VenueModel.name))).scalars().all()
            return [
                Venue(
                    id=r.id,
                    name=r.name,
                    venue_type=r.venue_type,
                    auto_approve_proposals=r.auto_approve_proposals,
                    latitude=r.latitude,
                    longitude=r.longitude,
                )
                for r in rows
            ]

        return await self._h.run(ctx, _q)

    async def get_policy(
        self, venue_id: str, category: IncidentType, ctx: Any = None
    ) -> VenuePolicy | None:
        async def _q(s: AsyncSession) -> VenuePolicy | None:
            stmt = select(VenuePolicyModel).where(
                VenuePolicyModel.venue_id == venue_id,
                VenuePolicyModel.category == category.value,
            )
            r = (await s.execute(stmt)).scalar_one_or_none()
            if r is None:
                return None
            return VenuePolicy(
                id=r.id,
                venue_id=r.venue_id,
                category=IncidentType(r.category),
                dispatch_threshold=r.dispatch_threshold,
                responder_types=list(r.responder_types),
                responder_contacts=dict(r.responder_contacts),
                channels=list(r.channels),
            )

        return await self._h.run(ctx, _q)


class _PgGraphRepo(GraphRepository):
    def __init__(self, helper: _SessionHelper) -> None:
        self._h = helper

    def _to_node(self, r: GraphNodeModel) -> GraphNode:
        return GraphNode(
            id=r.id,
            venue_id=r.venue_id,
            code=r.code,
            name=r.name,
            floor=r.floor,
            node_type=NodeType(r.node_type),
            is_exit=r.is_exit,
            blocked=r.blocked,
            x=r.x,
            y=r.y,
        )

    def _to_edge(self, r: GraphEdgeModel) -> GraphEdge:
        return GraphEdge(
            id=r.id,
            venue_id=r.venue_id,
            from_node_id=r.from_node_id,
            to_node_id=r.to_node_id,
            edge_type=EdgeType(r.edge_type),
            cost_meters=r.cost_meters,
            bidirectional=r.bidirectional,
            blocked=r.blocked,
        )

    async def get_venue_graph(
        self, venue_id: str, ctx: Any = None
    ) -> tuple[list[GraphNode], list[GraphEdge]]:
        async def _q(s: AsyncSession) -> tuple[list[GraphNode], list[GraphEdge]]:
            nodes = (
                await s.execute(select(GraphNodeModel).where(GraphNodeModel.venue_id == venue_id))
            ).scalars().all()
            edges = (
                await s.execute(select(GraphEdgeModel).where(GraphEdgeModel.venue_id == venue_id))
            ).scalars().all()
            return [self._to_node(n) for n in nodes], [self._to_edge(e) for e in edges]

        return await self._h.run(ctx, _q)

    async def find_node_by_code(
        self, venue_id: str, code: str, ctx: Any = None
    ) -> GraphNode | None:
        async def _q(s: AsyncSession) -> GraphNode | None:
            stmt = select(GraphNodeModel).where(
                GraphNodeModel.venue_id == venue_id,
                GraphNodeModel.code == code,
            )
            r = (await s.execute(stmt)).scalar_one_or_none()
            return self._to_node(r) if r else None

        return await self._h.run(ctx, _q)

    async def find_node_by_id(
        self, venue_id: str, node_id: str, ctx: Any = None
    ) -> GraphNode | None:
        async def _q(s: AsyncSession) -> GraphNode | None:
            stmt = select(GraphNodeModel).where(
                GraphNodeModel.venue_id == venue_id,
                GraphNodeModel.id == node_id,
            )
            r = (await s.execute(stmt)).scalar_one_or_none()
            return self._to_node(r) if r else None

        return await self._h.run(ctx, _q)

    async def find_edge_by_id(
        self, venue_id: str, edge_id: str, ctx: Any = None
    ) -> GraphEdge | None:
        async def _q(s: AsyncSession) -> GraphEdge | None:
            stmt = select(GraphEdgeModel).where(
                GraphEdgeModel.venue_id == venue_id,
                GraphEdgeModel.id == edge_id,
            )
            r = (await s.execute(stmt)).scalar_one_or_none()
            return self._to_edge(r) if r else None

        return await self._h.run(ctx, _q)


class _PgGuestRepo(GuestRepository):
    def __init__(self, helper: _SessionHelper) -> None:
        self._h = helper

    async def find_by_id(self, venue_id: str, guest_id: str, ctx: Any = None) -> Guest | None:
        async def _q(s: AsyncSession) -> Guest | None:
            stmt = select(GuestModel).where(
                GuestModel.id == guest_id, GuestModel.venue_id == venue_id
            )
            r = (await s.execute(stmt)).scalar_one_or_none()
            return _to_guest(r) if r else None

        return await self._h.run(ctx, _q)

    async def find_by_qr_code(self, venue_id: str, qr_code: str, ctx: Any = None) -> Guest | None:
        async def _q(s: AsyncSession) -> Guest | None:
            stmt = select(GuestModel).where(
                GuestModel.venue_id == venue_id, GuestModel.qr_code == qr_code
            )
            r = (await s.execute(stmt)).scalar_one_or_none()
            return _to_guest(r) if r else None

        return await self._h.run(ctx, _q)

    async def list_by_venue(self, venue_id: str, ctx: Any = None) -> list[Guest]:
        async def _q(s: AsyncSession) -> list[Guest]:
            stmt = (
                select(GuestModel)
                .where(GuestModel.venue_id == venue_id)
                .order_by(GuestModel.checked_in_at.desc())
            )
            rows = (await s.execute(stmt)).scalars().all()
            return [_to_guest(r) for r in rows]

        return await self._h.run(ctx, _q)

    async def create(
        self,
        guest_id: str,
        venue_id: str,
        name: str,
        room_code: str,
        floor: int,
        mobility_flag: bool,
        status: GuestStatus,
        qr_code: str | None = None,
        ctx: Any = None,
    ) -> Guest:
        async def _q(s: AsyncSession) -> Guest:
            row = GuestModel(
                id=guest_id,
                venue_id=venue_id,
                qr_code=qr_code,
                name=name,
                room_code=room_code,
                floor=floor,
                mobility_flag=mobility_flag,
                status=status.value,
            )
            s.add(row)
            await s.flush()
            return _to_guest(row)

        return await self._h.run(ctx, _q)

    async def update_status(
        self, venue_id: str, guest_id: str, status: GuestStatus, ctx: Any = None
    ) -> Guest:
        async def _q(s: AsyncSession) -> Guest:
            stmt = select(GuestModel).where(
                GuestModel.id == guest_id, GuestModel.venue_id == venue_id
            )
            row = (await s.execute(stmt)).scalar_one_or_none()
            if row is None:
                raise KeyError("Guest not found in venue")
            row.status = status.value
            row.updated_at = datetime.now(timezone.utc)
            await s.flush()
            return _to_guest(row)

        return await self._h.run(ctx, _q)


class _PgIncidentRepo(IncidentRepository):
    def __init__(self, helper: _SessionHelper) -> None:
        self._h = helper

    async def find_by_id(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> Incident | None:
        async def _q(s: AsyncSession) -> Incident | None:
            stmt = select(IncidentModel).where(
                IncidentModel.id == incident_id, IncidentModel.venue_id == venue_id
            )
            r = (await s.execute(stmt)).scalar_one_or_none()
            return _to_incident(r) if r else None

        return await self._h.run(ctx, _q)

    async def find_active_by_venue(self, venue_id: str, ctx: Any = None) -> Incident | None:
        async def _q(s: AsyncSession) -> Incident | None:
            stmt = select(IncidentModel).where(
                IncidentModel.venue_id == venue_id, IncidentModel.status == "ACTIVE"
            )
            r = (await s.execute(stmt)).scalar_one_or_none()
            return _to_incident(r) if r else None

        return await self._h.run(ctx, _q)

    async def create_active(
        self,
        incident_id: str,
        venue_id: str,
        incident_type: IncidentType,
        severity: int,
        raised_by: str,
        ctx: Any = None,
    ) -> tuple[Incident, bool]:
        async def _q(s: AsyncSession) -> tuple[Incident, bool]:
            existing = (
                await s.execute(
                    select(IncidentModel).where(
                        IncidentModel.venue_id == venue_id, IncidentModel.status == "ACTIVE"
                    )
                )
            ).scalar_one_or_none()
            if existing is not None:
                return _to_incident(existing), False
            try:
                async with s.begin_nested():
                    row = IncidentModel(
                        id=incident_id,
                        venue_id=venue_id,
                        type=incident_type.value,
                        status="ACTIVE",
                        severity=severity,
                        raised_by=raised_by,
                    )
                    s.add(row)
                    await s.flush()
                return _to_incident(row), True
            except IntegrityError:
                race = (
                    await s.execute(
                        select(IncidentModel).where(
                            IncidentModel.venue_id == venue_id, IncidentModel.status == "ACTIVE"
                        )
                    )
                ).scalar_one()
                return _to_incident(race), False

        return await self._h.run(ctx, _q)

    async def update_severity(
        self, venue_id: str, incident_id: str, severity: int, ctx: Any = None
    ) -> Incident:
        async def _q(s: AsyncSession) -> Incident:
            row = (
                await s.execute(
                    select(IncidentModel).where(
                        IncidentModel.id == incident_id, IncidentModel.venue_id == venue_id
                    )
                )
            ).scalar_one()
            row.severity = severity
            await s.flush()
            return _to_incident(row)

        return await self._h.run(ctx, _q)

    async def close(
        self, venue_id: str, incident_id: str, closed_at: datetime, ctx: Any = None
    ) -> Incident:
        async def _q(s: AsyncSession) -> Incident:
            row = (
                await s.execute(
                    select(IncidentModel).where(
                        IncidentModel.id == incident_id, IncidentModel.venue_id == venue_id
                    )
                )
            ).scalar_one()
            row.status = "CLOSED"
            row.closed_at = closed_at
            await s.flush()
            return _to_incident(row)

        return await self._h.run(ctx, _q)

    async def increment_route_version(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> Incident:
        async def _q(s: AsyncSession) -> Incident:
            row = (
                await s.execute(
                    select(IncidentModel).where(
                        IncidentModel.id == incident_id, IncidentModel.venue_id == venue_id
                    )
                )
            ).scalar_one()
            row.route_version += 1
            await s.flush()
            return _to_incident(row)

        return await self._h.run(ctx, _q)


class _PgSignalRepo(SignalRepository):
    def __init__(self, helper: _SessionHelper) -> None:
        self._h = helper

    async def find_by_id(
        self, venue_id: str, signal_id: str, ctx: Any = None
    ) -> DistressSignal | None:
        async def _q(s: AsyncSession) -> DistressSignal | None:
            stmt = select(DistressSignalModel).where(
                DistressSignalModel.id == signal_id, DistressSignalModel.venue_id == venue_id
            )
            r = (await s.execute(stmt)).scalar_one_or_none()
            return _to_signal(r) if r else None

        return await self._h.run(ctx, _q)

    async def find_by_idempotency_key(
        self, venue_id: str, idempotency_key: str, ctx: Any = None
    ) -> DistressSignal | None:
        async def _q(s: AsyncSession) -> DistressSignal | None:
            stmt = select(DistressSignalModel).where(
                DistressSignalModel.venue_id == venue_id,
                DistressSignalModel.idempotency_key == idempotency_key,
            )
            r = (await s.execute(stmt)).scalar_one_or_none()
            return _to_signal(r) if r else None

        return await self._h.run(ctx, _q)

    async def list_by_venue(
        self, venue_id: str, incident_id: str | None = None, ctx: Any = None
    ) -> list[DistressSignal]:
        async def _q(s: AsyncSession) -> list[DistressSignal]:
            stmt = select(DistressSignalModel).where(DistressSignalModel.venue_id == venue_id)
            if incident_id is not None:
                stmt = stmt.where(DistressSignalModel.incident_id == incident_id)
            stmt = stmt.order_by(DistressSignalModel.created_at.desc())
            rows = (await s.execute(stmt)).scalars().all()
            return [_to_signal(r) for r in rows]

        return await self._h.run(ctx, _q)

    async def list_by_guest(
        self, venue_id: str, guest_id: str, ctx: Any = None
    ) -> list[DistressSignal]:
        async def _q(s: AsyncSession) -> list[DistressSignal]:
            stmt = (
                select(DistressSignalModel)
                .where(
                    DistressSignalModel.venue_id == venue_id,
                    DistressSignalModel.guest_id == guest_id,
                )
                .order_by(DistressSignalModel.created_at.desc())
            )
            rows = (await s.execute(stmt)).scalars().all()
            return [_to_signal(r) for r in rows]

        return await self._h.run(ctx, _q)

    async def create(
        self,
        signal_id: str,
        venue_id: str,
        incident_id: str | None,
        guest_id: str,
        signal_type: SignalType,
        raw_text: str | None,
        audio_ref: str | None,
        audio_duration_sec: float | None,
        language: str,
        triage_status: TriageStatus,
        severity: int,
        provisional_severity: int,
        category: IncidentType,
        provisional_category: IncidentType,
        idempotency_key: str,
        ctx: Any = None,
    ) -> tuple[DistressSignal, bool]:
        async def _q(s: AsyncSession) -> tuple[DistressSignal, bool]:
            existing = (
                await s.execute(
                    select(DistressSignalModel).where(
                        DistressSignalModel.venue_id == venue_id,
                        DistressSignalModel.idempotency_key == idempotency_key,
                    )
                )
            ).scalar_one_or_none()
            if existing is not None:
                return _to_signal(existing), False
            try:
                async with s.begin_nested():
                    row = DistressSignalModel(
                        id=signal_id,
                        venue_id=venue_id,
                        incident_id=incident_id,
                        guest_id=guest_id,
                        type=signal_type.value,
                        raw_text=raw_text,
                        audio_ref=audio_ref,
                        audio_duration_sec=audio_duration_sec,
                        language=language,
                        triage_status=triage_status.value,
                        severity=severity,
                        provisional_severity=provisional_severity,
                        category=category.value,
                        provisional_category=provisional_category.value,
                        idempotency_key=idempotency_key,
                    )
                    s.add(row)
                    await s.flush()
                return _to_signal(row), True
            except IntegrityError:
                race = (
                    await s.execute(
                        select(DistressSignalModel).where(
                            DistressSignalModel.venue_id == venue_id,
                            DistressSignalModel.idempotency_key == idempotency_key,
                        )
                    )
                ).scalar_one()
                return _to_signal(race), False

        return await self._h.run(ctx, _q)

    async def update_triage(
        self,
        venue_id: str,
        signal_id: str,
        triage_status: TriageStatus,
        severity: int,
        category: IncidentType,
        language: str,
        transcript: str | None,
        triaged_at: datetime,
        ctx: Any = None,
    ) -> DistressSignal | None:
        async def _q(s: AsyncSession) -> DistressSignal | None:
            values: dict[str, Any] = {
                "triage_status": triage_status.value,
                "severity": severity,
                "category": category.value,
                "language": language,
                "triaged_at": triaged_at,
            }
            if transcript is not None:
                values["transcript"] = transcript
            stmt = (
                update(DistressSignalModel)
                .where(
                    DistressSignalModel.id == signal_id,
                    DistressSignalModel.venue_id == venue_id,
                    DistressSignalModel.triage_status == "PENDING",
                )
                .values(**values)
            )
            res = await s.execute(stmt)
            if res.rowcount == 0:
                return None
            row = (
                await s.execute(
                    select(DistressSignalModel).where(
                        DistressSignalModel.id == signal_id,
                        DistressSignalModel.venue_id == venue_id,
                    )
                )
            ).scalar_one_or_none()
            return _to_signal(row) if row else None

        return await self._h.run(ctx, _q)

    async def claim_stale_pending(
        self, stale_before: datetime, limit: int, ctx: Any = None
    ) -> list[DistressSignal]:
        async def _q(s: AsyncSession) -> list[DistressSignal]:
            stmt = (
                select(DistressSignalModel)
                .where(
                    DistressSignalModel.triage_status == "PENDING",
                    DistressSignalModel.created_at <= stale_before,
                )
                .order_by(DistressSignalModel.created_at.asc())
                .limit(limit)
                .with_for_update(skip_locked=True)
            )
            rows = (await s.execute(stmt)).scalars().all()
            return [_to_signal(r) for r in rows]

        return await self._h.run(ctx, _q)


class _PgHazardRepo(HazardRepository):
    def __init__(self, helper: _SessionHelper) -> None:
        self._h = helper

    async def find_by_id(self, venue_id: str, hazard_id: str, ctx: Any = None) -> Hazard | None:
        async def _q(s: AsyncSession) -> Hazard | None:
            row = (
                await s.execute(
                    select(HazardModel).where(
                        HazardModel.id == hazard_id, HazardModel.venue_id == venue_id
                    )
                )
            ).scalar_one_or_none()
            return _to_hazard(row) if row else None

        return await self._h.run(ctx, _q)

    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[Hazard]:
        async def _q(s: AsyncSession) -> list[Hazard]:
            rows = (
                await s.execute(
                    select(HazardModel)
                    .where(
                        HazardModel.venue_id == venue_id, HazardModel.incident_id == incident_id
                    )
                    .order_by(HazardModel.created_at.desc())
                )
            ).scalars().all()
            return [_to_hazard(r) for r in rows]

        return await self._h.run(ctx, _q)

    async def create(
        self,
        hazard_id: str,
        venue_id: str,
        incident_id: str,
        target_type: HazardTargetType,
        target_id: str,
        hazard_type: IncidentType,
        description: str | None,
        starts_at: datetime,
        ends_at: datetime | None,
        created_by: str,
        ctx: Any = None,
    ) -> Hazard:
        async def _q(s: AsyncSession) -> Hazard:
            row = HazardModel(
                id=hazard_id,
                venue_id=venue_id,
                incident_id=incident_id,
                target_type=target_type.value,
                target_id=target_id,
                hazard_type=hazard_type.value,
                description=description,
                starts_at=starts_at,
                ends_at=ends_at,
                created_by=created_by,
            )
            s.add(row)
            await s.flush()
            return _to_hazard(row)

        return await self._h.run(ctx, _q)

    async def clear(
        self, venue_id: str, hazard_id: str, cleared_at: datetime, ctx: Any = None
    ) -> Hazard:
        async def _q(s: AsyncSession) -> Hazard:
            row = (
                await s.execute(
                    select(HazardModel).where(
                        HazardModel.id == hazard_id, HazardModel.venue_id == venue_id
                    )
                )
            ).scalar_one()
            row.cleared_at = cleared_at
            await s.flush()
            return _to_hazard(row)

        return await self._h.run(ctx, _q)


class _PgRoutePlanRepo(RoutePlanRepository):
    def __init__(self, helper: _SessionHelper) -> None:
        self._h = helper

    async def get_latest_for_guest(
        self, venue_id: str, incident_id: str, guest_id: str, ctx: Any = None
    ) -> RoutePlan | None:
        async def _q(s: AsyncSession) -> RoutePlan | None:
            stmt = (
                select(RoutePlanModel)
                .where(
                    RoutePlanModel.venue_id == venue_id,
                    RoutePlanModel.incident_id == incident_id,
                    RoutePlanModel.guest_id == guest_id,
                )
                .order_by(RoutePlanModel.version.desc())
                .limit(1)
            )
            r = (await s.execute(stmt)).scalar_one_or_none()
            if r is None:
                return None
            return RoutePlan(
                id=r.id,
                venue_id=r.venue_id,
                incident_id=r.incident_id,
                guest_id=r.guest_id,
                version=r.version,
                path=list(r.path_json),
                total_cost=r.total_cost,
                status=RoutePlanStatus(r.status),
                computed_at=r.computed_at,
            )

        return await self._h.run(ctx, _q)

    async def save(
        self,
        plan_id: str,
        venue_id: str,
        incident_id: str,
        guest_id: str,
        version: int,
        path: list[str],
        total_cost: float | None,
        status: RoutePlanStatus,
        ctx: Any = None,
    ) -> RoutePlan:
        async def _q(s: AsyncSession) -> RoutePlan:
            existing = (
                await s.execute(
                    select(RoutePlanModel).where(
                        RoutePlanModel.incident_id == incident_id,
                        RoutePlanModel.guest_id == guest_id,
                        RoutePlanModel.version == version,
                    )
                )
            ).scalar_one_or_none()
            if existing is not None:
                existing.path_json = path
                existing.total_cost = total_cost
                existing.status = status.value
                existing.computed_at = datetime.now(timezone.utc)
                await s.flush()
                row = existing
            else:
                row = RoutePlanModel(
                    id=plan_id,
                    venue_id=venue_id,
                    incident_id=incident_id,
                    guest_id=guest_id,
                    version=version,
                    path_json=path,
                    total_cost=total_cost,
                    status=status.value,
                )
                s.add(row)
                await s.flush()
            return RoutePlan(
                id=row.id,
                venue_id=row.venue_id,
                incident_id=row.incident_id,
                guest_id=row.guest_id,
                version=row.version,
                path=list(row.path_json),
                total_cost=row.total_cost,
                status=RoutePlanStatus(row.status),
                computed_at=row.computed_at,
            )

        return await self._h.run(ctx, _q)


class _PgDispatchRepo(DispatchRepository):
    def __init__(self, helper: _SessionHelper) -> None:
        self._h = helper

    async def find_by_id(
        self, venue_id: str, order_id: str, ctx: Any = None
    ) -> DispatchOrder | None:
        async def _q(s: AsyncSession) -> DispatchOrder | None:
            row = (
                await s.execute(
                    select(DispatchOrderModel).where(
                        DispatchOrderModel.id == order_id, DispatchOrderModel.venue_id == venue_id
                    )
                )
            ).scalar_one_or_none()
            return _to_dispatch(row) if row else None

        return await self._h.run(ctx, _q)

    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[DispatchOrder]:
        async def _q(s: AsyncSession) -> list[DispatchOrder]:
            rows = (
                await s.execute(
                    select(DispatchOrderModel)
                    .where(
                        DispatchOrderModel.venue_id == venue_id,
                        DispatchOrderModel.incident_id == incident_id,
                    )
                    .order_by(DispatchOrderModel.created_at.asc())
                )
            ).scalars().all()
            return [_to_dispatch(r) for r in rows]

        return await self._h.run(ctx, _q)

    async def create_or_get(
        self,
        order_id: str,
        venue_id: str,
        incident_id: str,
        responder_type: str,
        channel: str,
        contact: str,
        dispatch_key: str,
        ctx: Any = None,
    ) -> tuple[DispatchOrder, bool]:
        async def _q(s: AsyncSession) -> tuple[DispatchOrder, bool]:
            existing = (
                await s.execute(
                    select(DispatchOrderModel).where(
                        DispatchOrderModel.dispatch_key == dispatch_key
                    )
                )
            ).scalar_one_or_none()
            if existing is not None:
                return _to_dispatch(existing), False
            try:
                async with s.begin_nested():
                    row = DispatchOrderModel(
                        id=order_id,
                        venue_id=venue_id,
                        incident_id=incident_id,
                        responder_type=responder_type,
                        channel=channel,
                        contact=contact,
                        dispatch_key=dispatch_key,
                        status="QUEUED",
                    )
                    s.add(row)
                    await s.flush()
                return _to_dispatch(row), True
            except IntegrityError:
                race = (
                    await s.execute(
                        select(DispatchOrderModel).where(
                            DispatchOrderModel.dispatch_key == dispatch_key
                        )
                    )
                ).scalar_one()
                return _to_dispatch(race), False

        return await self._h.run(ctx, _q)

    async def update_delivery(
        self,
        venue_id: str,
        order_id: str,
        status: DispatchStatus,
        attempts: int,
        last_error: str | None = None,
        acked_by: str | None = None,
        acked_at: datetime | None = None,
        ctx: Any = None,
    ) -> DispatchOrder:
        async def _q(s: AsyncSession) -> DispatchOrder:
            row = (
                await s.execute(
                    select(DispatchOrderModel).where(
                        DispatchOrderModel.id == order_id, DispatchOrderModel.venue_id == venue_id
                    )
                )
            ).scalar_one()
            row.status = status.value
            row.attempts = attempts
            row.last_error = last_error
            if acked_by is not None:
                row.acked_by = acked_by
            if acked_at is not None:
                row.acked_at = acked_at
            await s.flush()
            return _to_dispatch(row)

        return await self._h.run(ctx, _q)


class _PgProposalRepo(ProposalRepository):
    def __init__(self, helper: _SessionHelper) -> None:
        self._h = helper

    async def find_by_id(
        self, venue_id: str, proposal_id: str, ctx: Any = None
    ) -> Proposal | None:
        async def _q(s: AsyncSession) -> Proposal | None:
            row = (
                await s.execute(
                    select(ProposalModel).where(
                        ProposalModel.id == proposal_id, ProposalModel.venue_id == venue_id
                    )
                )
            ).scalar_one_or_none()
            return _to_proposal(row) if row else None

        return await self._h.run(ctx, _q)

    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[Proposal]:
        async def _q(s: AsyncSession) -> list[Proposal]:
            rows = (
                await s.execute(
                    select(ProposalModel)
                    .where(
                        ProposalModel.venue_id == venue_id,
                        ProposalModel.incident_id == incident_id,
                    )
                    .order_by(ProposalModel.created_at.desc())
                )
            ).scalars().all()
            return [_to_proposal(r) for r in rows]

        return await self._h.run(ctx, _q)

    async def create(
        self,
        proposal_id: str,
        venue_id: str,
        incident_id: str,
        agent_run_id: str,
        proposal_type: ProposalType,
        payload: dict[str, Any],
        expires_at: datetime,
        ctx: Any = None,
    ) -> Proposal:
        async def _q(s: AsyncSession) -> Proposal:
            row = ProposalModel(
                id=proposal_id,
                venue_id=venue_id,
                incident_id=incident_id,
                agent_run_id=agent_run_id,
                proposal_type=proposal_type.value,
                payload_json=payload,
                expires_at=expires_at,
            )
            s.add(row)
            await s.flush()
            return _to_proposal(row)

        return await self._h.run(ctx, _q)

    async def decide(
        self,
        venue_id: str,
        proposal_id: str,
        status: ProposalStatus,
        decided_by: str,
        decision_reason: str | None,
        decided_at: datetime,
        ctx: Any = None,
    ) -> Proposal:
        async def _q(s: AsyncSession) -> Proposal:
            row = (
                await s.execute(
                    select(ProposalModel).where(
                        ProposalModel.id == proposal_id, ProposalModel.venue_id == venue_id
                    )
                )
            ).scalar_one()
            row.status = status.value
            row.decided_by = decided_by
            row.decision_reason = decision_reason
            row.decided_at = decided_at
            await s.flush()
            return _to_proposal(row)

        return await self._h.run(ctx, _q)


class _PgAgentRunRepo(AgentRunRepository):
    def __init__(self, helper: _SessionHelper) -> None:
        self._h = helper

    def _to_run(self, r: AgentRunModel) -> AgentRun:
        return AgentRun(
            id=r.id,
            venue_id=r.venue_id,
            incident_id=r.incident_id,
            graph_name=r.graph_name,
            model=r.model,
            prompt_version=r.prompt_version,
            inputs=r.inputs_json,
            outputs=r.outputs_json,
            approval_outcome=r.approval_outcome,
            error=r.error,
            created_at=r.created_at,
            completed_at=r.completed_at,
        )

    async def create(
        self,
        run_id: str,
        venue_id: str,
        incident_id: str | None,
        graph_name: str,
        model: str,
        prompt_version: str,
        inputs: dict[str, Any],
        ctx: Any = None,
    ) -> AgentRun:
        async def _q(s: AsyncSession) -> AgentRun:
            row = AgentRunModel(
                id=run_id,
                venue_id=venue_id,
                incident_id=incident_id,
                graph_name=graph_name,
                model=model,
                prompt_version=prompt_version,
                inputs_json=inputs,
            )
            s.add(row)
            await s.flush()
            return self._to_run(row)

        return await self._h.run(ctx, _q)

    async def complete(
        self,
        venue_id: str,
        run_id: str,
        completed_at: datetime,
        outputs: dict[str, Any] | None = None,
        approval_outcome: str | None = None,
        error: str | None = None,
        ctx: Any = None,
    ) -> AgentRun:
        async def _q(s: AsyncSession) -> AgentRun:
            row = (
                await s.execute(
                    select(AgentRunModel).where(
                        AgentRunModel.id == run_id, AgentRunModel.venue_id == venue_id
                    )
                )
            ).scalar_one()
            if outputs is not None:
                row.outputs_json = outputs
            if approval_outcome is not None:
                row.approval_outcome = approval_outcome
            if error is not None:
                row.error = error
            row.completed_at = completed_at
            await s.flush()
            return self._to_run(row)

        return await self._h.run(ctx, _q)

    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[AgentRun]:
        async def _q(s: AsyncSession) -> list[AgentRun]:
            rows = (
                await s.execute(
                    select(AgentRunModel)
                    .where(
                        AgentRunModel.venue_id == venue_id,
                        AgentRunModel.incident_id == incident_id,
                    )
                    .order_by(AgentRunModel.created_at.desc())
                )
            ).scalars().all()
            return [self._to_run(r) for r in rows]

        return await self._h.run(ctx, _q)


class _PgAuditRepo(AuditRepository):
    def __init__(self, helper: _SessionHelper) -> None:
        self._h = helper

    def _to_event(self, r: IncidentEventModel) -> IncidentEvent:
        return IncidentEvent(
            id=r.id,
            venue_id=r.venue_id,
            incident_id=r.incident_id,
            seq=int(r.seq),
            event_type=r.event_type,
            actor_type=ActorRole(r.actor_type),
            actor_id=r.actor_id,
            payload=r.payload_json,
            created_at=r.created_at,
        )

    async def append_event(
        self,
        event_id: str,
        venue_id: str,
        incident_id: str | None,
        event_type: str,
        actor_type: ActorRole,
        actor_id: str,
        payload: dict[str, Any],
        ctx: Any = None,
    ) -> IncidentEvent:
        async def _q(s: AsyncSession) -> IncidentEvent:
            row = IncidentEventModel(
                id=event_id,
                venue_id=venue_id,
                incident_id=incident_id,
                event_type=event_type,
                actor_type=actor_type.value,
                actor_id=actor_id,
                payload_json=payload,
            )
            s.add(row)
            await s.flush()
            return self._to_event(row)

        return await self._h.run(ctx, _q)

    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[IncidentEvent]:
        async def _q(s: AsyncSession) -> list[IncidentEvent]:
            rows = (
                await s.execute(
                    select(IncidentEventModel)
                    .where(
                        IncidentEventModel.venue_id == venue_id,
                        IncidentEventModel.incident_id == incident_id,
                    )
                    .order_by(IncidentEventModel.created_at.asc(), IncidentEventModel.seq.asc())
                )
            ).scalars().all()
            return [self._to_event(r) for r in rows]

        return await self._h.run(ctx, _q)

    async def list_by_venue(self, venue_id: str, ctx: Any = None) -> list[IncidentEvent]:
        async def _q(s: AsyncSession) -> list[IncidentEvent]:
            rows = (
                await s.execute(
                    select(IncidentEventModel)
                    .where(IncidentEventModel.venue_id == venue_id)
                    .order_by(IncidentEventModel.created_at.asc(), IncidentEventModel.seq.asc())
                )
            ).scalars().all()
            return [self._to_event(r) for r in rows]

        return await self._h.run(ctx, _q)


def create_postgres_repositories(session_factory: async_sessionmaker[AsyncSession]) -> Repositories:
    helper = _SessionHelper(session_factory)
    return Repositories(
        venues=_PgVenueRepo(helper),
        graph=_PgGraphRepo(helper),
        guests=_PgGuestRepo(helper),
        incidents=_PgIncidentRepo(helper),
        signals=_PgSignalRepo(helper),
        hazards=_PgHazardRepo(helper),
        route_plans=_PgRoutePlanRepo(helper),
        dispatches=_PgDispatchRepo(helper),
        proposals=_PgProposalRepo(helper),
        agent_runs=_PgAgentRunRepo(helper),
        audit=_PgAuditRepo(helper),
        uow=_PgUnitOfWork(session_factory),
    )
