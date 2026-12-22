import crypto from "node:crypto";
import {
  IncidentNotActiveError,
  IncidentNotFoundError,
  ValidationError,
  VenueNotFoundError,
} from "@/domain/errors";
import type { Actor, Incident, IncidentType } from "@/domain/types";
import { enforceScope } from "@/guards";
import type { Repositories } from "@/ports/repositories";

/**
 * FR-04 (Incident lifecycle: one ACTIVE incident per venue; raise/escalate/close).
 */
export class IncidentService {
  constructor(private readonly repos: Repositories) {}

  async raiseIncident(params: {
    actor: Actor;
    venueId: string;
    type: IncidentType;
    severity: number;
  }): Promise<{ incident: Incident; created: boolean }> {
    await enforceScope({
      actor: params.actor,
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId: params.venueId,
      repos: this.repos,
    });

    const venue = await this.repos.venues.findById(params.venueId);
    if (!venue) throw new VenueNotFoundError(`Venue '${params.venueId}' not found`);

    if (!Number.isInteger(params.severity) || params.severity < 1 || params.severity > 5) {
      throw new ValidationError("Incident severity must be an integer between 1 and 5");
    }

    const now = new Date();
    return this.repos.withTransaction(async (tx) => {
      const existing = await tx.incidents.findActiveByVenue(params.venueId);
      if (existing) {
        return { incident: existing, created: false };
      }
      const incId = `INC-${crypto.randomUUID().slice(0, 8)}`;
      const { incident, created } = await tx.incidents.createActive({
        id: incId,
        venueId: params.venueId,
        type: params.type,
        status: "ACTIVE",
        severity: params.severity,
        raisedBy: params.actor.id,
        routeVersion: 1,
        createdAt: now,
        closedAt: null,
      });

      if (created) {
        await tx.audit.append({
          id: `EVT-${crypto.randomUUID()}`,
          venueId: params.venueId,
          incidentId: incident.id,
          eventType: "INCIDENT_RAISED",
          actorType: params.actor.role,
          actorId: params.actor.id,
          payloadJson: { type: incident.type, severity: incident.severity },
          createdAt: now,
        });
      }
      return { incident, created };
    });
  }

  async escalateIncident(params: {
    actor: Actor;
    venueId: string;
    incidentId: string;
    severity: number;
  }): Promise<Incident> {
    await enforceScope({
      actor: params.actor,
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId: params.venueId,
      repos: this.repos,
      incidentId: params.incidentId,
    });

    if (!Number.isInteger(params.severity) || params.severity < 1 || params.severity > 5) {
      throw new ValidationError("Incident severity must be an integer between 1 and 5");
    }

    const inc = await this.repos.incidents.findById(params.venueId, params.incidentId);
    if (!inc) throw new IncidentNotFoundError(`Incident '${params.incidentId}' not found`);
    if (inc.status !== "ACTIVE") {
      throw new IncidentNotActiveError("Cannot escalate a CLOSED incident");
    }

    const now = new Date();
    return this.repos.withTransaction(async (tx) => {
      const updated = await tx.incidents.updateSeverity(params.venueId, params.incidentId, params.severity);
      if (!updated) throw new IncidentNotFoundError(`Incident '${params.incidentId}' not found`);
      await tx.audit.append({
        id: `EVT-${crypto.randomUUID()}`,
        venueId: params.venueId,
        incidentId: updated.id,
        eventType: "INCIDENT_ESCALATED",
        actorType: params.actor.role,
        actorId: params.actor.id,
        payloadJson: { fromSeverity: inc.severity, toSeverity: params.severity },
        createdAt: now,
      });
      return updated;
    });
  }

  async closeIncident(params: {
    actor: Actor;
    venueId: string;
    incidentId: string;
  }): Promise<Incident> {
    await enforceScope({
      actor: params.actor,
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId: params.venueId,
      repos: this.repos,
      incidentId: params.incidentId,
    });

    const inc = await this.repos.incidents.findById(params.venueId, params.incidentId);
    if (!inc) throw new IncidentNotFoundError(`Incident '${params.incidentId}' not found`);
    if (inc.status !== "ACTIVE") {
      throw new IncidentNotActiveError("Incident is already CLOSED");
    }

    const now = new Date();
    return this.repos.withTransaction(async (tx) => {
      const closed = await tx.incidents.close(params.venueId, params.incidentId, now);
      if (!closed) throw new IncidentNotFoundError(`Incident '${params.incidentId}' not found`);
      await tx.audit.append({
        id: `EVT-${crypto.randomUUID()}`,
        venueId: params.venueId,
        incidentId: closed.id,
        eventType: "INCIDENT_CLOSED",
        actorType: params.actor.role,
        actorId: params.actor.id,
        payloadJson: { closedAt: now.toISOString() },
        createdAt: now,
      });
      return closed;
    });
  }
}
