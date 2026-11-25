from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Any


class IncidentType(str, Enum):
    FIRE = "FIRE"
    MEDICAL = "MEDICAL"
    SECURITY = "SECURITY"
    GENERAL = "GENERAL"


class IncidentStatus(str, Enum):
    ACTIVE = "ACTIVE"
    CLOSED = "CLOSED"


class GuestStatus(str, Enum):
    CHECKED_IN = "CHECKED_IN"
    NEEDS_HELP = "NEEDS_HELP"
    EVACUATING = "EVACUATING"
    SAFE = "SAFE"
    REMOVED = "REMOVED"


class SignalType(str, Enum):
    SOS = "SOS"
    TEXT = "TEXT"
    VOICE = "VOICE"


class TriageStatus(str, Enum):
    PENDING = "PENDING"
    ENRICHED = "ENRICHED"
    FALLBACK = "FALLBACK"


class NodeType(str, Enum):
    ROOM = "ROOM"
    CORRIDOR = "CORRIDOR"
    STAIRS = "STAIRS"
    ELEVATOR = "ELEVATOR"
    EXIT = "EXIT"


class EdgeType(str, Enum):
    DOOR = "DOOR"
    CORRIDOR = "CORRIDOR"
    STAIRS = "STAIRS"
    ELEVATOR = "ELEVATOR"


class HazardTargetType(str, Enum):
    NODE = "NODE"
    EDGE = "EDGE"


class RoutePlanStatus(str, Enum):
    SAFE = "SAFE"
    NO_SAFE_ROUTE = "NO_SAFE_ROUTE"


class DispatchStatus(str, Enum):
    QUEUED = "QUEUED"
    SENT = "SENT"
    ACKED = "ACKED"
    FAILED = "FAILED"


class ProposalType(str, Enum):
    HAZARD = "HAZARD"
    DISPATCH = "DISPATCH"


class ProposalStatus(str, Enum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    EXPIRED = "EXPIRED"


class ActorRole(str, Enum):
    GUEST = "GUEST"
    STAFF = "STAFF"
    RESPONDER = "RESPONDER"
    POLICY = "POLICY"
    SYSTEM = "SYSTEM"


class Limits:
    MAX_TEXT_LENGTH = 1000
    MAX_VOICE_DURATION_SEC = 60.0
    STALE_PENDING_THRESHOLD_MS = 60_000
    TRIAGE_PROVIDER_TIMEOUT_MS = 20_000
    MAX_DISPATCH_ATTEMPTS = 3
    APPROVAL_TIMEOUT_MS = 120_000
    DEFAULT_DISPATCH_SEVERITY_THRESHOLD = 4
    MIN_SEVERITY = 1
    MAX_SEVERITY = 5
    GRAPH_MAX_NODES_TRIGGER = 5000


@dataclass
class Actor:
    role: ActorRole
    id: str
    venue_id: str
    guest_id: str | None = None
    incident_id: str | None = None
    expires_at: datetime | None = None


@dataclass
class Venue:
    id: str
    name: str
    venue_type: str = "HOTEL"
    auto_approve_proposals: bool = False
    latitude: float | None = None
    longitude: float | None = None


@dataclass
class GraphNode:
    id: str
    venue_id: str
    code: str
    name: str
    floor: int
    node_type: NodeType
    is_exit: bool = False
    blocked: bool = False
    x: float = 0.0
    y: float = 0.0


@dataclass
class GraphEdge:
    id: str
    venue_id: str
    from_node_id: str
    to_node_id: str
    edge_type: EdgeType
    cost_meters: float
    bidirectional: bool = True
    blocked: bool = False


@dataclass
class VenuePolicy:
    id: str
    venue_id: str
    category: IncidentType
    dispatch_threshold: int
    responder_types: list[str]
    responder_contacts: dict[str, str]
    channels: list[str] = field(default_factory=lambda: ["SMS"])


@dataclass
class Guest:
    id: str
    venue_id: str
    name: str
    room_code: str
    floor: int
    mobility_flag: bool
    status: GuestStatus
    checked_in_at: datetime
    updated_at: datetime
    qr_code: str | None = None


@dataclass
class Incident:
    id: str
    venue_id: str
    type: IncidentType
    status: IncidentStatus
    severity: int
    raised_by: str
    route_version: int
    created_at: datetime
    closed_at: datetime | None = None


@dataclass
class DistressSignal:
    id: str
    venue_id: str
    guest_id: str
    type: SignalType
    language: str
    triage_status: TriageStatus
    severity: int
    provisional_severity: int
    category: IncidentType
    provisional_category: IncidentType
    idempotency_key: str
    created_at: datetime
    incident_id: str | None = None
    raw_text: str | None = None
    audio_ref: str | None = None
    audio_duration_sec: float | None = None
    transcript: str | None = None
    triaged_at: datetime | None = None


@dataclass
class Hazard:
    id: str
    venue_id: str
    incident_id: str
    target_type: HazardTargetType
    target_id: str
    hazard_type: IncidentType
    starts_at: datetime
    created_by: str
    created_at: datetime
    description: str | None = None
    ends_at: datetime | None = None
    cleared_at: datetime | None = None


@dataclass
class RoutePlan:
    id: str
    venue_id: str
    incident_id: str
    guest_id: str
    version: int
    path: list[str]
    total_cost: float | None
    status: RoutePlanStatus
    computed_at: datetime


@dataclass
class DispatchOrder:
    id: str
    venue_id: str
    incident_id: str
    responder_type: str
    channel: str
    contact: str
    dispatch_key: str
    status: DispatchStatus
    attempts: int
    created_at: datetime
    updated_at: datetime
    last_error: str | None = None
    acked_by: str | None = None
    acked_at: datetime | None = None


@dataclass
class Proposal:
    id: str
    venue_id: str
    incident_id: str
    agent_run_id: str
    proposal_type: ProposalType
    payload: dict[str, Any]
    status: ProposalStatus
    expires_at: datetime
    created_at: datetime
    decided_by: str | None = None
    decision_reason: str | None = None
    decided_at: datetime | None = None


@dataclass
class AgentRun:
    id: str
    venue_id: str
    graph_name: str
    model: str
    prompt_version: str
    inputs: dict[str, Any]
    created_at: datetime
    incident_id: str | None = None
    outputs: dict[str, Any] | None = None
    approval_outcome: str | None = None
    error: str | None = None
    completed_at: datetime | None = None


@dataclass
class IncidentEvent:
    id: str
    venue_id: str
    seq: int
    event_type: str
    actor_type: ActorRole
    actor_id: str
    payload: dict[str, Any]
    created_at: datetime
    incident_id: str | None = None
