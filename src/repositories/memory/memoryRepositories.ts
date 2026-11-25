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
  Incident,
  IncidentEvent,
  IncidentType,
  Proposal,
  ProposalStatus,
  RoutePlan,
  Venue,
  VenuePolicy,
} from "@/domain/types";
import { Repositories, RepositoryContext } from "@/ports/repositories";

export interface MemoryStore {
  venues: Map<string, Venue>;
  policies: Map<string, VenuePolicy>;
  nodes: Map<string, GraphNode>;
  edges: Map<string, GraphEdge>;
  guests: Map<string, Guest>;
  incidents: Map<string, Incident>;
  signals: Map<string, DistressSignal>;
  hazards: Map<string, Hazard>;
  routePlans: Map<string, RoutePlan>;
  dispatches: Map<string, DispatchOrder>;
  proposals: Map<string, Proposal>;
  agentRuns: Map<string, AgentRun>;
  events: IncidentEvent[];
  eventSeq: number;
  lockedSignalIds: Set<string>;
  failNextEventInsert: boolean;
  failReads: boolean;
}

function cloneMap<K, V>(source: Map<K, V>): Map<K, V> {
  const copy = new Map<K, V>();
  for (const [k, v] of source.entries()) {
    copy.set(k, structuredClone(v));
  }
  return copy;
}

function snapshotStore(store: MemoryStore): MemoryStore {
  return {
    venues: cloneMap(store.venues),
    policies: cloneMap(store.policies),
    nodes: cloneMap(store.nodes),
    edges: cloneMap(store.edges),
    guests: cloneMap(store.guests),
    incidents: cloneMap(store.incidents),
    signals: cloneMap(store.signals),
    hazards: cloneMap(store.hazards),
    routePlans: cloneMap(store.routePlans),
    dispatches: cloneMap(store.dispatches),
    proposals: cloneMap(store.proposals),
    agentRuns: cloneMap(store.agentRuns),
    events: structuredClone(store.events),
    eventSeq: store.eventSeq,
    lockedSignalIds: new Set(store.lockedSignalIds),
    failNextEventInsert: store.failNextEventInsert,
    failReads: store.failReads,
  };
}

function restoreStore(target: MemoryStore, snap: MemoryStore): void {
  target.venues = snap.venues;
  target.policies = snap.policies;
  target.nodes = snap.nodes;
  target.edges = snap.edges;
  target.guests = snap.guests;
  target.incidents = snap.incidents;
  target.signals = snap.signals;
  target.hazards = snap.hazards;
  target.routePlans = snap.routePlans;
  target.dispatches = snap.dispatches;
  target.proposals = snap.proposals;
  target.agentRuns = snap.agentRuns;
  target.events = snap.events;
  target.eventSeq = snap.eventSeq;
  target.lockedSignalIds = snap.lockedSignalIds;
}

export function createMemoryStore(): MemoryStore {
  return {
    venues: new Map(),
    policies: new Map(),
    nodes: new Map(),
    edges: new Map(),
    guests: new Map(),
    incidents: new Map(),
    signals: new Map(),
    hazards: new Map(),
    routePlans: new Map(),
    dispatches: new Map(),
    proposals: new Map(),
    agentRuns: new Map(),
    events: [],
    eventSeq: 0,
    lockedSignalIds: new Set(),
    failNextEventInsert: false,
    failReads: false,
  };
}

export function createMemoryRepositories(
  store: MemoryStore = createMemoryStore()
): Repositories & { store: MemoryStore } {
  const assertReadsHealthy = () => {
    if (store.failReads) {
      throw new Error("Database read failure");
    }
  };

  return {
    store,

    uow: {
      async runInTransaction<T>(fn: (ctx: RepositoryContext) => Promise<T>): Promise<T> {
        const snap = snapshotStore(store);
        try {
          const result = await fn({ tx: store });
          return result;
        } catch (error) {
          restoreStore(store, snap);
          throw error;
        }
      },
    },

    venues: {
      async findById(venueId: string) {
        assertReadsHealthy();
        return store.venues.get(venueId) ?? null;
      },

      async listAll() {
        assertReadsHealthy();
        return Array.from(store.venues.values());
      },

      async getPolicy(venueId: string, category: IncidentType) {
        assertReadsHealthy();
        return store.policies.get(`${venueId}:${category}`) ?? null;
      },
    },

    graph: {
      async getVenueGraph(venueId: string) {
        assertReadsHealthy();
        const nodes = Array.from(store.nodes.values()).filter(
          (n) => n.venueId === venueId
        );
        const edges = Array.from(store.edges.values()).filter(
          (e) => e.venueId === venueId
        );
        return { nodes, edges };
      },

      async findNodeByCode(venueId: string, code: string) {
        assertReadsHealthy();
        for (const n of store.nodes.values()) {
          if (n.venueId === venueId && n.code === code) return n;
        }
        return null;
      },

      async findNodeById(venueId: string, nodeId: string) {
        assertReadsHealthy();
        const n = store.nodes.get(nodeId);
        return n && n.venueId === venueId ? n : null;
      },

      async findEdgeById(venueId: string, edgeId: string) {
        assertReadsHealthy();
        const e = store.edges.get(edgeId);
        return e && e.venueId === venueId ? e : null;
      },
    },

    guests: {
      async findById(venueId: string, guestId: string) {
        assertReadsHealthy();
        const g = store.guests.get(guestId);
        return g && g.venueId === venueId ? g : null;
      },

      async findByQrCode(venueId: string, qrCode: string) {
        assertReadsHealthy();
        for (const g of store.guests.values()) {
          if (g.venueId === venueId && g.qrCode === qrCode) return g;
        }
        return null;
      },

      async listByVenue(venueId: string) {
        assertReadsHealthy();
        return Array.from(store.guests.values()).filter(
          (g) => g.venueId === venueId
        );
      },

      async create(guest) {
        const now = new Date();
        const record: Guest = {
          ...guest,
          checkedInAt: now,
          updatedAt: now,
        };
        store.guests.set(record.id, record);
        return record;
      },

      async updateStatus(venueId: string, guestId: string, status: GuestStatus) {
        const existing = store.guests.get(guestId);
        if (!existing || existing.venueId !== venueId) {
          throw new Error("Guest not found in venue");
        }
        const updated: Guest = {
          ...existing,
          status,
          updatedAt: new Date(),
        };
        store.guests.set(guestId, updated);
        return updated;
      },
    },

    incidents: {
      async findById(venueId: string, incidentId: string) {
        assertReadsHealthy();
        const inc = store.incidents.get(incidentId);
        return inc && inc.venueId === venueId ? inc : null;
      },

      async findActiveByVenue(venueId: string) {
        assertReadsHealthy();
        for (const inc of store.incidents.values()) {
          if (inc.venueId === venueId && inc.status === "ACTIVE") {
            return inc;
          }
        }
        return null;
      },

      async createActive(incident) {
        for (const existing of store.incidents.values()) {
          if (existing.venueId === incident.venueId && existing.status === "ACTIVE") {
            return { incident: existing, created: false };
          }
        }
        const created: Incident = {
          id: incident.id,
          venueId: incident.venueId,
          type: incident.type,
          status: "ACTIVE",
          severity: incident.severity,
          raisedBy: incident.raisedBy,
          routeVersion: 1,
          createdAt: new Date(),
          closedAt: null,
        };
        store.incidents.set(created.id, created);
        return { incident: created, created: true };
      },

      async updateSeverity(venueId: string, incidentId: string, severity: number) {
        const existing = store.incidents.get(incidentId);
        if (!existing || existing.venueId !== venueId) {
          throw new Error("Incident not found in venue");
        }
        const updated: Incident = { ...existing, severity };
        store.incidents.set(incidentId, updated);
        return updated;
      },

      async close(venueId: string, incidentId: string, closedAt: Date) {
        const existing = store.incidents.get(incidentId);
        if (!existing || existing.venueId !== venueId) {
          throw new Error("Incident not found in venue");
        }
        const updated: Incident = { ...existing, status: "CLOSED", closedAt };
        store.incidents.set(incidentId, updated);
        return updated;
      },

      async incrementRouteVersion(venueId: string, incidentId: string) {
        const existing = store.incidents.get(incidentId);
        if (!existing || existing.venueId !== venueId) {
          throw new Error("Incident not found in venue");
        }
        const updated: Incident = {
          ...existing,
          routeVersion: existing.routeVersion + 1,
        };
        store.incidents.set(incidentId, updated);
        return updated;
      },
    },

    signals: {
      async findById(venueId: string, signalId: string) {
        assertReadsHealthy();
        const s = store.signals.get(signalId);
        return s && s.venueId === venueId ? s : null;
      },

      async findByIdempotencyKey(venueId: string, idempotencyKey: string) {
        assertReadsHealthy();
        for (const s of store.signals.values()) {
          if (s.venueId === venueId && s.idempotencyKey === idempotencyKey) {
            return s;
          }
        }
        return null;
      },

      async listByVenue(venueId: string, incidentId?: string | null) {
        assertReadsHealthy();
        return Array.from(store.signals.values()).filter(
          (s) =>
            s.venueId === venueId &&
            (!incidentId || s.incidentId === incidentId)
        );
      },

      async listByGuest(venueId: string, guestId: string) {
        assertReadsHealthy();
        return Array.from(store.signals.values()).filter(
          (s) => s.venueId === venueId && s.guestId === guestId
        );
      },

      async create(signal) {
        for (const existing of store.signals.values()) {
          if (
            existing.venueId === signal.venueId &&
            existing.idempotencyKey === signal.idempotencyKey
          ) {
            return { signal: existing, created: false };
          }
        }
        const created: DistressSignal = {
          ...signal,
          incidentId: signal.incidentId ?? null,
          transcript: null,
          createdAt: new Date(),
          triagedAt: null,
        };
        store.signals.set(created.id, created);
        return { signal: created, created: true };
      },

      async updateTriage(venueId, signalId, update) {
        const existing = store.signals.get(signalId);
        if (!existing || existing.venueId !== venueId) {
          return null;
        }
        if (existing.triageStatus !== "PENDING") {
          return null;
        }
        const updated: DistressSignal = {
          ...existing,
          triageStatus: update.triageStatus,
          severity: update.severity,
          category: update.category,
          language: update.language,
          transcript: update.transcript ?? existing.transcript,
          triagedAt: update.triagedAt,
        };
        store.signals.set(signalId, updated);
        return updated;
      },

      async claimStalePending(staleBefore: Date, limit: number) {
        const claimed: DistressSignal[] = [];
        for (const s of store.signals.values()) {
          if (claimed.length >= limit) break;
          if (
            s.triageStatus === "PENDING" &&
            s.createdAt.getTime() <= staleBefore.getTime() &&
            !store.lockedSignalIds.has(s.id)
          ) {
            store.lockedSignalIds.add(s.id);
            claimed.push(s);
          }
        }
        return claimed;
      },
    },

    hazards: {
      async findById(venueId: string, hazardId: string) {
        assertReadsHealthy();
        const h = store.hazards.get(hazardId);
        return h && h.venueId === venueId ? h : null;
      },

      async listByIncident(venueId: string, incidentId: string) {
        assertReadsHealthy();
        return Array.from(store.hazards.values()).filter(
          (h) => h.venueId === venueId && h.incidentId === incidentId
        );
      },

      async create(hazard) {
        const created: Hazard = {
          ...hazard,
          clearedAt: null,
          createdAt: new Date(),
        };
        store.hazards.set(created.id, created);
        return created;
      },

      async clear(venueId: string, hazardId: string, clearedAt: Date) {
        const existing = store.hazards.get(hazardId);
        if (!existing || existing.venueId !== venueId) {
          throw new Error("Hazard not found in venue");
        }
        const updated: Hazard = { ...existing, clearedAt };
        store.hazards.set(hazardId, updated);
        return updated;
      },
    },

    routePlans: {
      async getLatestForGuest(venueId: string, incidentId: string, guestId: string) {
        assertReadsHealthy();
        let latest: RoutePlan | null = null;
        for (const plan of store.routePlans.values()) {
          if (
            plan.venueId === venueId &&
            plan.incidentId === incidentId &&
            plan.guestId === guestId
          ) {
            if (!latest || plan.version > latest.version) {
              latest = plan;
            }
          }
        }
        return latest;
      },

      async save(plan) {
        const key = `${plan.incidentId}:${plan.guestId}:${plan.version}`;
        const saved: RoutePlan = {
          ...plan,
          computedAt: new Date(),
        };
        store.routePlans.set(key, saved);
        return saved;
      },
    },

    dispatches: {
      async findById(venueId: string, orderId: string) {
        assertReadsHealthy();
        const o = store.dispatches.get(orderId);
        return o && o.venueId === venueId ? o : null;
      },

      async findByDispatchKey(dispatchKey: string) {
        assertReadsHealthy();
        for (const o of store.dispatches.values()) {
          if (o.dispatchKey === dispatchKey) return o;
        }
        return null;
      },

      async listByIncident(venueId: string, incidentId: string) {
        assertReadsHealthy();
        return Array.from(store.dispatches.values()).filter(
          (o) => o.venueId === venueId && o.incidentId === incidentId
        );
      },

      async createOrGet(order) {
        for (const existing of store.dispatches.values()) {
          if (existing.dispatchKey === order.dispatchKey) {
            return { order: existing, created: false };
          }
        }
        const now = new Date();
        const created: DispatchOrder = {
          ...order,
          status: "QUEUED",
          attempts: 0,
          lastError: null,
          ackedBy: null,
          ackedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        store.dispatches.set(created.id, created);
        return { order: created, created: true };
      },

      async updateDelivery(venueId, orderId, update) {
        const existing = store.dispatches.get(orderId);
        if (!existing || existing.venueId !== venueId) {
          throw new Error("Dispatch order not found in venue");
        }
        const updated: DispatchOrder = {
          ...existing,
          status: update.status as DispatchStatus,
          attempts: update.attempts,
          lastError: update.lastError ?? existing.lastError,
          ackedBy: update.ackedBy ?? existing.ackedBy,
          ackedAt: update.ackedAt ?? existing.ackedAt,
          updatedAt: new Date(),
        };
        store.dispatches.set(orderId, updated);
        return updated;
      },
    },

    proposals: {
      async findById(venueId: string, proposalId: string) {
        assertReadsHealthy();
        const p = store.proposals.get(proposalId);
        return p && p.venueId === venueId ? p : null;
      },

      async listByIncident(venueId: string, incidentId: string) {
        assertReadsHealthy();
        return Array.from(store.proposals.values()).filter(
          (p) => p.venueId === venueId && p.incidentId === incidentId
        );
      },

      async create(proposal) {
        const created: Proposal = {
          ...proposal,
          status: "PENDING",
          decidedBy: null,
          decisionReason: null,
          decidedAt: null,
          createdAt: new Date(),
        };
        store.proposals.set(created.id, created);
        return created;
      },

      async decide(venueId, proposalId, decision) {
        const existing = store.proposals.get(proposalId);
        if (!existing || existing.venueId !== venueId) {
          throw new Error("Proposal not found in venue");
        }
        const updated: Proposal = {
          ...existing,
          status: decision.status as ProposalStatus,
          decidedBy: decision.decidedBy,
          decisionReason: decision.decisionReason ?? null,
          decidedAt: decision.decidedAt,
        };
        store.proposals.set(proposalId, updated);
        return updated;
      },
    },

    agentRuns: {
      async create(run) {
        const created: AgentRun = {
          ...run,
          outputs: null,
          approvalOutcome: null,
          error: null,
          createdAt: new Date(),
          completedAt: null,
        };
        store.agentRuns.set(created.id, created);
        return created;
      },

      async complete(venueId, runId, update) {
        const existing = store.agentRuns.get(runId);
        if (!existing || existing.venueId !== venueId) {
          throw new Error("AgentRun not found in venue");
        }
        const updated: AgentRun = {
          ...existing,
          outputs: update.outputs ?? existing.outputs,
          approvalOutcome: update.approvalOutcome ?? existing.approvalOutcome,
          error: update.error ?? existing.error,
          completedAt: update.completedAt,
        };
        store.agentRuns.set(runId, updated);
        return updated;
      },

      async listByIncident(venueId: string, incidentId: string) {
        assertReadsHealthy();
        return Array.from(store.agentRuns.values()).filter(
          (r) => r.venueId === venueId && r.incidentId === incidentId
        );
      },
    },

    audit: {
      async appendEvent(event) {
        if (store.failNextEventInsert) {
          store.failNextEventInsert = false;
          throw new Error("Simulated audit event insert failure");
        }
        store.eventSeq += 1;
        const created: IncidentEvent = {
          id: event.id,
          venueId: event.venueId,
          incidentId: event.incidentId ?? null,
          seq: store.eventSeq,
          eventType: event.eventType,
          actorType: event.actorType as ActorRole,
          actorId: event.actorId,
          payload: event.payload,
          createdAt: new Date(),
        };
        store.events.push(created);
        return created;
      },

      async listByIncident(venueId: string, incidentId: string) {
        assertReadsHealthy();
        return store.events.filter(
          (e) => e.venueId === venueId && e.incidentId === incidentId
        );
      },

      async listByVenue(venueId: string) {
        assertReadsHealthy();
        return store.events.filter((e) => e.venueId === venueId);
      },
    },
  };
}
