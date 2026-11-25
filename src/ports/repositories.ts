import {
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
} from "@/domain/types";

export interface RepositoryContext {
  tx?: unknown;
}

export interface VenueRepository {
  findById(venueId: string, ctx?: RepositoryContext): Promise<Venue | null>;
  listAll(ctx?: RepositoryContext): Promise<Venue[]>;
  getPolicy(
    venueId: string,
    category: IncidentType,
    ctx?: RepositoryContext
  ): Promise<VenuePolicy | null>;
}

export interface GraphRepository {
  getVenueGraph(
    venueId: string,
    ctx?: RepositoryContext
  ): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }>;
  findNodeByCode(
    venueId: string,
    code: string,
    ctx?: RepositoryContext
  ): Promise<GraphNode | null>;
  findNodeById(
    venueId: string,
    nodeId: string,
    ctx?: RepositoryContext
  ): Promise<GraphNode | null>;
  findEdgeById(
    venueId: string,
    edgeId: string,
    ctx?: RepositoryContext
  ): Promise<GraphEdge | null>;
}

export interface GuestRepository {
  findById(
    venueId: string,
    guestId: string,
    ctx?: RepositoryContext
  ): Promise<Guest | null>;
  findByQrCode(
    venueId: string,
    qrCode: string,
    ctx?: RepositoryContext
  ): Promise<Guest | null>;
  listByVenue(venueId: string, ctx?: RepositoryContext): Promise<Guest[]>;
  create(
    guest: Omit<Guest, "checkedInAt" | "updatedAt">,
    ctx?: RepositoryContext
  ): Promise<Guest>;
  updateStatus(
    venueId: string,
    guestId: string,
    status: GuestStatus,
    ctx?: RepositoryContext
  ): Promise<Guest>;
}

export interface IncidentRepository {
  findById(
    venueId: string,
    incidentId: string,
    ctx?: RepositoryContext
  ): Promise<Incident | null>;
  findActiveByVenue(
    venueId: string,
    ctx?: RepositoryContext
  ): Promise<Incident | null>;
  createActive(
    incident: {
      id: string;
      venueId: string;
      type: IncidentType;
      severity: number;
      raisedBy: string;
    },
    ctx?: RepositoryContext
  ): Promise<{ incident: Incident; created: boolean }>;
  updateSeverity(
    venueId: string,
    incidentId: string,
    severity: number,
    ctx?: RepositoryContext
  ): Promise<Incident>;
  close(
    venueId: string,
    incidentId: string,
    closedAt: Date,
    ctx?: RepositoryContext
  ): Promise<Incident>;
  incrementRouteVersion(
    venueId: string,
    incidentId: string,
    ctx?: RepositoryContext
  ): Promise<Incident>;
}

export interface SignalRepository {
  findById(
    venueId: string,
    signalId: string,
    ctx?: RepositoryContext
  ): Promise<DistressSignal | null>;
  findByIdempotencyKey(
    venueId: string,
    idempotencyKey: string,
    ctx?: RepositoryContext
  ): Promise<DistressSignal | null>;
  listByVenue(
    venueId: string,
    incidentId?: string | null,
    ctx?: RepositoryContext
  ): Promise<DistressSignal[]>;
  listByGuest(
    venueId: string,
    guestId: string,
    ctx?: RepositoryContext
  ): Promise<DistressSignal[]>;
  create(
    signal: {
      id: string;
      venueId: string;
      incidentId?: string | null;
      guestId: string;
      type: SignalType;
      rawText: string | null;
      audioRef: string | null;
      audioDurationSec: number | null;
      language: string;
      triageStatus: TriageStatus;
      severity: number;
      provisionalSeverity: number;
      category: IncidentType;
      provisionalCategory: IncidentType;
      idempotencyKey: string;
    },
    ctx?: RepositoryContext
  ): Promise<{ signal: DistressSignal; created: boolean }>;
  updateTriage(
    venueId: string,
    signalId: string,
    update: {
      triageStatus: TriageStatus;
      severity: number;
      category: IncidentType;
      language: string;
      transcript?: string | null;
      triagedAt: Date;
    },
    ctx?: RepositoryContext
  ): Promise<DistressSignal | null>;
  claimStalePending(
    staleBefore: Date,
    limit: number,
    ctx?: RepositoryContext
  ): Promise<DistressSignal[]>;
}

export interface HazardRepository {
  findById(
    venueId: string,
    hazardId: string,
    ctx?: RepositoryContext
  ): Promise<Hazard | null>;
  listByIncident(
    venueId: string,
    incidentId: string,
    ctx?: RepositoryContext
  ): Promise<Hazard[]>;
  create(
    hazard: {
      id: string;
      venueId: string;
      incidentId: string;
      targetType: HazardTargetType;
      targetId: string;
      hazardType: IncidentType;
      description?: string | null;
      startsAt: Date;
      endsAt?: Date | null;
      createdBy: string;
    },
    ctx?: RepositoryContext
  ): Promise<Hazard>;
  clear(
    venueId: string,
    hazardId: string,
    clearedAt: Date,
    ctx?: RepositoryContext
  ): Promise<Hazard>;
}

export interface RoutePlanRepository {
  getLatestForGuest(
    venueId: string,
    incidentId: string,
    guestId: string,
    ctx?: RepositoryContext
  ): Promise<RoutePlan | null>;
  save(
    plan: {
      id: string;
      venueId: string;
      incidentId: string;
      guestId: string;
      version: number;
      path: string[];
      totalCost: number | null;
      status: RoutePlanStatus;
    },
    ctx?: RepositoryContext
  ): Promise<RoutePlan>;
}

export interface DispatchRepository {
  findById(
    venueId: string,
    orderId: string,
    ctx?: RepositoryContext
  ): Promise<DispatchOrder | null>;
  findByDispatchKey(
    dispatchKey: string,
    ctx?: RepositoryContext
  ): Promise<DispatchOrder | null>;
  listByIncident(
    venueId: string,
    incidentId: string,
    ctx?: RepositoryContext
  ): Promise<DispatchOrder[]>;
  createOrGet(
    order: {
      id: string;
      venueId: string;
      incidentId: string;
      responderType: string;
      channel: string;
      contact: string;
      dispatchKey: string;
    },
    ctx?: RepositoryContext
  ): Promise<{ order: DispatchOrder; created: boolean }>;
  updateDelivery(
    venueId: string,
    orderId: string,
    update: {
      status: DispatchStatus;
      attempts: number;
      lastError?: string | null;
      ackedBy?: string | null;
      ackedAt?: Date | null;
    },
    ctx?: RepositoryContext
  ): Promise<DispatchOrder>;
}

export interface ProposalRepository {
  findById(
    venueId: string,
    proposalId: string,
    ctx?: RepositoryContext
  ): Promise<Proposal | null>;
  listByIncident(
    venueId: string,
    incidentId: string,
    ctx?: RepositoryContext
  ): Promise<Proposal[]>;
  create(
    proposal: {
      id: string;
      venueId: string;
      incidentId: string;
      agentRunId: string;
      proposalType: ProposalType;
      payload: Record<string, unknown>;
      expiresAt: Date;
    },
    ctx?: RepositoryContext
  ): Promise<Proposal>;
  decide(
    venueId: string,
    proposalId: string,
    decision: {
      status: ProposalStatus;
      decidedBy: string;
      decisionReason?: string | null;
      decidedAt: Date;
    },
    ctx?: RepositoryContext
  ): Promise<Proposal>;
}

export interface AgentRunRepository {
  create(
    run: {
      id: string;
      venueId: string;
      incidentId?: string | null;
      graphName: string;
      model: string;
      promptVersion: string;
      inputs: Record<string, unknown>;
    },
    ctx?: RepositoryContext
  ): Promise<AgentRun>;
  complete(
    venueId: string,
    runId: string,
    update: {
      outputs?: Record<string, unknown> | null;
      approvalOutcome?: string | null;
      error?: string | null;
      completedAt: Date;
    },
    ctx?: RepositoryContext
  ): Promise<AgentRun>;
  listByIncident(
    venueId: string,
    incidentId: string,
    ctx?: RepositoryContext
  ): Promise<AgentRun[]>;
}

export interface AuditRepository {
  appendEvent(
    event: {
      id: string;
      venueId: string;
      incidentId?: string | null;
      eventType: string;
      actorType: ActorRole;
      actorId: string;
      payload: Record<string, unknown>;
    },
    ctx?: RepositoryContext
  ): Promise<IncidentEvent>;
  listByIncident(
    venueId: string,
    incidentId: string,
    ctx?: RepositoryContext
  ): Promise<IncidentEvent[]>;
  listByVenue(
    venueId: string,
    ctx?: RepositoryContext
  ): Promise<IncidentEvent[]>;
}

export interface UnitOfWork {
  runInTransaction<T>(fn: (ctx: RepositoryContext) => Promise<T>): Promise<T>;
}

export interface Repositories {
  venues: VenueRepository;
  graph: GraphRepository;
  guests: GuestRepository;
  incidents: IncidentRepository;
  signals: SignalRepository;
  hazards: HazardRepository;
  routePlans: RoutePlanRepository;
  dispatches: DispatchRepository;
  proposals: ProposalRepository;
  agentRuns: AgentRunRepository;
  audit: AuditRepository;
  uow: UnitOfWork;
}
