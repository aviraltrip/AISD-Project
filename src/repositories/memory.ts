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
  IncidentType,
  Proposal,
  ProposalStatus,
  RoutePlan,
  TriageStatus,
  Venue,
  VenuePolicy,
} from "@/domain/types";
import type { Repositories } from "@/ports/repositories";

interface MemoryStore {
  venues: Map<string, Venue>;
  nodes: Map<string, GraphNode>;
  edges: Map<string, GraphEdge>;
  policies: Map<string, VenuePolicy>;
  guests: Map<string, Guest>;
  incidents: Map<string, Incident>;
  signals: Map<string, DistressSignal>;
  hazards: Map<string, Hazard>;
  routePlans: Map<string, RoutePlan>;
  dispatchOrders: Map<string, DispatchOrder>;
  agentRuns: Map<string, AgentRun>;
  proposals: Map<string, Proposal>;
  events: IncidentEvent[];
  eventSeq: number;
  claimedSignals: Set<string>;
}

function cloneStore(s: MemoryStore): MemoryStore {
  return {
    venues: structuredClone(s.venues),
    nodes: structuredClone(s.nodes),
    edges: structuredClone(s.edges),
    policies: structuredClone(s.policies),
    guests: structuredClone(s.guests),
    incidents: structuredClone(s.incidents),
    signals: structuredClone(s.signals),
    hazards: structuredClone(s.hazards),
    routePlans: structuredClone(s.routePlans),
    dispatchOrders: structuredClone(s.dispatchOrders),
    agentRuns: structuredClone(s.agentRuns),
    proposals: structuredClone(s.proposals),
    events: structuredClone(s.events),
    eventSeq: s.eventSeq,
    claimedSignals: new Set(s.claimedSignals),
  };
}

export class InMemoryRepositories implements Repositories {
  readonly store: MemoryStore;

  constructor(initial?: MemoryStore) {
    this.store = initial ?? {
      venues: new Map(),
      nodes: new Map(),
      edges: new Map(),
      policies: new Map(),
      guests: new Map(),
      incidents: new Map(),
      signals: new Map(),
      hazards: new Map(),
      routePlans: new Map(),
      dispatchOrders: new Map(),
      agentRuns: new Map(),
      proposals: new Map(),
      events: [],
      eventSeq: 0,
      claimedSignals: new Set(),
    };
  }

  venues = {
    listAll: async () => Array.from(this.store.venues.values()),
    findById: async (venueId: string) => this.store.venues.get(venueId) ?? null,
    getPolicy: async (venueId: string, category: string) =>
      this.store.policies.get(`${venueId}:${category.toUpperCase()}`) ?? null,
  };

  graph = {
    getVenueGraph: async (venueId: string) => ({
      nodes: Array.from(this.store.nodes.values()).filter((n) => n.venueId === venueId),
      edges: Array.from(this.store.edges.values()).filter((e) => e.venueId === venueId),
    }),
  };

  guests = {
    findById: async (venueId: string, guestId: string) => {
      const g = this.store.guests.get(guestId);
      return g && g.venueId === venueId ? g : null;
    },
    findByQr: async (venueId: string, qrCode: string) => {
      for (const g of this.store.guests.values()) {
        if (g.venueId === venueId && g.qrCode === qrCode) return g;
      }
      return null;
    },
    listByVenue: async (venueId: string) =>
      Array.from(this.store.guests.values()).filter((g) => g.venueId === venueId),
    create: async (guest: Guest) => {
      this.store.guests.set(guest.id, guest);
      return guest;
    },
    updateStatus: async (venueId: string, guestId: string, status: GuestStatus) => {
      const g = this.store.guests.get(guestId);
      if (!g || g.venueId !== venueId) return null;
      const updated = { ...g, status, updatedAt: new Date() };
      this.store.guests.set(guestId, updated);
      return updated;
    },
  };

  incidents = {
    findById: async (venueId: string, incidentId: string) => {
      const inc = this.store.incidents.get(incidentId);
      return inc && inc.venueId === venueId ? inc : null;
    },
    findActiveByVenue: async (venueId: string) => {
      for (const inc of this.store.incidents.values()) {
        if (inc.venueId === venueId && inc.status === "ACTIVE") return inc;
      }
      return null;
    },
    createActive: async (incident: Incident) => {
      const existing = await this.incidents.findActiveByVenue(incident.venueId);
      if (existing) return { incident: existing, created: false };
      this.store.incidents.set(incident.id, incident);
      return { incident, created: true };
    },
    updateSeverity: async (venueId: string, incidentId: string, severity: number) => {
      const inc = this.store.incidents.get(incidentId);
      if (!inc || inc.venueId !== venueId) return null;
      const updated = { ...inc, severity };
      this.store.incidents.set(incidentId, updated);
      return updated;
    },
    close: async (venueId: string, incidentId: string, closedAt: Date) => {
      const inc = this.store.incidents.get(incidentId);
      if (!inc || inc.venueId !== venueId) return null;
      const updated: Incident = { ...inc, status: "CLOSED", closedAt };
      this.store.incidents.set(incidentId, updated);
      return updated;
    },
    incrementRouteVersion: async (venueId: string, incidentId: string) => {
      const inc = this.store.incidents.get(incidentId);
      if (!inc || inc.venueId !== venueId) return 1;
      const nextVer = inc.routeVersion + 1;
      this.store.incidents.set(incidentId, { ...inc, routeVersion: nextVer });
      return nextVer;
    },
  };

  signals = {
    findById: async (venueId: string, signalId: string) => {
      const sig = this.store.signals.get(signalId);
      return sig && sig.venueId === venueId ? sig : null;
    },
    findByIdempotencyKey: async (venueId: string, idempotencyKey: string) => {
      for (const sig of this.store.signals.values()) {
        if (sig.venueId === venueId && sig.idempotencyKey === idempotencyKey) return sig;
      }
      return null;
    },
    listByVenue: async (venueId: string) =>
      Array.from(this.store.signals.values())
        .filter((s) => s.venueId === venueId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
    createPersistFirst: async (signal: DistressSignal) => {
      const existing = await this.signals.findByIdempotencyKey(
        signal.venueId,
        signal.idempotencyKey,
      );
      if (existing) return { signal: existing, created: false };
      this.store.signals.set(signal.id, signal);
      return { signal, created: true };
    },
    updateTriage: async (params: {
      venueId: string;
      signalId: string;
      triageStatus: TriageStatus;
      severity: number;
      category: IncidentType;
      language: string;
      transcript: string | null;
      triagedAt: Date;
    }) => {
      const sig = this.store.signals.get(params.signalId);
      if (!sig || sig.venueId !== params.venueId) return null;
      const updated: DistressSignal = {
        ...sig,
        triageStatus: params.triageStatus,
        severity: params.severity,
        category: params.category,
        language: params.language,
        transcript: params.transcript ?? sig.transcript,
        triagedAt: params.triagedAt,
      };
      this.store.signals.set(params.signalId, updated);
      this.store.claimedSignals.delete(params.signalId);
      return updated;
    },
    claimStalePending: async (olderThan: Date, limit = 25) => {
      const claimed: DistressSignal[] = [];
      for (const sig of this.store.signals.values()) {
        if (claimed.length >= limit) break;
        if (
          sig.triageStatus === "PENDING" &&
          sig.createdAt.getTime() <= olderThan.getTime() &&
          !this.store.claimedSignals.has(sig.id)
        ) {
          this.store.claimedSignals.add(sig.id);
          claimed.push(sig);
        }
      }
      return claimed;
    },
  };

  hazards = {
    listByIncident: async (venueId: string, incidentId: string) =>
      Array.from(this.store.hazards.values()).filter(
        (h) => h.venueId === venueId && h.incidentId === incidentId,
      ),
    create: async (hazard: Hazard) => {
      this.store.hazards.set(hazard.id, hazard);
      return hazard;
    },
    clear: async (venueId: string, hazardId: string, clearedAt: Date) => {
      const h = this.store.hazards.get(hazardId);
      if (!h || h.venueId !== venueId) return null;
      const updated = { ...h, clearedAt };
      this.store.hazards.set(hazardId, updated);
      return updated;
    },
  };

  routePlans = {
    getLatestForGuest: async (venueId: string, incidentId: string, guestId: string) => {
      const matches = Array.from(this.store.routePlans.values())
        .filter((r) => r.venueId === venueId && r.incidentId === incidentId && r.guestId === guestId)
        .sort((a, b) => b.version - a.version);
      return matches[0] ?? null;
    },
    upsert: async (plan: RoutePlan) => {
      const key = `${plan.incidentId}:${plan.guestId}:${plan.version}`;
      this.store.routePlans.set(key, plan);
      return plan;
    },
  };

  dispatch = {
    listByIncident: async (venueId: string, incidentId: string) =>
      Array.from(this.store.dispatchOrders.values()).filter(
        (d) => d.venueId === venueId && d.incidentId === incidentId,
      ),
    findById: async (venueId: string, orderId: string) => {
      const d = this.store.dispatchOrders.get(orderId);
      return d && d.venueId === venueId ? d : null;
    },
    findByKey: async (dispatchKey: string) => {
      for (const d of this.store.dispatchOrders.values()) {
        if (d.dispatchKey === dispatchKey) return d;
      }
      return null;
    },
    createOrGet: async (order: DispatchOrder) => {
      const existing = await this.dispatch.findByKey(order.dispatchKey);
      if (existing) return { order: existing, created: false };
      this.store.dispatchOrders.set(order.id, order);
      return { order, created: true };
    },
    updateDelivery: async (params: {
      venueId: string;
      orderId: string;
      status: DispatchStatus;
      attempts: number;
      lastError: string | null;
      ackedBy?: string | null;
      ackedAt?: Date | null;
    }) => {
      const d = this.store.dispatchOrders.get(params.orderId);
      if (!d || d.venueId !== params.venueId) return null;
      const updated: DispatchOrder = {
        ...d,
        status: params.status,
        attempts: params.attempts,
        lastError: params.lastError,
        ackedBy: params.ackedBy !== undefined ? params.ackedBy : d.ackedBy,
        ackedAt: params.ackedAt !== undefined ? params.ackedAt : d.ackedAt,
        updatedAt: new Date(),
      };
      this.store.dispatchOrders.set(params.orderId, updated);
      return updated;
    },
  };

  agentRuns = {
    create: async (run: AgentRun) => {
      this.store.agentRuns.set(run.id, run);
      return run;
    },
    complete: async (params: {
      id: string;
      outputsJson: Record<string, unknown> | null;
      approvalOutcome: string | null;
      error: string | null;
      completedAt: Date;
    }) => {
      const r = this.store.agentRuns.get(params.id);
      if (!r) return null;
      const updated = {
        ...r,
        outputsJson: params.outputsJson,
        approvalOutcome: params.approvalOutcome,
        error: params.error,
        completedAt: params.completedAt,
      };
      this.store.agentRuns.set(params.id, updated);
      return updated;
    },
    listByIncident: async (venueId: string, incidentId: string) =>
      Array.from(this.store.agentRuns.values()).filter(
        (r) => r.venueId === venueId && r.incidentId === incidentId,
      ),
  };

  proposals = {
    findById: async (venueId: string, proposalId: string) => {
      const p = this.store.proposals.get(proposalId);
      return p && p.venueId === venueId ? p : null;
    },
    listByIncident: async (venueId: string, incidentId: string) =>
      Array.from(this.store.proposals.values()).filter(
        (p) => p.venueId === venueId && p.incidentId === incidentId,
      ),
    create: async (proposal: Proposal) => {
      this.store.proposals.set(proposal.id, proposal);
      return proposal;
    },
    decide: async (params: {
      venueId: string;
      proposalId: string;
      status: ProposalStatus;
      decidedBy: string;
      decisionReason: string | null;
      decidedAt: Date;
    }) => {
      const p = this.store.proposals.get(params.proposalId);
      if (!p || p.venueId !== params.venueId) return null;
      const updated: Proposal = {
        ...p,
        status: params.status,
        decidedBy: params.decidedBy,
        decisionReason: params.decisionReason,
        decidedAt: params.decidedAt,
      };
      this.store.proposals.set(params.proposalId, updated);
      return updated;
    },
  };

  audit = {
    append: async (event: Omit<IncidentEvent, "seq">) => {
      this.store.eventSeq += 1;
      const full: IncidentEvent = { ...event, seq: this.store.eventSeq };
      this.store.events.push(full);
      return full;
    },
    listByIncident: async (venueId: string, incidentId: string | null) =>
      this.store.events
        .filter((e) => e.venueId === venueId && (incidentId === null || e.incidentId === incidentId))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.seq - b.seq),
    updateEventForbidden: async (_eventId: string): Promise<never> => {
      throw new Error("incident_events is append-only; UPDATE and DELETE are forbidden");
    },
    deleteEventForbidden: async (_eventId: string): Promise<never> => {
      throw new Error("incident_events is append-only; UPDATE and DELETE are forbidden");
    },
  };

  async withTransaction<T>(fn: (txRepos: Repositories) => Promise<T>): Promise<T> {
    const snapshot = cloneStore(this.store);
    const txRepos = new InMemoryRepositories(snapshot);
    const result = await fn(txRepos);
    // Commit snapshot back to primary store
    Object.assign(this.store, txRepos.store);
    return result;
  }
}
