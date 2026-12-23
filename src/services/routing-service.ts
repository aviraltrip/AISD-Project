import crypto from "node:crypto";
import {
  GuestNotFoundError,
  IncidentNotActiveError,
  IncidentNotFoundError,
  InvalidHazardError,
  NoSafeRouteError,
} from "@/domain/errors";
import { validateHazardPeriod } from "@/domain/hazard-rules";
import { computeEvacuationRoute } from "@/domain/routing";
import type { Actor, Hazard, HazardTargetType, RoutePlan } from "@/domain/types";
import { enforceScope } from "@/guards";
import type { Repositories } from "@/ports/repositories";

/**
 * FR-06 (Hazard management & route versioning) & FR-07 (Pure hazard-aware evacuation routing).
 */
export class RoutingService {
  constructor(private readonly repos: Repositories) {}

  async addHazard(params: {
    actor: Actor;
    venueId: string;
    incidentId: string;
    targetType: HazardTargetType;
    targetId: string;
    hazardType: string;
    description?: string | null;
    startsAt?: Date;
    endsAt?: Date | null;
  }): Promise<{ hazard: Hazard; routeVersion: number; recomputedPlans: RoutePlan[] }> {
    await enforceScope({
      actor: params.actor,
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId: params.venueId,
      repos: this.repos,
      incidentId: params.incidentId,
    });

    const incident = await this.repos.incidents.findById(params.venueId, params.incidentId);
    if (!incident) throw new IncidentNotFoundError(`Incident '${params.incidentId}' not found`);
    if (incident.status !== "ACTIVE") {
      throw new IncidentNotActiveError("Cannot add hazard to a CLOSED incident");
    }

    const startsAt = params.startsAt ?? new Date();
    const endsAt = params.endsAt ?? null;
    validateHazardPeriod(startsAt, endsAt);

    const { nodes, edges } = await this.repos.graph.getVenueGraph(params.venueId);
    const targetExists =
      params.targetType === "NODE"
        ? nodes.some((n) => n.id === params.targetId || n.code === params.targetId)
        : edges.some((e) => e.id === params.targetId);

    if (!targetExists) {
      throw new InvalidHazardError(
        `Hazard target '${params.targetId}' (${params.targetType}) not found in venue '${params.venueId}'`,
      );
    }

    const resolvedTargetId =
      params.targetType === "NODE"
        ? nodes.find((n) => n.id === params.targetId || n.code === params.targetId)!.id
        : params.targetId;

    const now = new Date();
    return this.repos.withTransaction(async (tx) => {
      const hazard = await tx.hazards.create({
        id: `HAZ-${crypto.randomUUID().slice(0, 8)}`,
        venueId: params.venueId,
        incidentId: params.incidentId,
        targetType: params.targetType,
        targetId: resolvedTargetId,
        hazardType: params.hazardType,
        description: params.description ?? null,
        startsAt,
        endsAt,
        clearedAt: null,
        createdBy: params.actor.id,
        createdAt: now,
      });

      const routeVersion = await tx.incidents.incrementRouteVersion(params.venueId, params.incidentId);
      await tx.audit.append({
        id: `EVT-${crypto.randomUUID()}`,
        venueId: params.venueId,
        incidentId: params.incidentId,
        eventType: "HAZARD_CREATED",
        actorType: params.actor.role,
        actorId: params.actor.id,
        payloadJson: { hazardId: hazard.id, targetType: hazard.targetType, targetId: hazard.targetId, routeVersion },
        createdAt: now,
      });

      const recomputedPlans = await this.recomputeAllGuestRoutesTx(tx, params.venueId, params.incidentId, routeVersion, now);
      return { hazard, routeVersion, recomputedPlans };
    });
  }

  async clearHazard(params: {
    actor: Actor;
    venueId: string;
    incidentId: string;
    hazardId: string;
  }): Promise<{ hazard: Hazard; routeVersion: number; recomputedPlans: RoutePlan[] }> {
    await enforceScope({
      actor: params.actor,
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId: params.venueId,
      repos: this.repos,
      incidentId: params.incidentId,
    });

    const incident = await this.repos.incidents.findById(params.venueId, params.incidentId);
    if (!incident) throw new IncidentNotFoundError(`Incident '${params.incidentId}' not found`);
    if (incident.status !== "ACTIVE") {
      throw new IncidentNotActiveError("Cannot clear hazard on a CLOSED incident");
    }

    const now = new Date();
    return this.repos.withTransaction(async (tx) => {
      const cleared = await tx.hazards.clear(params.venueId, params.hazardId, now);
      if (!cleared) throw new InvalidHazardError(`Hazard '${params.hazardId}' not found`);

      const routeVersion = await tx.incidents.incrementRouteVersion(params.venueId, params.incidentId);
      await tx.audit.append({
        id: `EVT-${crypto.randomUUID()}`,
        venueId: params.venueId,
        incidentId: params.incidentId,
        eventType: "HAZARD_CLEARED",
        actorType: params.actor.role,
        actorId: params.actor.id,
        payloadJson: { hazardId: cleared.id, routeVersion },
        createdAt: now,
      });

      const recomputedPlans = await this.recomputeAllGuestRoutesTx(tx, params.venueId, params.incidentId, routeVersion, now);
      return { hazard: cleared, routeVersion, recomputedPlans };
    });
  }

  async getOrComputeGuestRoute(params: {
    actor: Actor;
    venueId: string;
    incidentId: string;
    guestId: string;
  }): Promise<RoutePlan> {
    await enforceScope({
      actor: params.actor,
      allowedRoles: ["GUEST", "STAFF", "SYSTEM"],
      venueId: params.venueId,
      repos: this.repos,
      incidentId: params.incidentId,
      guestId: params.guestId,
    });

    const incident = await this.repos.incidents.findById(params.venueId, params.incidentId);
    if (!incident) throw new IncidentNotFoundError(`Incident '${params.incidentId}' not found`);
    if (incident.status !== "ACTIVE") {
      throw new IncidentNotActiveError("Cannot compute route for a CLOSED incident");
    }

    const guest = await this.repos.guests.findById(params.venueId, params.guestId);
    if (!guest) throw new GuestNotFoundError(`Guest '${params.guestId}' not found`);

    // RR-92 / EP-7N: Return stored plan if hazard/route version unchanged
    const existing = await this.repos.routePlans.getLatestForGuest(
      params.venueId,
      params.incidentId,
      params.guestId,
    );
    if (existing && existing.version === incident.routeVersion) {
      if (existing.status === "NO_SAFE_ROUTE") {
        throw new NoSafeRouteError("No safe evacuation route available");
      }
      return existing;
    }

    const now = new Date();
    const { nodes, edges } = await this.repos.graph.getVenueGraph(params.venueId);
    const hazards = await this.repos.hazards.listByIncident(params.venueId, params.incidentId);

    try {
      const result = computeEvacuationRoute({
        nodes,
        edges,
        hazards,
        originCode: guest.roomCode,
        mobilityFlag: guest.mobilityFlag,
        incidentType: incident.type,
        now,
      });

      return this.repos.routePlans.upsert({
        id: `RP-${crypto.randomUUID().slice(0, 8)}`,
        venueId: params.venueId,
        incidentId: params.incidentId,
        guestId: params.guestId,
        version: incident.routeVersion,
        pathJson: result.path,
        totalCost: result.totalCost,
        status: "SAFE",
        computedAt: now,
      });
    } catch (err) {
      if (err instanceof NoSafeRouteError) {
        await this.repos.routePlans.upsert({
          id: `RP-${crypto.randomUUID().slice(0, 8)}`,
          venueId: params.venueId,
          incidentId: params.incidentId,
          guestId: params.guestId,
          version: incident.routeVersion,
          pathJson: [],
          totalCost: null,
          status: "NO_SAFE_ROUTE",
          computedAt: now,
        });
      }
      throw err;
    }
  }

  private async recomputeAllGuestRoutesTx(
    tx: Repositories,
    venueId: string,
    incidentId: string,
    routeVersion: number,
    now: Date,
  ): Promise<RoutePlan[]> {
    const [incident, graph, hazards, guests] = await Promise.all([
      tx.incidents.findById(venueId, incidentId),
      tx.graph.getVenueGraph(venueId),
      tx.hazards.listByIncident(venueId, incidentId),
      tx.guests.listByVenue(venueId),
    ]);
    if (!incident) return [];
    const { nodes, edges } = graph;

    const plans = await Promise.all(
      guests
        .filter((guest) => guest.status !== "REMOVED")
        .map(async (guest) => {
          try {
            const res = computeEvacuationRoute({
              nodes,
              edges,
              hazards,
              originCode: guest.roomCode,
              mobilityFlag: guest.mobilityFlag,
              incidentType: incident.type,
              now,
            });
            return await tx.routePlans.upsert({
              id: `RP-${crypto.randomUUID().slice(0, 8)}`,
              venueId,
              incidentId,
              guestId: guest.id,
              version: routeVersion,
              pathJson: res.path,
              totalCost: res.totalCost,
              status: "SAFE",
              computedAt: now,
            });
          } catch (err) {
            if (err instanceof NoSafeRouteError) {
              return await tx.routePlans.upsert({
                id: `RP-${crypto.randomUUID().slice(0, 8)}`,
                venueId,
                incidentId,
                guestId: guest.id,
                version: routeVersion,
                pathJson: [],
                totalCost: null,
                status: "NO_SAFE_ROUTE",
                computedAt: now,
              });
            }
            throw err;
          }
        }),
    );
    return plans;
  }
}
