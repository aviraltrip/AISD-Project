export type IncidentType = "FIRE" | "MEDICAL" | "SECURITY" | "GENERAL";
export type IncidentStatus = "ACTIVE" | "CLOSED";
export type GuestStatus = "CHECKED_IN" | "NEEDS_HELP" | "EVACUATING" | "SAFE" | "REMOVED";
export type SignalType = "SOS" | "TEXT" | "VOICE";
export type TriageStatus = "PENDING" | "ENRICHED" | "FALLBACK";
export type NodeType = "ROOM" | "CORRIDOR" | "STAIRS" | "ELEVATOR" | "EXIT";
export type EdgeType = "DOOR" | "CORRIDOR" | "STAIRS" | "ELEVATOR";
export type HazardTargetType = "NODE" | "EDGE";
export type RoutePlanStatus = "SAFE" | "NO_SAFE_ROUTE";
export type DispatchStatus = "QUEUED" | "SENT" | "ACKED" | "FAILED";
export type ProposalType = "HAZARD" | "DISPATCH";
export type ProposalStatus = "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED";
export type ActorRole = "GUEST" | "STAFF" | "RESPONDER" | "POLICY" | "SYSTEM";

export const LIMITS = {
  MAX_TEXT_LENGTH: 1000,
  MAX_VOICE_DURATION_SEC: 60,
  STALE_PENDING_THRESHOLD_MS: 60_000,
  TRIAGE_PROVIDER_TIMEOUT_MS: 20_000,
  MAX_DISPATCH_ATTEMPTS: 3,
  APPROVAL_TIMEOUT_MS: 120_000,
  DEFAULT_DISPATCH_SEVERITY_THRESHOLD: 4,
  MIN_SEVERITY: 1,
  MAX_SEVERITY: 5,
  GRAPH_MAX_NODES_TRIGGER: 5000,
} as const;

export interface Actor {
  role: ActorRole;
  id: string;
  venueId: string;
  guestId?: string;
  incidentId?: string;
  expiresAt?: Date;
}

export interface Venue {
  id: string;
  name: string;
  venueType: string;
  autoApproveProposals: boolean;
  latitude?: number | null;
  longitude?: number | null;
}

export interface GraphNode {
  id: string;
  venueId: string;
  code: string;
  name: string;
  floor: number;
  nodeType: NodeType;
  isExit: boolean;
  blocked: boolean;
  x?: number;
  y?: number;
}

export interface GraphEdge {
  id: string;
  venueId: string;
  fromNodeId: string;
  toNodeId: string;
  edgeType: EdgeType;
  costMeters: number;
  bidirectional: boolean;
  blocked: boolean;
}

export interface VenuePolicy {
  id: string;
  venueId: string;
  category: IncidentType;
  dispatchThreshold: number;
  responderTypes: string[];
  responderContacts: Record<string, string>;
  channels: string[];
}

export interface Guest {
  id: string;
  venueId: string;
  qrCode?: string | null;
  name: string;
  roomCode: string;
  floor: number;
  mobilityFlag: boolean;
  status: GuestStatus;
  checkedInAt: Date;
  updatedAt: Date;
}

export interface Incident {
  id: string;
  venueId: string;
  type: IncidentType;
  status: IncidentStatus;
  severity: number;
  raisedBy: string;
  routeVersion: number;
  createdAt: Date;
  closedAt?: Date | null;
}

export interface DistressSignal {
  id: string;
  venueId: string;
  incidentId?: string | null;
  guestId: string;
  type: SignalType;
  rawText?: string | null;
  audioRef?: string | null;
  audioDurationSec?: number | null;
  transcript?: string | null;
  language: string;
  triageStatus: TriageStatus;
  severity: number;
  provisionalSeverity: number;
  category: IncidentType;
  provisionalCategory: IncidentType;
  idempotencyKey: string;
  createdAt: Date;
  triagedAt?: Date | null;
}

export interface Hazard {
  id: string;
  venueId: string;
  incidentId: string;
  targetType: HazardTargetType;
  targetId: string;
  hazardType: IncidentType;
  description?: string | null;
  startsAt: Date;
  endsAt?: Date | null;
  clearedAt?: Date | null;
  createdBy: string;
  createdAt: Date;
}

export interface RoutePlan {
  id: string;
  venueId: string;
  incidentId: string;
  guestId: string;
  version: number;
  path: string[];
  totalCost: number | null;
  status: RoutePlanStatus;
  computedAt: Date;
}

export interface DispatchOrder {
  id: string;
  venueId: string;
  incidentId: string;
  responderType: string;
  channel: string;
  contact: string;
  dispatchKey: string;
  status: DispatchStatus;
  attempts: number;
  lastError?: string | null;
  ackedBy?: string | null;
  ackedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Proposal {
  id: string;
  venueId: string;
  incidentId: string;
  agentRunId: string;
  proposalType: ProposalType;
  payload: Record<string, unknown>;
  status: ProposalStatus;
  expiresAt: Date;
  decidedBy?: string | null;
  decisionReason?: string | null;
  decidedAt?: Date | null;
  createdAt: Date;
}

export interface AgentRun {
  id: string;
  venueId: string;
  incidentId?: string | null;
  graphName: string;
  model: string;
  promptVersion: string;
  inputs: Record<string, unknown>;
  outputs?: Record<string, unknown> | null;
  approvalOutcome?: string | null;
  error?: string | null;
  createdAt: Date;
  completedAt?: Date | null;
}

export interface IncidentEvent {
  id: string;
  venueId: string;
  incidentId?: string | null;
  seq: number;
  eventType: string;
  actorType: ActorRole;
  actorId: string;
  payload: Record<string, unknown>;
  createdAt: Date;
}
