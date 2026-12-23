import { PrismaClient, type Prisma } from "@prisma/client";
import type {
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
} from "@/domain/types";
import type { Repositories } from "@/ports/repositories";

type DbClient = PrismaClient | Prisma.TransactionClient;

function mapGuest(r: {
  id: string;
  venueId: string;
  qrCode: string | null;
  name: string;
  roomCode: string;
  floor: number;
  mobilityFlag: boolean;
  status: string;
  checkedInAt: Date;
  updatedAt: Date;
}): Guest {
  return { ...r, status: r.status as GuestStatus };
}

function mapIncident(r: {
  id: string;
  venueId: string;
  type: string;
  status: string;
  severity: number;
  raisedBy: string;
  routeVersion: number;
  createdAt: Date;
  closedAt: Date | null;
}): Incident {
  return {
    ...r,
    type: r.type as IncidentType,
    status: r.status as IncidentStatus,
  };
}

function mapSignal(r: {
  id: string;
  venueId: string;
  incidentId: string | null;
  guestId: string;
  type: string;
  rawText: string | null;
  audioRef: string | null;
  audioDurationSec: number | null;
  transcript: string | null;
  language: string;
  triageStatus: string;
  severity: number;
  provisionalSeverity: number;
  category: string;
  provisionalCategory: string;
  idempotencyKey: string;
  createdAt: Date;
  triagedAt: Date | null;
}): DistressSignal {
  return {
    ...r,
    type: r.type as SignalType,
    triageStatus: r.triageStatus as TriageStatus,
  };
}

export class PrismaRepositories implements Repositories {
  constructor(private readonly db: DbClient) {}

  venues = {
    listAll: async (): Promise<Venue[]> => this.db.venue.findMany({ orderBy: { id: "asc" } }),
    findById: async (venueId: string): Promise<Venue | null> =>
      this.db.venue.findUnique({ where: { id: venueId } }),
    getPolicy: async (venueId: string, category: string): Promise<VenuePolicy | null> => {
      const p = await this.db.venuePolicy.findUnique({
        where: { venueId_category: { venueId, category: category.toUpperCase() } },
      });
      if (!p) return null;
      return {
        id: p.id,
        venueId: p.venueId,
        category: p.category,
        dispatchThreshold: p.dispatchThreshold,
        responderTypes: p.responderTypes as string[],
        responderContacts: p.responderContacts as Record<string, string>,
        channels: p.channels as string[],
      };
    },
  };

  graph = {
    getVenueGraph: async (venueId: string): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }> => {
      const [nodes, edges] = await Promise.all([
        this.db.graphNode.findMany({ where: { venueId } }),
        this.db.graphEdge.findMany({ where: { venueId } }),
      ]);
      return {
        nodes: nodes.map((n) => ({ ...n, nodeType: n.nodeType as NodeType })),
        edges: edges.map((e) => ({ ...e, edgeType: e.edgeType as EdgeType })),
      };
    },
  };

  guests = {
    findById: async (venueId: string, guestId: string) => {
      const r = await this.db.guest.findFirst({ where: { id: guestId, venueId } });
      return r ? mapGuest(r) : null;
    },
    findByQr: async (venueId: string, qrCode: string) => {
      const r = await this.db.guest.findFirst({ where: { venueId, qrCode } });
      return r ? mapGuest(r) : null;
    },
    listByVenue: async (venueId: string) => {
      const rows = await this.db.guest.findMany({ where: { venueId }, orderBy: { checkedInAt: "asc" } });
      return rows.map(mapGuest);
    },
    create: async (guest: Guest) => {
      const r = await this.db.guest.create({ data: guest });
      return mapGuest(r);
    },
    updateStatus: async (venueId: string, guestId: string, status: GuestStatus) => {
      const existing = await this.db.guest.findFirst({ where: { id: guestId, venueId } });
      if (!existing) return null;
      const r = await this.db.guest.update({ where: { id: guestId }, data: { status } });
      return mapGuest(r);
    },
  };

  incidents = {
    findById: async (venueId: string, incidentId: string) => {
      const r = await this.db.incident.findFirst({ where: { id: incidentId, venueId } });
      return r ? mapIncident(r) : null;
    },
    findActiveByVenue: async (venueId: string) => {
      const r = await this.db.incident.findFirst({ where: { venueId, status: "ACTIVE" } });
      return r ? mapIncident(r) : null;
    },
    createActive: async (incident: Incident) => {
      const existingBefore = await this.incidents.findActiveByVenue(incident.venueId);
      if (existingBefore) return { incident: existingBefore, created: false };
      try {
        const r = await this.runWithSavepoint("sp_incident_create", () =>
          this.db.incident.create({ data: incident }),
        );
        return { incident: mapIncident(r), created: true };
      } catch (err) {
        const existing = await this.incidents.findActiveByVenue(incident.venueId);
        if (existing) return { incident: existing, created: false };
        throw err;
      }
    },
    updateSeverity: async (venueId: string, incidentId: string, severity: number) => {
      const existing = await this.db.incident.findFirst({ where: { id: incidentId, venueId } });
      if (!existing) return null;
      const r = await this.db.incident.update({ where: { id: incidentId }, data: { severity } });
      return mapIncident(r);
    },
    close: async (venueId: string, incidentId: string, closedAt: Date) => {
      const existing = await this.db.incident.findFirst({ where: { id: incidentId, venueId } });
      if (!existing) return null;
      const r = await this.db.incident.update({
        where: { id: incidentId },
        data: { status: "CLOSED", closedAt },
      });
      return mapIncident(r);
    },
    incrementRouteVersion: async (venueId: string, incidentId: string) => {
      const existing = await this.db.incident.findFirst({ where: { id: incidentId, venueId } });
      if (!existing) return 1;
      const r = await this.db.incident.update({
        where: { id: incidentId },
        data: { routeVersion: { increment: 1 } },
      });
      return r.routeVersion;
    },
  };

  signals = {
    findById: async (venueId: string, signalId: string) => {
      const r = await this.db.distressSignal.findFirst({ where: { id: signalId, venueId } });
      return r ? mapSignal(r) : null;
    },
    findByIdempotencyKey: async (venueId: string, idempotencyKey: string) => {
      const r = await this.db.distressSignal.findFirst({ where: { venueId, idempotencyKey } });
      return r ? mapSignal(r) : null;
    },
    listByVenue: async (venueId: string) => {
      const rows = await this.db.distressSignal.findMany({
        where: { venueId },
        orderBy: { createdAt: "asc" },
      });
      return rows.map(mapSignal);
    },
    createPersistFirst: async (signal: DistressSignal) => {
      const existingBefore = await this.signals.findByIdempotencyKey(
        signal.venueId,
        signal.idempotencyKey,
      );
      if (existingBefore) return { signal: existingBefore, created: false };
      try {
        const r = await this.runWithSavepoint("sp_signal_create", () =>
          this.db.distressSignal.create({ data: signal }),
        );
        return { signal: mapSignal(r), created: true };
      } catch (err) {
        const existing = await this.signals.findByIdempotencyKey(
          signal.venueId,
          signal.idempotencyKey,
        );
        if (existing) return { signal: existing, created: false };
        throw err;
      }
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
      const existing = await this.db.distressSignal.findFirst({
        where: { id: params.signalId, venueId: params.venueId },
      });
      if (!existing) return null;
      const r = await this.db.distressSignal.update({
        where: { id: params.signalId },
        data: {
          triageStatus: params.triageStatus,
          severity: params.severity,
          category: params.category,
          language: params.language,
          transcript: params.transcript ?? existing.transcript,
          triagedAt: params.triagedAt,
        },
      });
      return mapSignal(r);
    },
    claimStalePending: async (olderThan: Date, limit = 25): Promise<DistressSignal[]> => {
      // ADR-001: FOR UPDATE SKIP LOCKED ensures concurrent sweepers never double-process rows
      const rows = await this.db.$queryRawUnsafe<
        Array<{
          id: string;
          venue_id: string;
          incident_id: string | null;
          guest_id: string;
          type: string;
          raw_text: string | null;
          audio_ref: string | null;
          audio_duration_sec: number | null;
          transcript: string | null;
          language: string;
          triage_status: string;
          severity: number;
          provisional_severity: number;
          category: string;
          provisional_category: string;
          idempotency_key: string;
          created_at: Date;
          triaged_at: Date | null;
        }>
      >(
        `SELECT * FROM distress_signals WHERE triage_status = 'PENDING' AND created_at <= $1 ORDER BY created_at ASC LIMIT $2 FOR UPDATE SKIP LOCKED`,
        olderThan,
        limit,
      );
      return rows.map((r) => ({
        id: r.id,
        venueId: r.venue_id,
        incidentId: r.incident_id,
        guestId: r.guest_id,
        type: r.type as SignalType,
        rawText: r.raw_text,
        audioRef: r.audio_ref,
        audioDurationSec: r.audio_duration_sec,
        transcript: r.transcript,
        language: r.language,
        triageStatus: r.triage_status as TriageStatus,
        severity: r.severity,
        provisionalSeverity: r.provisional_severity,
        category: r.category,
        provisionalCategory: r.provisional_category,
        idempotencyKey: r.idempotency_key,
        createdAt: r.created_at,
        triagedAt: r.triaged_at,
      }));
    },
  };

  hazards = {
    listByIncident: async (venueId: string, incidentId: string): Promise<Hazard[]> => {
      const rows = await this.db.hazard.findMany({ where: { venueId, incidentId } });
      return rows.map((h) => ({ ...h, targetType: h.targetType as HazardTargetType }));
    },
    create: async (hazard: Hazard): Promise<Hazard> => {
      const r = await this.db.hazard.create({ data: hazard });
      return { ...r, targetType: r.targetType as HazardTargetType };
    },
    clear: async (venueId: string, hazardId: string, clearedAt: Date): Promise<Hazard | null> => {
      const existing = await this.db.hazard.findFirst({ where: { id: hazardId, venueId } });
      if (!existing) return null;
      const r = await this.db.hazard.update({ where: { id: hazardId }, data: { clearedAt } });
      return { ...r, targetType: r.targetType as HazardTargetType };
    },
  };

  routePlans = {
    getLatestForGuest: async (venueId: string, incidentId: string, guestId: string): Promise<RoutePlan | null> => {
      const r = await this.db.routePlan.findFirst({
        where: { venueId, incidentId, guestId },
        orderBy: { version: "desc" },
      });
      if (!r) return null;
      return {
        ...r,
        pathJson: r.pathJson as string[],
        status: r.status as RoutePlanStatus,
      };
    },
    upsert: async (plan: RoutePlan): Promise<RoutePlan> => {
      const r = await this.db.routePlan.upsert({
        where: {
          incidentId_guestId_version: {
            incidentId: plan.incidentId,
            guestId: plan.guestId,
            version: plan.version,
          },
        },
        update: {
          pathJson: plan.pathJson,
          totalCost: plan.totalCost,
          status: plan.status,
          computedAt: plan.computedAt,
        },
        create: plan,
      });
      return {
        ...r,
        pathJson: r.pathJson as string[],
        status: r.status as RoutePlanStatus,
      };
    },
  };

  dispatch = {
    listByIncident: async (venueId: string, incidentId: string): Promise<DispatchOrder[]> => {
      const rows = await this.db.dispatchOrder.findMany({
        where: { venueId, incidentId },
        orderBy: { createdAt: "asc" },
      });
      return rows.map((d) => ({ ...d, status: d.status as DispatchStatus }));
    },
    findById: async (venueId: string, orderId: string): Promise<DispatchOrder | null> => {
      const r = await this.db.dispatchOrder.findFirst({ where: { id: orderId, venueId } });
      return r ? { ...r, status: r.status as DispatchStatus } : null;
    },
    findByKey: async (dispatchKey: string): Promise<DispatchOrder | null> => {
      const r = await this.db.dispatchOrder.findUnique({ where: { dispatchKey } });
      return r ? { ...r, status: r.status as DispatchStatus } : null;
    },
    createOrGet: async (order: DispatchOrder) => {
      const existingBefore = await this.dispatch.findByKey(order.dispatchKey);
      if (existingBefore) return { order: existingBefore, created: false };
      try {
        const r = await this.runWithSavepoint("sp_dispatch_create", () =>
          this.db.dispatchOrder.create({ data: order }),
        );
        return { order: { ...r, status: r.status as DispatchStatus }, created: true };
      } catch (err) {
        const existing = await this.dispatch.findByKey(order.dispatchKey);
        if (existing) return { order: existing, created: false };
        throw err;
      }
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
      const existing = await this.db.dispatchOrder.findFirst({
        where: { id: params.orderId, venueId: params.venueId },
      });
      if (!existing) return null;
      const r = await this.db.dispatchOrder.update({
        where: { id: params.orderId },
        data: {
          status: params.status,
          attempts: params.attempts,
          lastError: params.lastError,
          ...(params.ackedBy !== undefined ? { ackedBy: params.ackedBy } : {}),
          ...(params.ackedAt !== undefined ? { ackedAt: params.ackedAt } : {}),
        },
      });
      return { ...r, status: r.status as DispatchStatus };
    },
  };

  agentRuns = {
    create: async (run: AgentRun): Promise<AgentRun> => {
      const r = await this.db.agentRun.create({
        data: {
          ...run,
          inputsJson: run.inputsJson as Prisma.InputJsonValue,
          outputsJson: (run.outputsJson ?? undefined) as Prisma.InputJsonValue | undefined,
        },
      });
      return {
        ...r,
        inputsJson: r.inputsJson as Record<string, unknown>,
        outputsJson: (r.outputsJson as Record<string, unknown> | null) ?? null,
      };
    },
    complete: async (params: {
      id: string;
      outputsJson: Record<string, unknown> | null;
      approvalOutcome: string | null;
      error: string | null;
      completedAt: Date;
    }): Promise<AgentRun | null> => {
      const r = await this.db.agentRun.update({
        where: { id: params.id },
        data: {
          outputsJson: (params.outputsJson ?? undefined) as Prisma.InputJsonValue | undefined,
          approvalOutcome: params.approvalOutcome,
          error: params.error,
          completedAt: params.completedAt,
        },
      });
      return {
        ...r,
        inputsJson: r.inputsJson as Record<string, unknown>,
        outputsJson: (r.outputsJson as Record<string, unknown> | null) ?? null,
      };
    },
    listByIncident: async (venueId: string, incidentId: string): Promise<AgentRun[]> => {
      const rows = await this.db.agentRun.findMany({ where: { venueId, incidentId } });
      return rows.map((r) => ({
        ...r,
        inputsJson: r.inputsJson as Record<string, unknown>,
        outputsJson: (r.outputsJson as Record<string, unknown> | null) ?? null,
      }));
    },
  };

  proposals = {
    findById: async (venueId: string, proposalId: string): Promise<Proposal | null> => {
      const r = await this.db.proposal.findFirst({ where: { id: proposalId, venueId } });
      return r
        ? {
            ...r,
            proposalType: r.proposalType as ProposalType,
            status: r.status as ProposalStatus,
            payloadJson: r.payloadJson as Record<string, unknown>,
          }
        : null;
    },
    listByIncident: async (venueId: string, incidentId: string): Promise<Proposal[]> => {
      const rows = await this.db.proposal.findMany({
        where: { venueId, incidentId },
        orderBy: { createdAt: "desc" },
      });
      return rows.map((r) => ({
        ...r,
        proposalType: r.proposalType as ProposalType,
        status: r.status as ProposalStatus,
        payloadJson: r.payloadJson as Record<string, unknown>,
      }));
    },
    create: async (proposal: Proposal): Promise<Proposal> => {
      const r = await this.db.proposal.create({
        data: {
          ...proposal,
          payloadJson: proposal.payloadJson as Prisma.InputJsonValue,
        },
      });
      return {
        ...r,
        proposalType: r.proposalType as ProposalType,
        status: r.status as ProposalStatus,
        payloadJson: r.payloadJson as Record<string, unknown>,
      };
    },
    decide: async (params: {
      venueId: string;
      proposalId: string;
      status: ProposalStatus;
      decidedBy: string;
      decisionReason: string | null;
      decidedAt: Date;
    }): Promise<Proposal | null> => {
      const existing = await this.db.proposal.findFirst({
        where: { id: params.proposalId, venueId: params.venueId },
      });
      if (!existing) return null;
      const r = await this.db.proposal.update({
        where: { id: params.proposalId },
        data: {
          status: params.status,
          decidedBy: params.decidedBy,
          decisionReason: params.decisionReason,
          decidedAt: params.decidedAt,
        },
      });
      return {
        ...r,
        proposalType: r.proposalType as ProposalType,
        status: r.status as ProposalStatus,
        payloadJson: r.payloadJson as Record<string, unknown>,
      };
    },
  };

  audit = {
    append: async (event: Omit<IncidentEvent, "seq">): Promise<IncidentEvent> => {
      const r = await this.db.incidentEvent.create({
        data: {
          id: event.id,
          venueId: event.venueId,
          incidentId: event.incidentId,
          eventType: event.eventType,
          actorType: event.actorType,
          actorId: event.actorId,
          payloadJson: event.payloadJson as Prisma.InputJsonValue,
          createdAt: event.createdAt,
        },
      });
      return {
        ...r,
        seq: Number(r.seq),
        payloadJson: r.payloadJson as Record<string, unknown>,
      };
    },
    listByIncident: async (venueId: string, incidentId: string | null): Promise<IncidentEvent[]> => {
      const rows = await this.db.incidentEvent.findMany({
        where: { venueId, ...(incidentId !== null ? { incidentId } : {}) },
        orderBy: [{ createdAt: "asc" }, { seq: "asc" }],
      });
      return rows.map((r) => ({
        ...r,
        seq: Number(r.seq),
        payloadJson: r.payloadJson as Record<string, unknown>,
      }));
    },
    updateEventForbidden: async (eventId: string): Promise<never> => {
      await this.db.$executeRawUnsafe(
        `UPDATE incident_events SET event_type = 'TAMPERED' WHERE id = $1`,
        eventId,
      );
      throw new Error("incident_events is append-only");
    },
    deleteEventForbidden: async (eventId: string): Promise<never> => {
      await this.db.$executeRawUnsafe(`DELETE FROM incident_events WHERE id = $1`, eventId);
      throw new Error("incident_events is append-only");
    },
  };

  private async runWithSavepoint<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const inTx = !("$transaction" in this.db);
    if (!inTx) return fn();
    await this.db.$executeRawUnsafe(`SAVEPOINT ${name}`);
    try {
      const res = await fn();
      await this.db.$executeRawUnsafe(`RELEASE SAVEPOINT ${name}`);
      return res;
    } catch (err) {
      await this.db.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${name}`);
      throw err;
    }
  }

  async withTransaction<T>(fn: (txRepos: Repositories) => Promise<T>): Promise<T> {
    if ("$transaction" in this.db) {
      return this.db.$transaction(async (tx) => fn(new PrismaRepositories(tx)), {
        maxWait: 10_000,
        timeout: 20_000,
      });
    }
    return fn(this);
  }
}
