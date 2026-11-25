import { Prisma, PrismaClient } from "@prisma/client";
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
import {
  Repositories,
  RepositoryContext,
} from "@/ports/repositories";

type DbClient = PrismaClient | Prisma.TransactionClient;

function db(prisma: PrismaClient, ctx?: RepositoryContext): DbClient {
  return (ctx?.tx as Prisma.TransactionClient | undefined) ?? prisma;
}

function mapGuest(row: {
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
  return {
    id: row.id,
    venueId: row.venueId,
    qrCode: row.qrCode,
    name: row.name,
    roomCode: row.roomCode,
    floor: row.floor,
    mobilityFlag: row.mobilityFlag,
    status: row.status as GuestStatus,
    checkedInAt: row.checkedInAt,
    updatedAt: row.updatedAt,
  };
}

function mapIncident(row: {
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
    id: row.id,
    venueId: row.venueId,
    type: row.type as IncidentType,
    status: row.status as Incident["status"],
    severity: row.severity,
    raisedBy: row.raisedBy,
    routeVersion: row.routeVersion,
    createdAt: row.createdAt,
    closedAt: row.closedAt,
  };
}

function mapSignal(row: {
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
    id: row.id,
    venueId: row.venueId,
    incidentId: row.incidentId,
    guestId: row.guestId,
    type: row.type as SignalType,
    rawText: row.rawText,
    audioRef: row.audioRef,
    audioDurationSec: row.audioDurationSec,
    transcript: row.transcript,
    language: row.language,
    triageStatus: row.triageStatus as TriageStatus,
    severity: row.severity,
    provisionalSeverity: row.provisionalSeverity,
    category: row.category as IncidentType,
    provisionalCategory: row.provisionalCategory as IncidentType,
    idempotencyKey: row.idempotencyKey,
    createdAt: row.createdAt,
    triagedAt: row.triagedAt,
  };
}

function mapHazard(row: {
  id: string;
  venueId: string;
  incidentId: string;
  targetType: string;
  targetId: string;
  hazardType: string;
  description: string | null;
  startsAt: Date;
  endsAt: Date | null;
  clearedAt: Date | null;
  createdBy: string;
  createdAt: Date;
}): Hazard {
  return {
    id: row.id,
    venueId: row.venueId,
    incidentId: row.incidentId,
    targetType: row.targetType as HazardTargetType,
    targetId: row.targetId,
    hazardType: row.hazardType as IncidentType,
    description: row.description,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    clearedAt: row.clearedAt,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

function mapDispatch(row: {
  id: string;
  venueId: string;
  incidentId: string;
  responderType: string;
  channel: string;
  contact: string;
  dispatchKey: string;
  status: string;
  attempts: number;
  lastError: string | null;
  ackedBy: string | null;
  ackedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): DispatchOrder {
  return {
    id: row.id,
    venueId: row.venueId,
    incidentId: row.incidentId,
    responderType: row.responderType,
    channel: row.channel,
    contact: row.contact,
    dispatchKey: row.dispatchKey,
    status: row.status as DispatchStatus,
    attempts: row.attempts,
    lastError: row.lastError,
    ackedBy: row.ackedBy,
    ackedAt: row.ackedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createPrismaRepositories(prisma: PrismaClient): Repositories {
  return {
    uow: {
      async runInTransaction<T>(fn: (ctx: RepositoryContext) => Promise<T>): Promise<T> {
        return prisma.$transaction(async (tx) => fn({ tx }));
      },
    },

    venues: {
      async findById(venueId: string, ctx?: RepositoryContext): Promise<Venue | null> {
        const row = await db(prisma, ctx).venue.findUnique({
          where: { id: venueId },
        });
        return row
          ? {
              id: row.id,
              name: row.name,
              venueType: row.venueType,
              autoApproveProposals: row.autoApproveProposals,
              latitude: row.latitude,
              longitude: row.longitude,
            }
          : null;
      },

      async listAll(ctx?: RepositoryContext): Promise<Venue[]> {
        const rows = await db(prisma, ctx).venue.findMany({
          orderBy: { name: "asc" },
        });
        return rows.map((row) => ({
          id: row.id,
          name: row.name,
          venueType: row.venueType,
          autoApproveProposals: row.autoApproveProposals,
          latitude: row.latitude,
          longitude: row.longitude,
        }));
      },

      async getPolicy(
        venueId: string,
        category: IncidentType,
        ctx?: RepositoryContext
      ): Promise<VenuePolicy | null> {
        const row = await db(prisma, ctx).venuePolicy.findUnique({
          where: { venueId_category: { venueId, category } },
        });
        if (!row) return null;
        return {
          id: row.id,
          venueId: row.venueId,
          category: row.category as IncidentType,
          dispatchThreshold: row.dispatchThreshold,
          responderTypes: row.responderTypes,
          responderContacts: row.responderContacts as Record<string, string>,
          channels: row.channels,
        };
      },
    },

    graph: {
      async getVenueGraph(
        venueId: string,
        ctx?: RepositoryContext
      ): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }> {
        const client = db(prisma, ctx);
        const [nodeRows, edgeRows] = await Promise.all([
          client.graphNode.findMany({ where: { venueId } }),
          client.graphEdge.findMany({ where: { venueId } }),
        ]);
        return {
          nodes: nodeRows.map((n) => ({
            id: n.id,
            venueId: n.venueId,
            code: n.code,
            name: n.name,
            floor: n.floor,
            nodeType: n.nodeType as GraphNode["nodeType"],
            isExit: n.isExit,
            blocked: n.blocked,
            x: n.x,
            y: n.y,
          })),
          edges: edgeRows.map((e) => ({
            id: e.id,
            venueId: e.venueId,
            fromNodeId: e.fromNodeId,
            toNodeId: e.toNodeId,
            edgeType: e.edgeType as GraphEdge["edgeType"],
            costMeters: e.costMeters,
            bidirectional: e.bidirectional,
            blocked: e.blocked,
          })),
        };
      },

      async findNodeByCode(venueId: string, code: string, ctx?: RepositoryContext) {
        const n = await db(prisma, ctx).graphNode.findUnique({
          where: { venueId_code: { venueId, code } },
        });
        return n
          ? {
              id: n.id,
              venueId: n.venueId,
              code: n.code,
              name: n.name,
              floor: n.floor,
              nodeType: n.nodeType as GraphNode["nodeType"],
              isExit: n.isExit,
              blocked: n.blocked,
              x: n.x,
              y: n.y,
            }
          : null;
      },

      async findNodeById(venueId: string, nodeId: string, ctx?: RepositoryContext) {
        const n = await db(prisma, ctx).graphNode.findFirst({
          where: { id: nodeId, venueId },
        });
        return n
          ? {
              id: n.id,
              venueId: n.venueId,
              code: n.code,
              name: n.name,
              floor: n.floor,
              nodeType: n.nodeType as GraphNode["nodeType"],
              isExit: n.isExit,
              blocked: n.blocked,
              x: n.x,
              y: n.y,
            }
          : null;
      },

      async findEdgeById(venueId: string, edgeId: string, ctx?: RepositoryContext) {
        const e = await db(prisma, ctx).graphEdge.findFirst({
          where: { id: edgeId, venueId },
        });
        return e
          ? {
              id: e.id,
              venueId: e.venueId,
              fromNodeId: e.fromNodeId,
              toNodeId: e.toNodeId,
              edgeType: e.edgeType as GraphEdge["edgeType"],
              costMeters: e.costMeters,
              bidirectional: e.bidirectional,
              blocked: e.blocked,
            }
          : null;
      },
    },

    guests: {
      async findById(venueId: string, guestId: string, ctx?: RepositoryContext) {
        const row = await db(prisma, ctx).guest.findFirst({
          where: { id: guestId, venueId },
        });
        return row ? mapGuest(row) : null;
      },

      async findByQrCode(venueId: string, qrCode: string, ctx?: RepositoryContext) {
        const row = await db(prisma, ctx).guest.findUnique({
          where: { venueId_qrCode: { venueId, qrCode } },
        });
        return row ? mapGuest(row) : null;
      },

      async listByVenue(venueId: string, ctx?: RepositoryContext) {
        const rows = await db(prisma, ctx).guest.findMany({
          where: { venueId },
          orderBy: { checkedInAt: "desc" },
        });
        return rows.map(mapGuest);
      },

      async create(guest, ctx?: RepositoryContext) {
        const row = await db(prisma, ctx).guest.create({
          data: {
            id: guest.id,
            venueId: guest.venueId,
            qrCode: guest.qrCode ?? null,
            name: guest.name,
            roomCode: guest.roomCode,
            floor: guest.floor,
            mobilityFlag: guest.mobilityFlag,
            status: guest.status,
          },
        });
        return mapGuest(row);
      },

      async updateStatus(
        venueId: string,
        guestId: string,
        status: GuestStatus,
        ctx?: RepositoryContext
      ) {
        const existing = await db(prisma, ctx).guest.findFirst({
          where: { id: guestId, venueId },
        });
        if (!existing) {
          throw new Error("Guest not found in venue");
        }
        const row = await db(prisma, ctx).guest.update({
          where: { id: existing.id },
          data: { status },
        });
        return mapGuest(row);
      },
    },

    incidents: {
      async findById(venueId: string, incidentId: string, ctx?: RepositoryContext) {
        const row = await db(prisma, ctx).incident.findFirst({
          where: { id: incidentId, venueId },
        });
        return row ? mapIncident(row) : null;
      },

      async findActiveByVenue(venueId: string, ctx?: RepositoryContext) {
        const row = await db(prisma, ctx).incident.findFirst({
          where: { venueId, status: "ACTIVE" },
        });
        return row ? mapIncident(row) : null;
      },

      async createActive(incident, ctx?: RepositoryContext) {
        const client = db(prisma, ctx);
        const existing = await client.incident.findFirst({
          where: { venueId: incident.venueId, status: "ACTIVE" },
        });
        if (existing) {
          return { incident: mapIncident(existing), created: false };
        }
        try {
          const created = await client.incident.create({
            data: {
              id: incident.id,
              venueId: incident.venueId,
              type: incident.type,
              status: "ACTIVE",
              severity: incident.severity,
              raisedBy: incident.raisedBy,
            },
          });
          return { incident: mapIncident(created), created: true };
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002"
          ) {
            const raceExisting = await client.incident.findFirst({
              where: { venueId: incident.venueId, status: "ACTIVE" },
            });
            if (raceExisting) {
              return { incident: mapIncident(raceExisting), created: false };
            }
          }
          throw error;
        }
      },

      async updateSeverity(
        venueId: string,
        incidentId: string,
        severity: number,
        ctx?: RepositoryContext
      ) {
        const existing = await db(prisma, ctx).incident.findFirst({
          where: { id: incidentId, venueId },
        });
        if (!existing) {
          throw new Error("Incident not found in venue");
        }
        const row = await db(prisma, ctx).incident.update({
          where: { id: existing.id },
          data: { severity },
        });
        return mapIncident(row);
      },

      async close(
        venueId: string,
        incidentId: string,
        closedAt: Date,
        ctx?: RepositoryContext
      ) {
        const existing = await db(prisma, ctx).incident.findFirst({
          where: { id: incidentId, venueId },
        });
        if (!existing) {
          throw new Error("Incident not found in venue");
        }
        const row = await db(prisma, ctx).incident.update({
          where: { id: existing.id },
          data: { status: "CLOSED", closedAt },
        });
        return mapIncident(row);
      },

      async incrementRouteVersion(
        venueId: string,
        incidentId: string,
        ctx?: RepositoryContext
      ) {
        const existing = await db(prisma, ctx).incident.findFirst({
          where: { id: incidentId, venueId },
        });
        if (!existing) {
          throw new Error("Incident not found in venue");
        }
        const row = await db(prisma, ctx).incident.update({
          where: { id: existing.id },
          data: { routeVersion: { increment: 1 } },
        });
        return mapIncident(row);
      },
    },

    signals: {
      async findById(venueId: string, signalId: string, ctx?: RepositoryContext) {
        const row = await db(prisma, ctx).distressSignal.findFirst({
          where: { id: signalId, venueId },
        });
        return row ? mapSignal(row) : null;
      },

      async findByIdempotencyKey(
        venueId: string,
        idempotencyKey: string,
        ctx?: RepositoryContext
      ) {
        const row = await db(prisma, ctx).distressSignal.findUnique({
          where: { venueId_idempotencyKey: { venueId, idempotencyKey } },
        });
        return row ? mapSignal(row) : null;
      },

      async listByVenue(
        venueId: string,
        incidentId?: string | null,
        ctx?: RepositoryContext
      ) {
        const rows = await db(prisma, ctx).distressSignal.findMany({
          where: {
            venueId,
            ...(incidentId ? { incidentId } : {}),
          },
          orderBy: { createdAt: "desc" },
        });
        return rows.map(mapSignal);
      },

      async listByGuest(venueId: string, guestId: string, ctx?: RepositoryContext) {
        const rows = await db(prisma, ctx).distressSignal.findMany({
          where: { venueId, guestId },
          orderBy: { createdAt: "desc" },
        });
        return rows.map(mapSignal);
      },

      async create(signal, ctx?: RepositoryContext) {
        const client = db(prisma, ctx);
        const existing = await client.distressSignal.findUnique({
          where: {
            venueId_idempotencyKey: {
              venueId: signal.venueId,
              idempotencyKey: signal.idempotencyKey,
            },
          },
        });
        if (existing) {
          return { signal: mapSignal(existing), created: false };
        }
        try {
          const created = await client.distressSignal.create({
            data: {
              id: signal.id,
              venueId: signal.venueId,
              incidentId: signal.incidentId ?? null,
              guestId: signal.guestId,
              type: signal.type,
              rawText: signal.rawText,
              audioRef: signal.audioRef,
              audioDurationSec: signal.audioDurationSec,
              language: signal.language,
              triageStatus: signal.triageStatus,
              severity: signal.severity,
              provisionalSeverity: signal.provisionalSeverity,
              category: signal.category,
              provisionalCategory: signal.provisionalCategory,
              idempotencyKey: signal.idempotencyKey,
            },
          });
          return { signal: mapSignal(created), created: true };
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002"
          ) {
            const raceExisting = await client.distressSignal.findUnique({
              where: {
                venueId_idempotencyKey: {
                  venueId: signal.venueId,
                  idempotencyKey: signal.idempotencyKey,
                },
              },
            });
            if (raceExisting) {
              return { signal: mapSignal(raceExisting), created: false };
            }
          }
          throw error;
        }
      },

      async updateTriage(venueId, signalId, update, ctx?: RepositoryContext) {
        const client = db(prisma, ctx);
        const result = await client.distressSignal.updateMany({
          where: { id: signalId, venueId, triageStatus: "PENDING" },
          data: {
            triageStatus: update.triageStatus,
            severity: update.severity,
            category: update.category,
            language: update.language,
            transcript: update.transcript ?? undefined,
            triagedAt: update.triagedAt,
          },
        });
        if (result.count === 0) {
          return null;
        }
        const updated = await client.distressSignal.findFirst({
          where: { id: signalId, venueId },
        });
        return updated ? mapSignal(updated) : null;
      },

      async claimStalePending(
        staleBefore: Date,
        limit: number,
        ctx?: RepositoryContext
      ): Promise<DistressSignal[]> {
        const client = db(prisma, ctx);
        const rows = await client.$queryRaw<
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
        >`
          SELECT *
          FROM distress_signals
          WHERE triage_status = 'PENDING' AND created_at <= ${staleBefore}
          ORDER BY created_at ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        `;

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
          category: r.category as IncidentType,
          provisionalCategory: r.provisional_category as IncidentType,
          idempotencyKey: r.idempotency_key,
          createdAt: r.created_at,
          triagedAt: r.triaged_at,
        }));
      },
    },

    hazards: {
      async findById(venueId: string, hazardId: string, ctx?: RepositoryContext) {
        const row = await db(prisma, ctx).hazard.findFirst({
          where: { id: hazardId, venueId },
        });
        return row ? mapHazard(row) : null;
      },

      async listByIncident(
        venueId: string,
        incidentId: string,
        ctx?: RepositoryContext
      ) {
        const rows = await db(prisma, ctx).hazard.findMany({
          where: { venueId, incidentId },
          orderBy: { createdAt: "desc" },
        });
        return rows.map(mapHazard);
      },

      async create(hazard, ctx?: RepositoryContext) {
        const row = await db(prisma, ctx).hazard.create({
          data: {
            id: hazard.id,
            venueId: hazard.venueId,
            incidentId: hazard.incidentId,
            targetType: hazard.targetType,
            targetId: hazard.targetId,
            hazardType: hazard.hazardType,
            description: hazard.description ?? null,
            startsAt: hazard.startsAt,
            endsAt: hazard.endsAt ?? null,
            createdBy: hazard.createdBy,
          },
        });
        return mapHazard(row);
      },

      async clear(
        venueId: string,
        hazardId: string,
        clearedAt: Date,
        ctx?: RepositoryContext
      ) {
        const existing = await db(prisma, ctx).hazard.findFirst({
          where: { id: hazardId, venueId },
        });
        if (!existing) {
          throw new Error("Hazard not found in venue");
        }
        const row = await db(prisma, ctx).hazard.update({
          where: { id: existing.id },
          data: { clearedAt },
        });
        return mapHazard(row);
      },
    },

    routePlans: {
      async getLatestForGuest(
        venueId: string,
        incidentId: string,
        guestId: string,
        ctx?: RepositoryContext
      ): Promise<RoutePlan | null> {
        const row = await db(prisma, ctx).routePlan.findFirst({
          where: { venueId, incidentId, guestId },
          orderBy: { version: "desc" },
        });
        if (!row) return null;
        return {
          id: row.id,
          venueId: row.venueId,
          incidentId: row.incidentId,
          guestId: row.guestId,
          version: row.version,
          path: row.pathJson as string[],
          totalCost: row.totalCost,
          status: row.status as RoutePlanStatus,
          computedAt: row.computedAt,
        };
      },

      async save(plan, ctx?: RepositoryContext): Promise<RoutePlan> {
        const row = await db(prisma, ctx).routePlan.upsert({
          where: {
            incidentId_guestId_version: {
              incidentId: plan.incidentId,
              guestId: plan.guestId,
              version: plan.version,
            },
          },
          update: {
            pathJson: plan.path,
            totalCost: plan.totalCost,
            status: plan.status,
            computedAt: new Date(),
          },
          create: {
            id: plan.id,
            venueId: plan.venueId,
            incidentId: plan.incidentId,
            guestId: plan.guestId,
            version: plan.version,
            pathJson: plan.path,
            totalCost: plan.totalCost,
            status: plan.status,
          },
        });
        return {
          id: row.id,
          venueId: row.venueId,
          incidentId: row.incidentId,
          guestId: row.guestId,
          version: row.version,
          path: row.pathJson as string[],
          totalCost: row.totalCost,
          status: row.status as RoutePlanStatus,
          computedAt: row.computedAt,
        };
      },
    },

    dispatches: {
      async findById(venueId: string, orderId: string, ctx?: RepositoryContext) {
        const row = await db(prisma, ctx).dispatchOrder.findFirst({
          where: { id: orderId, venueId },
        });
        return row ? mapDispatch(row) : null;
      },

      async findByDispatchKey(dispatchKey: string, ctx?: RepositoryContext) {
        const row = await db(prisma, ctx).dispatchOrder.findUnique({
          where: { dispatchKey },
        });
        return row ? mapDispatch(row) : null;
      },

      async listByIncident(
        venueId: string,
        incidentId: string,
        ctx?: RepositoryContext
      ) {
        const rows = await db(prisma, ctx).dispatchOrder.findMany({
          where: { venueId, incidentId },
          orderBy: { createdAt: "asc" },
        });
        return rows.map(mapDispatch);
      },

      async createOrGet(order, ctx?: RepositoryContext) {
        const client = db(prisma, ctx);
        const existing = await client.dispatchOrder.findUnique({
          where: { dispatchKey: order.dispatchKey },
        });
        if (existing) {
          return { order: mapDispatch(existing), created: false };
        }
        try {
          const created = await client.dispatchOrder.create({
            data: {
              id: order.id,
              venueId: order.venueId,
              incidentId: order.incidentId,
              responderType: order.responderType,
              channel: order.channel,
              contact: order.contact,
              dispatchKey: order.dispatchKey,
              status: "QUEUED",
            },
          });
          return { order: mapDispatch(created), created: true };
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002"
          ) {
            const raceExisting = await client.dispatchOrder.findUnique({
              where: { dispatchKey: order.dispatchKey },
            });
            if (raceExisting) {
              return { order: mapDispatch(raceExisting), created: false };
            }
          }
          throw error;
        }
      },

      async updateDelivery(venueId, orderId, update, ctx?: RepositoryContext) {
        const existing = await db(prisma, ctx).dispatchOrder.findFirst({
          where: { id: orderId, venueId },
        });
        if (!existing) {
          throw new Error("Dispatch order not found in venue");
        }
        const row = await db(prisma, ctx).dispatchOrder.update({
          where: { id: existing.id },
          data: {
            status: update.status,
            attempts: update.attempts,
            lastError: update.lastError ?? undefined,
            ackedBy: update.ackedBy ?? undefined,
            ackedAt: update.ackedAt ?? undefined,
          },
        });
        return mapDispatch(row);
      },
    },

    proposals: {
      async findById(venueId: string, proposalId: string, ctx?: RepositoryContext) {
        const row = await db(prisma, ctx).proposal.findFirst({
          where: { id: proposalId, venueId },
        });
        if (!row) return null;
        return {
          id: row.id,
          venueId: row.venueId,
          incidentId: row.incidentId,
          agentRunId: row.agentRunId,
          proposalType: row.proposalType as ProposalType,
          payload: row.payloadJson as Record<string, unknown>,
          status: row.status as ProposalStatus,
          expiresAt: row.expiresAt,
          decidedBy: row.decidedBy,
          decisionReason: row.decisionReason,
          decidedAt: row.decidedAt,
          createdAt: row.createdAt,
        };
      },

      async listByIncident(
        venueId: string,
        incidentId: string,
        ctx?: RepositoryContext
      ) {
        const rows = await db(prisma, ctx).proposal.findMany({
          where: { venueId, incidentId },
          orderBy: { createdAt: "desc" },
        });
        return rows.map((row) => ({
          id: row.id,
          venueId: row.venueId,
          incidentId: row.incidentId,
          agentRunId: row.agentRunId,
          proposalType: row.proposalType as ProposalType,
          payload: row.payloadJson as Record<string, unknown>,
          status: row.status as ProposalStatus,
          expiresAt: row.expiresAt,
          decidedBy: row.decidedBy,
          decisionReason: row.decisionReason,
          decidedAt: row.decidedAt,
          createdAt: row.createdAt,
        }));
      },

      async create(proposal, ctx?: RepositoryContext): Promise<Proposal> {
        const row = await db(prisma, ctx).proposal.create({
          data: {
            id: proposal.id,
            venueId: proposal.venueId,
            incidentId: proposal.incidentId,
            agentRunId: proposal.agentRunId,
            proposalType: proposal.proposalType,
            payloadJson: proposal.payload as Prisma.InputJsonValue,
            expiresAt: proposal.expiresAt,
          },
        });
        return {
          id: row.id,
          venueId: row.venueId,
          incidentId: row.incidentId,
          agentRunId: row.agentRunId,
          proposalType: row.proposalType as ProposalType,
          payload: row.payloadJson as Record<string, unknown>,
          status: row.status as ProposalStatus,
          expiresAt: row.expiresAt,
          decidedBy: row.decidedBy,
          decisionReason: row.decisionReason,
          decidedAt: row.decidedAt,
          createdAt: row.createdAt,
        };
      },

      async decide(venueId, proposalId, decision, ctx?: RepositoryContext) {
        const existing = await db(prisma, ctx).proposal.findFirst({
          where: { id: proposalId, venueId },
        });
        if (!existing) {
          throw new Error("Proposal not found in venue");
        }
        const row = await db(prisma, ctx).proposal.update({
          where: { id: existing.id },
          data: {
            status: decision.status,
            decidedBy: decision.decidedBy,
            decisionReason: decision.decisionReason ?? null,
            decidedAt: decision.decidedAt,
          },
        });
        return {
          id: row.id,
          venueId: row.venueId,
          incidentId: row.incidentId,
          agentRunId: row.agentRunId,
          proposalType: row.proposalType as ProposalType,
          payload: row.payloadJson as Record<string, unknown>,
          status: row.status as ProposalStatus,
          expiresAt: row.expiresAt,
          decidedBy: row.decidedBy,
          decisionReason: row.decisionReason,
          decidedAt: row.decidedAt,
          createdAt: row.createdAt,
        };
      },
    },

    agentRuns: {
      async create(run, ctx?: RepositoryContext): Promise<AgentRun> {
        const row = await db(prisma, ctx).agentRun.create({
          data: {
            id: run.id,
            venueId: run.venueId,
            incidentId: run.incidentId ?? null,
            graphName: run.graphName,
            model: run.model,
            promptVersion: run.promptVersion,
            inputsJson: run.inputs as Prisma.InputJsonValue,
          },
        });
        return {
          id: row.id,
          venueId: row.venueId,
          incidentId: row.incidentId,
          graphName: row.graphName,
          model: row.model,
          promptVersion: row.promptVersion,
          inputs: row.inputsJson as Record<string, unknown>,
          outputs: row.outputsJson as Record<string, unknown> | null,
          approvalOutcome: row.approvalOutcome,
          error: row.error,
          createdAt: row.createdAt,
          completedAt: row.completedAt,
        };
      },

      async complete(venueId, runId, update, ctx?: RepositoryContext) {
        const existing = await db(prisma, ctx).agentRun.findFirst({
          where: { id: runId, venueId },
        });
        if (!existing) {
          throw new Error("AgentRun not found in venue");
        }
        const row = await db(prisma, ctx).agentRun.update({
          where: { id: existing.id },
          data: {
            outputsJson: (update.outputs ?? undefined) as
              | Prisma.InputJsonValue
              | undefined,
            approvalOutcome: update.approvalOutcome ?? undefined,
            error: update.error ?? undefined,
            completedAt: update.completedAt,
          },
        });
        return {
          id: row.id,
          venueId: row.venueId,
          incidentId: row.incidentId,
          graphName: row.graphName,
          model: row.model,
          promptVersion: row.promptVersion,
          inputs: row.inputsJson as Record<string, unknown>,
          outputs: row.outputsJson as Record<string, unknown> | null,
          approvalOutcome: row.approvalOutcome,
          error: row.error,
          createdAt: row.createdAt,
          completedAt: row.completedAt,
        };
      },

      async listByIncident(
        venueId: string,
        incidentId: string,
        ctx?: RepositoryContext
      ) {
        const rows = await db(prisma, ctx).agentRun.findMany({
          where: { venueId, incidentId },
          orderBy: { createdAt: "desc" },
        });
        return rows.map((row) => ({
          id: row.id,
          venueId: row.venueId,
          incidentId: row.incidentId,
          graphName: row.graphName,
          model: row.model,
          promptVersion: row.promptVersion,
          inputs: row.inputsJson as Record<string, unknown>,
          outputs: row.outputsJson as Record<string, unknown> | null,
          approvalOutcome: row.approvalOutcome,
          error: row.error,
          createdAt: row.createdAt,
          completedAt: row.completedAt,
        }));
      },
    },

    audit: {
      async appendEvent(event, ctx?: RepositoryContext): Promise<IncidentEvent> {
        const row = await db(prisma, ctx).incidentEvent.create({
          data: {
            id: event.id,
            venueId: event.venueId,
            incidentId: event.incidentId ?? null,
            eventType: event.eventType,
            actorType: event.actorType,
            actorId: event.actorId,
            payloadJson: event.payload as Prisma.InputJsonValue,
          },
        });
        return {
          id: row.id,
          venueId: row.venueId,
          incidentId: row.incidentId,
          seq: Number(row.seq),
          eventType: row.eventType,
          actorType: row.actorType as ActorRole,
          actorId: row.actorId,
          payload: row.payloadJson as Record<string, unknown>,
          createdAt: row.createdAt,
        };
      },

      async listByIncident(
        venueId: string,
        incidentId: string,
        ctx?: RepositoryContext
      ) {
        const rows = await db(prisma, ctx).incidentEvent.findMany({
          where: { venueId, incidentId },
          orderBy: [{ createdAt: "asc" }, { seq: "asc" }],
        });
        return rows.map((row) => ({
          id: row.id,
          venueId: row.venueId,
          incidentId: row.incidentId,
          seq: Number(row.seq),
          eventType: row.eventType,
          actorType: row.actorType as ActorRole,
          actorId: row.actorId,
          payload: row.payloadJson as Record<string, unknown>,
          createdAt: row.createdAt,
        }));
      },

      async listByVenue(venueId: string, ctx?: RepositoryContext) {
        const rows = await db(prisma, ctx).incidentEvent.findMany({
          where: { venueId },
          orderBy: [{ createdAt: "asc" }, { seq: "asc" }],
        });
        return rows.map((row) => ({
          id: row.id,
          venueId: row.venueId,
          incidentId: row.incidentId,
          seq: Number(row.seq),
          eventType: row.eventType,
          actorType: row.actorType as ActorRole,
          actorId: row.actorId,
          payload: row.payloadJson as Record<string, unknown>,
          createdAt: row.createdAt,
        }));
      },
    },
  };
}
