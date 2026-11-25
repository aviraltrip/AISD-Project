from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Any, TypeVar

from app.domain.types import (
    ActorRole,
    AgentRun,
    DispatchOrder,
    DispatchStatus,
    DistressSignal,
    GraphEdge,
    GraphNode,
    Guest,
    GuestStatus,
    Hazard,
    HazardTargetType,
    Incident,
    IncidentEvent,
    IncidentType,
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

T = TypeVar("T")


class VenueRepository(ABC):
    @abstractmethod
    async def find_by_id(self, venue_id: str, ctx: Any = None) -> Venue | None: ...

    @abstractmethod
    async def list_all(self, ctx: Any = None) -> list[Venue]: ...

    @abstractmethod
    async def get_policy(
        self, venue_id: str, category: IncidentType, ctx: Any = None
    ) -> VenuePolicy | None: ...


class GraphRepository(ABC):
    @abstractmethod
    async def get_venue_graph(
        self, venue_id: str, ctx: Any = None
    ) -> tuple[list[GraphNode], list[GraphEdge]]: ...

    @abstractmethod
    async def find_node_by_code(
        self, venue_id: str, code: str, ctx: Any = None
    ) -> GraphNode | None: ...

    @abstractmethod
    async def find_node_by_id(
        self, venue_id: str, node_id: str, ctx: Any = None
    ) -> GraphNode | None: ...

    @abstractmethod
    async def find_edge_by_id(
        self, venue_id: str, edge_id: str, ctx: Any = None
    ) -> GraphEdge | None: ...


class GuestRepository(ABC):
    @abstractmethod
    async def find_by_id(
        self, venue_id: str, guest_id: str, ctx: Any = None
    ) -> Guest | None: ...

    @abstractmethod
    async def find_by_qr_code(
        self, venue_id: str, qr_code: str, ctx: Any = None
    ) -> Guest | None: ...

    @abstractmethod
    async def list_by_venue(self, venue_id: str, ctx: Any = None) -> list[Guest]: ...

    @abstractmethod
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
    ) -> Guest: ...

    @abstractmethod
    async def update_status(
        self, venue_id: str, guest_id: str, status: GuestStatus, ctx: Any = None
    ) -> Guest: ...


class IncidentRepository(ABC):
    @abstractmethod
    async def find_by_id(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> Incident | None: ...

    @abstractmethod
    async def find_active_by_venue(
        self, venue_id: str, ctx: Any = None
    ) -> Incident | None: ...

    @abstractmethod
    async def create_active(
        self,
        incident_id: str,
        venue_id: str,
        incident_type: IncidentType,
        severity: int,
        raised_by: str,
        ctx: Any = None,
    ) -> tuple[Incident, bool]: ...

    @abstractmethod
    async def update_severity(
        self, venue_id: str, incident_id: str, severity: int, ctx: Any = None
    ) -> Incident: ...

    @abstractmethod
    async def close(
        self, venue_id: str, incident_id: str, closed_at: datetime, ctx: Any = None
    ) -> Incident: ...

    @abstractmethod
    async def increment_route_version(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> Incident: ...


class SignalRepository(ABC):
    @abstractmethod
    async def find_by_id(
        self, venue_id: str, signal_id: str, ctx: Any = None
    ) -> DistressSignal | None: ...

    @abstractmethod
    async def find_by_idempotency_key(
        self, venue_id: str, idempotency_key: str, ctx: Any = None
    ) -> DistressSignal | None: ...

    @abstractmethod
    async def list_by_venue(
        self, venue_id: str, incident_id: str | None = None, ctx: Any = None
    ) -> list[DistressSignal]: ...

    @abstractmethod
    async def list_by_guest(
        self, venue_id: str, guest_id: str, ctx: Any = None
    ) -> list[DistressSignal]: ...

    @abstractmethod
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
    ) -> tuple[DistressSignal, bool]: ...

    @abstractmethod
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
    ) -> DistressSignal | None: ...

    @abstractmethod
    async def claim_stale_pending(
        self, stale_before: datetime, limit: int, ctx: Any = None
    ) -> list[DistressSignal]: ...


class HazardRepository(ABC):
    @abstractmethod
    async def find_by_id(
        self, venue_id: str, hazard_id: str, ctx: Any = None
    ) -> Hazard | None: ...

    @abstractmethod
    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[Hazard]: ...

    @abstractmethod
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
    ) -> Hazard: ...

    @abstractmethod
    async def clear(
        self, venue_id: str, hazard_id: str, cleared_at: datetime, ctx: Any = None
    ) -> Hazard: ...


class RoutePlanRepository(ABC):
    @abstractmethod
    async def get_latest_for_guest(
        self, venue_id: str, incident_id: str, guest_id: str, ctx: Any = None
    ) -> RoutePlan | None: ...

    @abstractmethod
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
    ) -> RoutePlan: ...


class DispatchRepository(ABC):
    @abstractmethod
    async def find_by_id(
        self, venue_id: str, order_id: str, ctx: Any = None
    ) -> DispatchOrder | None: ...

    @abstractmethod
    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[DispatchOrder]: ...

    @abstractmethod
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
    ) -> tuple[DispatchOrder, bool]: ...

    @abstractmethod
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
    ) -> DispatchOrder: ...


class ProposalRepository(ABC):
    @abstractmethod
    async def find_by_id(
        self, venue_id: str, proposal_id: str, ctx: Any = None
    ) -> Proposal | None: ...

    @abstractmethod
    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[Proposal]: ...

    @abstractmethod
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
    ) -> Proposal: ...

    @abstractmethod
    async def decide(
        self,
        venue_id: str,
        proposal_id: str,
        status: ProposalStatus,
        decided_by: str,
        decision_reason: str | None,
        decided_at: datetime,
        ctx: Any = None,
    ) -> Proposal: ...


class AgentRunRepository(ABC):
    @abstractmethod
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
    ) -> AgentRun: ...

    @abstractmethod
    async def complete(
        self,
        venue_id: str,
        run_id: str,
        completed_at: datetime,
        outputs: dict[str, Any] | None = None,
        approval_outcome: str | None = None,
        error: str | None = None,
        ctx: Any = None,
    ) -> AgentRun: ...

    @abstractmethod
    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[AgentRun]: ...


class AuditRepository(ABC):
    @abstractmethod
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
    ) -> IncidentEvent: ...

    @abstractmethod
    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[IncidentEvent]: ...

    @abstractmethod
    async def list_by_venue(
        self, venue_id: str, ctx: Any = None
    ) -> list[IncidentEvent]: ...


class UnitOfWork(ABC):
    @abstractmethod
    async def run_in_transaction(
        self, fn: Callable[[Any], Awaitable[T]]
    ) -> T: ...


class Repositories:
    def __init__(
        self,
        venues: VenueRepository,
        graph: GraphRepository,
        guests: GuestRepository,
        incidents: IncidentRepository,
        signals: SignalRepository,
        hazards: HazardRepository,
        route_plans: RoutePlanRepository,
        dispatches: DispatchRepository,
        proposals: ProposalRepository,
        agent_runs: AgentRunRepository,
        audit: AuditRepository,
        uow: UnitOfWork,
    ) -> None:
        self.venues = venues
        self.graph = graph
        self.guests = guests
        self.incidents = incidents
        self.signals = signals
        self.hazards = hazards
        self.route_plans = route_plans
        self.dispatches = dispatches
        self.proposals = proposals
        self.agent_runs = agent_runs
        self.audit = audit
        self.uow = uow
