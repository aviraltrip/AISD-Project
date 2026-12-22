import type {
  AgentRun,
  DispatchOrder,
  DispatchStatus,
  DistressSignal,
  GraphEdge,
  GraphNode,
  Guest,
  GuestStatus,
  Hazard,
  Incident,
  IncidentEvent,
  IncidentStatus,
  IncidentType,
  Proposal,
  ProposalStatus,
  RoutePlan,
  TriageStatus,
  Venue,
  VenuePolicy,
} from "@/domain/types";

export interface VenueRepository {
  listAll(): Promise<Venue[]>;
  findById(venueId: string): Promise<Venue | null>;
  getPolicy(venueId: string, category: string): Promise<VenuePolicy | null>;
}

export interface GraphRepository {
  getVenueGraph(venueId: string): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }>;
}

export interface GuestRepository {
  findById(venueId: string, guestId: string): Promise<Guest | null>;
  findByQr(venueId: string, qrCode: string): Promise<Guest | null>;
  listByVenue(venueId: string): Promise<Guest[]>;
  create(guest: Guest): Promise<Guest>;
  updateStatus(venueId: string, guestId: string, status: GuestStatus): Promise<Guest | null>;
}

export interface IncidentRepository {
  findById(venueId: string, incidentId: string): Promise<Incident | null>;
  findActiveByVenue(venueId: string): Promise<Incident | null>;
  createActive(incident: Incident): Promise<{ incident: Incident; created: boolean }>;
  updateSeverity(venueId: string, incidentId: string, severity: number): Promise<Incident | null>;
  close(venueId: string, incidentId: string, closedAt: Date): Promise<Incident | null>;
  incrementRouteVersion(venueId: string, incidentId: string): Promise<number>;
}

export interface SignalRepository {
  findById(venueId: string, signalId: string): Promise<DistressSignal | null>;
  findByIdempotencyKey(venueId: string, idempotencyKey: string): Promise<DistressSignal | null>;
  listByVenue(venueId: string): Promise<DistressSignal[]>;
  createPersistFirst(signal: DistressSignal): Promise<{ signal: DistressSignal; created: boolean }>;
  updateTriage(params: {
    venueId: string;
    signalId: string;
    triageStatus: TriageStatus;
    severity: number;
    category: IncidentType;
    language: string;
    transcript: string | null;
    triagedAt: Date;
  }): Promise<DistressSignal | null>;
  claimStalePending(olderThan: Date, limit?: number): Promise<DistressSignal[]>;
}

export interface HazardRepository {
  listByIncident(venueId: string, incidentId: string): Promise<Hazard[]>;
  create(hazard: Hazard): Promise<Hazard>;
  clear(venueId: string, hazardId: string, clearedAt: Date): Promise<Hazard | null>;
}

export interface RoutePlanRepository {
  getLatestForGuest(venueId: string, incidentId: string, guestId: string): Promise<RoutePlan | null>;
  upsert(plan: RoutePlan): Promise<RoutePlan>;
}

export interface DispatchRepository {
  listByIncident(venueId: string, incidentId: string): Promise<DispatchOrder[]>;
  findById(venueId: string, orderId: string): Promise<DispatchOrder | null>;
  findByKey(dispatchKey: string): Promise<DispatchOrder | null>;
  createOrGet(order: DispatchOrder): Promise<{ order: DispatchOrder; created: boolean }>;
  updateDelivery(params: {
    venueId: string;
    orderId: string;
    status: DispatchStatus;
    attempts: number;
    lastError: string | null;
    ackedBy?: string | null;
    ackedAt?: Date | null;
  }): Promise<DispatchOrder | null>;
}

export interface AgentRunRepository {
  create(run: AgentRun): Promise<AgentRun>;
  complete(params: {
    id: string;
    outputsJson: Record<string, unknown> | null;
    approvalOutcome: string | null;
    error: string | null;
    completedAt: Date;
  }): Promise<AgentRun | null>;
  listByIncident(venueId: string, incidentId: string): Promise<AgentRun[]>;
}

export interface ProposalRepository {
  findById(venueId: string, proposalId: string): Promise<Proposal | null>;
  listByIncident(venueId: string, incidentId: string): Promise<Proposal[]>;
  create(proposal: Proposal): Promise<Proposal>;
  decide(params: {
    venueId: string;
    proposalId: string;
    status: ProposalStatus;
    decidedBy: string;
    decisionReason: string | null;
    decidedAt: Date;
  }): Promise<Proposal | null>;
}

export interface AuditRepository {
  append(event: Omit<IncidentEvent, "seq">): Promise<IncidentEvent>;
  listByIncident(venueId: string, incidentId: string | null): Promise<IncidentEvent[]>;
  updateEventForbidden(eventId: string): Promise<never>;
  deleteEventForbidden(eventId: string): Promise<never>;
}

export interface Repositories {
  venues: VenueRepository;
  graph: GraphRepository;
  guests: GuestRepository;
  incidents: IncidentRepository;
  signals: SignalRepository;
  hazards: HazardRepository;
  routePlans: RoutePlanRepository;
  dispatch: DispatchRepository;
  agentRuns: AgentRunRepository;
  proposals: ProposalRepository;
  audit: AuditRepository;
  withTransaction<T>(fn: (txRepos: Repositories) => Promise<T>): Promise<T>;
}

export type { IncidentStatus };
