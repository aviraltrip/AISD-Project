from __future__ import annotations

import copy
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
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
    IncidentStatus,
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

T = TypeVar("T")


@dataclass
class MemoryStore:
    venues: dict[str, Venue] = field(default_factory=dict)
    policies: dict[str, VenuePolicy] = field(default_factory=dict)
    nodes: dict[str, GraphNode] = field(default_factory=dict)
    edges: dict[str, GraphEdge] = field(default_factory=dict)
    guests: dict[str, Guest] = field(default_factory=dict)
    incidents: dict[str, Incident] = field(default_factory=dict)
    signals: dict[str, DistressSignal] = field(default_factory=dict)
    hazards: dict[str, Hazard] = field(default_factory=dict)
    route_plans: dict[str, RoutePlan] = field(default_factory=dict)
    dispatches: dict[str, DispatchOrder] = field(default_factory=dict)
    proposals: dict[str, Proposal] = field(default_factory=dict)
    agent_runs: dict[str, AgentRun] = field(default_factory=dict)
    events: list[IncidentEvent] = field(default_factory=list)
    event_seq: int = 0
    locked_signal_ids: set[str] = field(default_factory=set)
    fail_next_event_insert: bool = False
    fail_reads: bool = False


class _MemoryUnitOfWork(UnitOfWork):
    def __init__(self, store: MemoryStore) -> None:
        self.store = store

    async def run_in_transaction(self, fn: Callable[[Any], Awaitable[T]]) -> T:
        snapshot = copy.deepcopy(self.store)
        try:
            return await fn(self.store)
        except Exception:
            self.store.venues = snapshot.venues
            self.store.policies = snapshot.policies
            self.store.nodes = snapshot.nodes
            self.store.edges = snapshot.edges
            self.store.guests = snapshot.guests
            self.store.incidents = snapshot.incidents
            self.store.signals = snapshot.signals
            self.store.hazards = snapshot.hazards
            self.store.route_plans = snapshot.route_plans
            self.store.dispatches = snapshot.dispatches
            self.store.proposals = snapshot.proposals
            self.store.agent_runs = snapshot.agent_runs
            self.store.events = snapshot.events
            self.store.event_seq = snapshot.event_seq
            self.store.locked_signal_ids = snapshot.locked_signal_ids
            raise


class _MemoryVenueRepo(VenueRepository):
    def __init__(self, store: MemoryStore) -> None:
        self.store = store

    def _assert_healthy(self) -> None:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")

    async def find_by_id(self, venue_id: str, ctx: Any = None) -> Venue | None:
        self._assert_healthy()
        return self.store.venues.get(venue_id)

    async def list_all(self, ctx: Any = None) -> list[Venue]:
        self._assert_healthy()
        return list(self.store.venues.values())

    async def get_policy(
        self, venue_id: str, category: IncidentType, ctx: Any = None
    ) -> VenuePolicy | None:
        self._assert_healthy()
        return self.store.policies.get(f"{venue_id}:{category.value}")


class _MemoryGraphRepo(GraphRepository):
    def __init__(self, store: MemoryStore) -> None:
        self.store = store

    def _assert_healthy(self) -> None:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")

    async def get_venue_graph(
        self, venue_id: str, ctx: Any = None
    ) -> tuple[list[GraphNode], list[GraphEdge]]:
        self._assert_healthy()
        nodes = [n for n in self.store.nodes.values() if n.venue_id == venue_id]
        edges = [e for e in self.store.edges.values() if e.venue_id == venue_id]
        return nodes, edges

    async def find_node_by_code(
        self, venue_id: str, code: str, ctx: Any = None
    ) -> GraphNode | None:
        self._assert_healthy()
        for n in self.store.nodes.values():
            if n.venue_id == venue_id and n.code == code:
                return n
        return None

    async def find_node_by_id(
        self, venue_id: str, node_id: str, ctx: Any = None
    ) -> GraphNode | None:
        self._assert_healthy()
        node = self.store.nodes.get(node_id)
        return node if node and node.venue_id == venue_id else None

    async def find_edge_by_id(
        self, venue_id: str, edge_id: str, ctx: Any = None
    ) -> GraphEdge | None:
        self._assert_healthy()
        edge = self.store.edges.get(edge_id)
        return edge if edge and edge.venue_id == venue_id else None


class _MemoryGuestRepo(GuestRepository):
    def __init__(self, store: MemoryStore) -> None:
        self.store = store

    def _assert_healthy(self) -> None:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")

    async def find_by_id(
        self, venue_id: str, guest_id: str, ctx: Any = None
    ) -> Guest | None:
        self._assert_healthy()
        guest = self.store.guests.get(guest_id)
        return guest if guest and guest.venue_id == venue_id else None

    async def find_by_qr_code(
        self, venue_id: str, qr_code: str, ctx: Any = None
    ) -> Guest | None:
        self._assert_healthy()
        for guest in self.store.guests.values():
            if guest.venue_id == venue_id and guest.qr_code == qr_code:
                return guest
        return None

    async def list_by_venue(self, venue_id: str, ctx: Any = None) -> list[Guest]:
        self._assert_healthy()
        return [g for g in self.store.guests.values() if g.venue_id == venue_id]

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
        now = datetime.now(timezone.utc)
        guest = Guest(
            id=guest_id,
            venue_id=venue_id,
            qr_code=qr_code,
            name=name,
            room_code=room_code,
            floor=floor,
            mobility_flag=mobility_flag,
            status=status,
            checked_in_at=now,
            updated_at=now,
        )
        self.store.guests[guest.id] = guest
        return guest

    async def update_status(
        self, venue_id: str, guest_id: str, status: GuestStatus, ctx: Any = None
    ) -> Guest:
        existing = self.store.guests.get(guest_id)
        if not existing or existing.venue_id != venue_id:
            raise KeyError("Guest not found in venue")
        existing.status = status
        existing.updated_at = datetime.now(timezone.utc)
        return existing


class _MemoryIncidentRepo(IncidentRepository):
    def __init__(self, store: MemoryStore) -> None:
        self.store = store

    def _assert_healthy(self) -> None:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")

    async def find_by_id(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> Incident | None:
        self._assert_healthy()
        inc = self.store.incidents.get(incident_id)
        return inc if inc and inc.venue_id == venue_id else None

    async def find_active_by_venue(
        self, venue_id: str, ctx: Any = None
    ) -> Incident | None:
        self._assert_healthy()
        for inc in self.store.incidents.values():
            if inc.venue_id == venue_id and inc.status == IncidentStatus.ACTIVE:
                return inc
        return None

    async def create_active(
        self,
        incident_id: str,
        venue_id: str,
        incident_type: IncidentType,
        severity: int,
        raised_by: str,
        ctx: Any = None,
    ) -> tuple[Incident, bool]:
        for existing in self.store.incidents.values():
            if existing.venue_id == venue_id and existing.status == IncidentStatus.ACTIVE:
                return existing, False
        created = Incident(
            id=incident_id,
            venue_id=venue_id,
            type=incident_type,
            status=IncidentStatus.ACTIVE,
            severity=severity,
            raised_by=raised_by,
            route_version=1,
            created_at=datetime.now(timezone.utc),
            closed_at=None,
        )
        self.store.incidents[created.id] = created
        return created, True

    async def update_severity(
        self, venue_id: str, incident_id: str, severity: int, ctx: Any = None
    ) -> Incident:
        existing = self.store.incidents.get(incident_id)
        if not existing or existing.venue_id != venue_id:
            raise KeyError("Incident not found in venue")
        existing.severity = severity
        return existing

    async def close(
        self, venue_id: str, incident_id: str, closed_at: datetime, ctx: Any = None
    ) -> Incident:
        existing = self.store.incidents.get(incident_id)
        if not existing or existing.venue_id != venue_id:
            raise KeyError("Incident not found in venue")
        existing.status = IncidentStatus.CLOSED
        existing.closed_at = closed_at
        return existing

    async def increment_route_version(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> Incident:
        existing = self.store.incidents.get(incident_id)
        if not existing or existing.venue_id != venue_id:
            raise KeyError("Incident not found in venue")
        existing.route_version += 1
        return existing


class _MemorySignalRepo(SignalRepository):
    def __init__(self, store: MemoryStore) -> None:
        self.store = store

    def _assert_healthy(self) -> None:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")

    async def find_by_id(
        self, venue_id: str, signal_id: str, ctx: Any = None
    ) -> DistressSignal | None:
        self._assert_healthy()
        sig = self.store.signals.get(signal_id)
        return sig if sig and sig.venue_id == venue_id else None

    async def find_by_idempotency_key(
        self, venue_id: str, idempotency_key: str, ctx: Any = None
    ) -> DistressSignal | None:
        self._assert_healthy()
        for sig in self.store.signals.values():
            if sig.venue_id == venue_id and sig.idempotency_key == idempotency_key:
                return sig
        return None

    async def list_by_venue(
        self, venue_id: str, incident_id: str | None = None, ctx: Any = None
    ) -> list[DistressSignal]:
        self._assert_healthy()
        return [
            s
            for s in self.store.signals.values()
            if s.venue_id == venue_id and (incident_id is None or s.incident_id == incident_id)
        ]

    async def list_by_guest(
        self, venue_id: str, guest_id: str, ctx: Any = None
    ) -> list[DistressSignal]:
        self._assert_healthy()
        return [
            s
            for s in self.store.signals.values()
            if s.venue_id == venue_id and s.guest_id == guest_id
        ]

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
        for existing in self.store.signals.values():
            if existing.venue_id == venue_id and existing.idempotency_key == idempotency_key:
                return existing, False
        created = DistressSignal(
            id=signal_id,
            venue_id=venue_id,
            incident_id=incident_id,
            guest_id=guest_id,
            type=signal_type,
            raw_text=raw_text,
            audio_ref=audio_ref,
            audio_duration_sec=audio_duration_sec,
            language=language,
            triage_status=triage_status,
            severity=severity,
            provisional_severity=provisional_severity,
            category=category,
            provisional_category=provisional_category,
            idempotency_key=idempotency_key,
            created_at=datetime.now(timezone.utc),
        )
        self.store.signals[created.id] = created
        return created, True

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
        existing = self.store.signals.get(signal_id)
        if not existing or existing.venue_id != venue_id:
            return None
        if existing.triage_status != TriageStatus.PENDING:
            return None
        existing.triage_status = triage_status
        existing.severity = severity
        existing.category = category
        existing.language = language
        if transcript is not None:
            existing.transcript = transcript
        existing.triaged_at = triaged_at
        return existing

    async def claim_stale_pending(
        self, stale_before: datetime, limit: int, ctx: Any = None
    ) -> list[DistressSignal]:
        claimed: list[DistressSignal] = []
        for sig in self.store.signals.values():
            if len(claimed) >= limit:
                break
            if (
                sig.triage_status == TriageStatus.PENDING
                and sig.created_at.timestamp() <= stale_before.timestamp()
                and sig.id not in self.store.locked_signal_ids
            ):
                self.store.locked_signal_ids.add(sig.id)
                claimed.append(sig)
        return claimed


class _MemoryHazardRepo(HazardRepository):
    def __init__(self, store: MemoryStore) -> None:
        self.store = store

    def _assert_healthy(self) -> None:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")

    async def find_by_id(
        self, venue_id: str, hazard_id: str, ctx: Any = None
    ) -> Hazard | None:
        self._assert_healthy()
        h = self.store.hazards.get(hazard_id)
        return h if h and h.venue_id == venue_id else None

    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[Hazard]:
        self._assert_healthy()
        return [
            h
            for h in self.store.hazards.values()
            if h.venue_id == venue_id and h.incident_id == incident_id
        ]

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
        created = Hazard(
            id=hazard_id,
            venue_id=venue_id,
            incident_id=incident_id,
            target_type=target_type,
            target_id=target_id,
            hazard_type=hazard_type,
            description=description,
            starts_at=starts_at,
            ends_at=ends_at,
            created_by=created_by,
            created_at=datetime.now(timezone.utc),
        )
        self.store.hazards[created.id] = created
        return created

    async def clear(
        self, venue_id: str, hazard_id: str, cleared_at: datetime, ctx: Any = None
    ) -> Hazard:
        existing = self.store.hazards.get(hazard_id)
        if not existing or existing.venue_id != venue_id:
            raise KeyError("Hazard not found in venue")
        existing.cleared_at = cleared_at
        return existing


class _MemoryRoutePlanRepo(RoutePlanRepository):
    def __init__(self, store: MemoryStore) -> None:
        self.store = store

    async def get_latest_for_guest(
        self, venue_id: str, incident_id: str, guest_id: str, ctx: Any = None
    ) -> RoutePlan | None:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")
        latest: RoutePlan | None = None
        for plan in self.store.route_plans.values():
            if (
                plan.venue_id == venue_id
                and plan.incident_id == incident_id
                and plan.guest_id == guest_id
            ):
                if latest is None or plan.version > latest.version:
                    latest = plan
        return latest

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
        key = f"{incident_id}:{guest_id}:{version}"
        saved = RoutePlan(
            id=plan_id,
            venue_id=venue_id,
            incident_id=incident_id,
            guest_id=guest_id,
            version=version,
            path=path,
            total_cost=total_cost,
            status=status,
            computed_at=datetime.now(timezone.utc),
        )
        self.store.route_plans[key] = saved
        return saved


class _MemoryDispatchRepo(DispatchRepository):
    def __init__(self, store: MemoryStore) -> None:
        self.store = store

    async def find_by_id(
        self, venue_id: str, order_id: str, ctx: Any = None
    ) -> DispatchOrder | None:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")
        order = self.store.dispatches.get(order_id)
        return order if order and order.venue_id == venue_id else None

    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[DispatchOrder]:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")
        return [
            o
            for o in self.store.dispatches.values()
            if o.venue_id == venue_id and o.incident_id == incident_id
        ]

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
        for existing in self.store.dispatches.values():
            if existing.dispatch_key == dispatch_key:
                return existing, False
        now = datetime.now(timezone.utc)
        created = DispatchOrder(
            id=order_id,
            venue_id=venue_id,
            incident_id=incident_id,
            responder_type=responder_type,
            channel=channel,
            contact=contact,
            dispatch_key=dispatch_key,
            status=DispatchStatus.QUEUED,
            attempts=0,
            created_at=now,
            updated_at=now,
        )
        self.store.dispatches[created.id] = created
        return created, True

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
        existing = self.store.dispatches.get(order_id)
        if not existing or existing.venue_id != venue_id:
            raise KeyError("Dispatch order not found in venue")
        existing.status = status
        existing.attempts = attempts
        existing.last_error = last_error
        if acked_by is not None:
            existing.acked_by = acked_by
        if acked_at is not None:
            existing.acked_at = acked_at
        existing.updated_at = datetime.now(timezone.utc)
        return existing


class _MemoryProposalRepo(ProposalRepository):
    def __init__(self, store: MemoryStore) -> None:
        self.store = store

    async def find_by_id(
        self, venue_id: str, proposal_id: str, ctx: Any = None
    ) -> Proposal | None:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")
        prop = self.store.proposals.get(proposal_id)
        return prop if prop and prop.venue_id == venue_id else None

    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[Proposal]:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")
        return [
            p
            for p in self.store.proposals.values()
            if p.venue_id == venue_id and p.incident_id == incident_id
        ]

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
        created = Proposal(
            id=proposal_id,
            venue_id=venue_id,
            incident_id=incident_id,
            agent_run_id=agent_run_id,
            proposal_type=proposal_type,
            payload=payload,
            status=ProposalStatus.PENDING,
            expires_at=expires_at,
            created_at=datetime.now(timezone.utc),
        )
        self.store.proposals[created.id] = created
        return created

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
        existing = self.store.proposals.get(proposal_id)
        if not existing or existing.venue_id != venue_id:
            raise KeyError("Proposal not found in venue")
        existing.status = status
        existing.decided_by = decided_by
        existing.decision_reason = decision_reason
        existing.decided_at = decided_at
        return existing


class _MemoryAgentRunRepo(AgentRunRepository):
    def __init__(self, store: MemoryStore) -> None:
        self.store = store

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
        created = AgentRun(
            id=run_id,
            venue_id=venue_id,
            incident_id=incident_id,
            graph_name=graph_name,
            model=model,
            prompt_version=prompt_version,
            inputs=inputs,
            created_at=datetime.now(timezone.utc),
        )
        self.store.agent_runs[created.id] = created
        return created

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
        existing = self.store.agent_runs.get(run_id)
        if not existing or existing.venue_id != venue_id:
            raise KeyError("AgentRun not found in venue")
        if outputs is not None:
            existing.outputs = outputs
        if approval_outcome is not None:
            existing.approval_outcome = approval_outcome
        if error is not None:
            existing.error = error
        existing.completed_at = completed_at
        return existing

    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[AgentRun]:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")
        return [
            r
            for r in self.store.agent_runs.values()
            if r.venue_id == venue_id and r.incident_id == incident_id
        ]


class _MemoryAuditRepo(AuditRepository):
    def __init__(self, store: MemoryStore) -> None:
        self.store = store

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
        if self.store.fail_next_event_insert:
            self.store.fail_next_event_insert = False
            raise RuntimeError("Simulated audit event insert failure")
        self.store.event_seq += 1
        created = IncidentEvent(
            id=event_id,
            venue_id=venue_id,
            incident_id=incident_id,
            seq=self.store.event_seq,
            event_type=event_type,
            actor_type=actor_type,
            actor_id=actor_id,
            payload=payload,
            created_at=datetime.now(timezone.utc),
        )
        self.store.events.append(created)
        return created

    async def list_by_incident(
        self, venue_id: str, incident_id: str, ctx: Any = None
    ) -> list[IncidentEvent]:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")
        return [
            e
            for e in self.store.events
            if e.venue_id == venue_id and e.incident_id == incident_id
        ]

    async def list_by_venue(
        self, venue_id: str, ctx: Any = None
    ) -> list[IncidentEvent]:
        if self.store.fail_reads:
            raise RuntimeError("Database read failure")
        return [e for e in self.store.events if e.venue_id == venue_id]


def create_memory_repositories(store: MemoryStore | None = None) -> tuple[Repositories, MemoryStore]:
    mem = store or MemoryStore()
    repos = Repositories(
        venues=_MemoryVenueRepo(mem),
        graph=_MemoryGraphRepo(mem),
        guests=_MemoryGuestRepo(mem),
        incidents=_MemoryIncidentRepo(mem),
        signals=_MemorySignalRepo(mem),
        hazards=_MemoryHazardRepo(mem),
        route_plans=_MemoryRoutePlanRepo(mem),
        dispatches=_MemoryDispatchRepo(mem),
        proposals=_MemoryProposalRepo(mem),
        agent_runs=_MemoryAgentRunRepo(mem),
        audit=_MemoryAuditRepo(mem),
        uow=_MemoryUnitOfWork(mem),
    )
    return repos, mem
