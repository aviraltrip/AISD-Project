import crypto from "crypto";
import {
  IncidentNotActiveError,
  IncidentNotFoundError,
  NoSafeRouteError,
  ScopeViolationError,
  ValidationError,
} from "@/domain/errors";
import { validateHazardPeriod } from "@/domain/hazardRules";
import { computeEvacuationRoute } from "@/domain/routing";
import {
  Actor,
  Hazard,
  HazardTargetType,
  Incident,
  IncidentType,
  RoutePlan,
} from "@/domain/types";
import { enforceScope } from "@/guards/scopeGuard";
import { Repositories, RepositoryContext } from "@/ports/repositories";

export class RoutingService {
  constructor(private readonly repos: Repositories) {}

  async createHazard(
    actor: Actor,
    input: {
      venueId: string;
      incidentId: string;
      targetType: HazardTargetType;
      targetId: string;
      hazardType: IncidentType;
      description?: string | null;
      startsAt?: Date;
      endsAt?: Date | null;
    }
  ): Promise<{ hazard: Hazard; routeVersion: number }> {
    await enforceScope(
      actor,
      {
        allowedRoles: ["STAFF", "POLICY", "SYSTEM"],
        venueId: input.venueId,
        incidentId: input.incidentId,
      },
      this.repos
    );

    const startsAt = input.startsAt ?? new Date();
    validateHazardPeriod(startsAt, input.endsAt);

    return this.repos.uow.runInTransaction(async (ctx) => {
      const incident = await this.repos.incidents.findById(
        input.venueId,
        input.incidentId,
        ctx
      );
      if (!incident) {
        throw new IncidentNotFoundError(`Incident '${input.incidentId}' not found`);
      }
      if (incident.status !== "ACTIVE") {
        throw new IncidentNotActiveError("Cannot add hazard to closed incident");
      }

      if (input.targetType === "NODE") {
        const node = await this.repos.graph.findNodeById(
          input.venueId,
          input.targetId,
          ctx
        );
        if (!node) {
          throw new ScopeViolationError(
            `Hazard target node '${input.targetId}' not found in venue '${input.venueId}'`
          );
        }
      } else {
        const edge = await this.repos.graph.findEdgeById(
          input.venueId,
          input.targetId,
          ctx
        );
        if (!edge) {
          throw new ScopeViolationError(
            `Hazard target edge '${input.targetId}' not found in venue '${input.venueId}'`
          );
        }
      }

      const hazard = await this.repos.hazards.create(
        {
          id: `haz-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: incident.id,
          targetType: input.targetType,
          targetId: input.targetId,
          hazardType: input.hazardType,
          description: input.description ?? null,
          startsAt,
          endsAt: input.endsAt ?? null,
          createdBy: actor.id,
        },
        ctx
      );

      const updatedIncident = await this.repos.incidents.incrementRouteVersion(
        input.venueId,
        incident.id,
        ctx
      );

      await this.recomputeAllGuestRoutes(updatedIncident, ctx);

      await this.repos.audit.appendEvent(
        {
          id: `evt-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: incident.id,
          eventType: "HAZARD_CREATED",
          actorType: actor.role,
          actorId: actor.id,
          payload: {
            hazardId: hazard.id,
            targetType: hazard.targetType,
            targetId: hazard.targetId,
            routeVersion: updatedIncident.routeVersion,
          },
        },
        ctx
      );

      return { hazard, routeVersion: updatedIncident.routeVersion };
    });
  }

  async clearHazard(
    actor: Actor,
    input: { venueId: string; incidentId: string; hazardId: string }
  ): Promise<{ hazard: Hazard; routeVersion: number }> {
    await enforceScope(
      actor,
      {
        allowedRoles: ["STAFF"],
        venueId: input.venueId,
        incidentId: input.incidentId,
      },
      this.repos
    );

    return this.repos.uow.runInTransaction(async (ctx) => {
      const incident = await this.repos.incidents.findById(
        input.venueId,
        input.incidentId,
        ctx
      );
      if (!incident) {
        throw new IncidentNotFoundError(`Incident '${input.incidentId}' not found`);
      }
      if (incident.status !== "ACTIVE") {
        throw new IncidentNotActiveError("Cannot clear hazard on closed incident");
      }

      const existing = await this.repos.hazards.findById(
        input.venueId,
        input.hazardId,
        ctx
      );
      if (!existing || existing.incidentId !== incident.id) {
        throw new ValidationError(`Hazard '${input.hazardId}' not found`);
      }

      const cleared = await this.repos.hazards.clear(
        input.venueId,
        existing.id,
        new Date(),
        ctx
      );

      const updatedIncident = await this.repos.incidents.incrementRouteVersion(
        input.venueId,
        incident.id,
        ctx
      );

      await this.recomputeAllGuestRoutes(updatedIncident, ctx);

      await this.repos.audit.appendEvent(
        {
          id: `evt-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: incident.id,
          eventType: "HAZARD_CLEARED",
          actorType: actor.role,
          actorId: actor.id,
          payload: {
            hazardId: cleared.id,
            routeVersion: updatedIncident.routeVersion,
          },
        },
        ctx
      );

      return { hazard: cleared, routeVersion: updatedIncident.routeVersion };
    });
  }

  async getRouteForGuest(
    actor: Actor,
    input: { venueId: string; incidentId: string; guestId: string }
  ): Promise<RoutePlan> {
    await enforceScope(
      actor,
      {
        allowedRoles: ["GUEST", "STAFF", "SYSTEM"],
        venueId: input.venueId,
        incidentId: input.incidentId,
        guestId: input.guestId,
      },
      this.repos
    );

    const incident = await this.repos.incidents.findById(
      input.venueId,
      input.incidentId
    );
    if (!incident) {
      throw new IncidentNotFoundError(`Incident '${input.incidentId}' not found`);
    }
    if (incident.status !== "ACTIVE") {
      throw new IncidentNotActiveError("Cannot get route for a closed incident");
    }

    const stored = await this.repos.routePlans.getLatestForGuest(
      input.venueId,
      incident.id,
      input.guestId
    );

    if (stored && stored.version === incident.routeVersion) {
      if (stored.status === "NO_SAFE_ROUTE") {
        throw new NoSafeRouteError(
          `No safe evacuation route for guest '${input.guestId}'`
        );
      }
      return stored;
    }

    const guest = await this.repos.guests.findById(input.venueId, input.guestId);
    if (!guest) {
      throw new ValidationError(`Guest '${input.guestId}' not found`);
    }

    const [{ nodes, edges }, hazards] = await Promise.all([
      this.repos.graph.getVenueGraph(input.venueId),
      this.repos.hazards.listByIncident(input.venueId, incident.id),
    ]);

    try {
      const computed = computeEvacuationRoute({
        nodes,
        edges,
        hazards,
        originCode: guest.roomCode,
        mobilityFlag: guest.mobilityFlag,
        incidentType: incident.type,
      });

      return await this.repos.routePlans.save({
        id: `rp-${crypto.randomUUID()}`,
        venueId: input.venueId,
        incidentId: incident.id,
        guestId: guest.id,
        version: incident.routeVersion,
        path: computed.path,
        totalCost: computed.totalCost,
        status: "SAFE",
      });
    } catch (error) {
      if (error instanceof NoSafeRouteError) {
        await this.repos.routePlans.save({
          id: `rp-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: incident.id,
          guestId: guest.id,
          version: incident.routeVersion,
          path: [],
          totalCost: null,
          status: "NO_SAFE_ROUTE",
        });
      }
      throw error;
    }
  }

  private async recomputeAllGuestRoutes(
    incident: Incident,
    ctx: RepositoryContext
  ): Promise<void> {
    const [guests, { nodes, edges }, hazards] = await Promise.all([
      this.repos.guests.listByVenue(incident.venueId, ctx),
      this.repos.graph.getVenueGraph(incident.venueId, ctx),
      this.repos.hazards.listByIncident(incident.venueId, incident.id, ctx),
    ]);

    const now = new Date();
    for (const guest of guests) {
      if (guest.status === "REMOVED" || guest.status === "SAFE") {
        continue;
      }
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
        await this.repos.routePlans.save(
          {
            id: `rp-${crypto.randomUUID()}`,
            venueId: incident.venueId,
            incidentId: incident.id,
            guestId: guest.id,
            version: incident.routeVersion,
            path: result.path,
            totalCost: result.totalCost,
            status: "SAFE",
          },
          ctx
        );
      } catch (error) {
        if (error instanceof NoSafeRouteError) {
          await this.repos.routePlans.save(
            {
              id: `rp-${crypto.randomUUID()}`,
              venueId: incident.venueId,
              incidentId: incident.id,
              guestId: guest.id,
              version: incident.routeVersion,
              path: [],
              totalCost: null,
              status: "NO_SAFE_ROUTE",
            },
            ctx
          );
        } else {
          throw error;
        }
      }
    }
  }
}
