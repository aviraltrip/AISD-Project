import crypto from "crypto";
import {
  GuestNotFoundError,
  IncidentNotActiveError,
  IncidentNotFoundError,
  ValidationError,
} from "@/domain/errors";
import { validateDistressSignalInput } from "@/domain/signalValidation";
import { classifyByRules } from "@/domain/triageRules";
import {
  Actor,
  DistressSignal,
  Incident,
  IncidentType,
  LIMITS,
} from "@/domain/types";
import { enforceScope, normalizeIdempotencyKey } from "@/guards/scopeGuard";
import { Repositories } from "@/ports/repositories";

export class IncidentService {
  constructor(private readonly repos: Repositories) {}

  async submitDistressSignal(
    actor: Actor,
    input: {
      venueId: string;
      guestId: string;
      type: string;
      rawText?: string | null;
      audioRef?: string | null;
      audioDurationSec?: number | null;
      audioByteLength?: number | null;
      idempotencyKey?: string | null;
    }
  ): Promise<{ signal: DistressSignal; created: boolean }> {
    await enforceScope(
      actor,
      {
        allowedRoles: ["GUEST", "STAFF"],
        venueId: input.venueId,
        guestId: input.guestId,
      },
      this.repos
    );

    const validated = validateDistressSignalInput({
      type: input.type,
      rawText: input.rawText,
      audioRef: input.audioRef,
      audioDurationSec: input.audioDurationSec,
      audioByteLength: input.audioByteLength,
    });

    const idempotencyKey = normalizeIdempotencyKey(input.idempotencyKey);
    const provisional = classifyByRules(validated.type, validated.rawText);

    return this.repos.uow.runInTransaction(async (ctx) => {
      const existing = await this.repos.signals.findByIdempotencyKey(
        input.venueId,
        idempotencyKey,
        ctx
      );
      if (existing) {
        return { signal: existing, created: false };
      }

      const guest = await this.repos.guests.findById(
        input.venueId,
        input.guestId,
        ctx
      );
      if (!guest) {
        throw new GuestNotFoundError(`Guest '${input.guestId}' not found`);
      }

      const activeIncident = await this.repos.incidents.findActiveByVenue(
        input.venueId,
        ctx
      );

      const { signal, created } = await this.repos.signals.create(
        {
          id: `sig-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: activeIncident?.id ?? null,
          guestId: input.guestId,
          type: validated.type,
          rawText: validated.rawText,
          audioRef: validated.audioRef,
          audioDurationSec: validated.audioDurationSec,
          language: provisional.language,
          triageStatus: "PENDING",
          severity: provisional.severity,
          provisionalSeverity: provisional.severity,
          category: provisional.category,
          provisionalCategory: provisional.category,
          idempotencyKey,
        },
        ctx
      );

      if (!created) {
        return { signal, created: false };
      }

      if (guest.status === "CHECKED_IN" || guest.status === "SAFE") {
        await this.repos.guests.updateStatus(
          input.venueId,
          guest.id,
          "NEEDS_HELP",
          ctx
        );
        await this.repos.audit.appendEvent(
          {
            id: `evt-${crypto.randomUUID()}`,
            venueId: input.venueId,
            incidentId: activeIncident?.id ?? null,
            eventType: "GUEST_STATUS_CHANGED",
            actorType: actor.role,
            actorId: actor.id,
            payload: {
              guestId: guest.id,
              previousStatus: guest.status,
              nextStatus: "NEEDS_HELP",
            },
          },
          ctx
        );
      }

      await this.repos.audit.appendEvent(
        {
          id: `evt-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: activeIncident?.id ?? null,
          eventType: "SIGNAL_SUBMITTED",
          actorType: actor.role,
          actorId: actor.id,
          payload: {
            signalId: signal.id,
            guestId: guest.id,
            type: signal.type,
            provisionalSeverity: signal.provisionalSeverity,
            provisionalCategory: signal.provisionalCategory,
          },
        },
        ctx
      );

      return { signal, created: true };
    });
  }

  async raiseAlarm(
    actor: Actor,
    input: {
      venueId: string;
      type: IncidentType;
      severity: number;
    }
  ): Promise<{ incident: Incident; created: boolean }> {
    await enforceScope(
      actor,
      { allowedRoles: ["STAFF"], venueId: input.venueId },
      this.repos
    );

    if (
      typeof input.severity !== "number" ||
      !Number.isInteger(input.severity) ||
      input.severity < LIMITS.MIN_SEVERITY ||
      input.severity > LIMITS.MAX_SEVERITY
    ) {
      throw new ValidationError(
        `Incident severity must be an integer between ${LIMITS.MIN_SEVERITY} and ${LIMITS.MAX_SEVERITY}`
      );
    }

    return this.repos.uow.runInTransaction(async (ctx) => {
      const { incident, created } = await this.repos.incidents.createActive(
        {
          id: `inc-${crypto.randomUUID()}`,
          venueId: input.venueId,
          type: input.type,
          severity: input.severity,
          raisedBy: actor.id,
        },
        ctx
      );

      if (created) {
        await this.repos.audit.appendEvent(
          {
            id: `evt-${crypto.randomUUID()}`,
            venueId: input.venueId,
            incidentId: incident.id,
            eventType: "INCIDENT_RAISED",
            actorType: actor.role,
            actorId: actor.id,
            payload: {
              incidentId: incident.id,
              type: incident.type,
              severity: incident.severity,
            },
          },
          ctx
        );
      }

      return { incident, created };
    });
  }

  async escalateIncident(
    actor: Actor,
    input: {
      venueId: string;
      incidentId: string;
      severity: number;
    }
  ): Promise<Incident> {
    await enforceScope(
      actor,
      { allowedRoles: ["STAFF"], venueId: input.venueId, incidentId: input.incidentId },
      this.repos
    );

    if (
      typeof input.severity !== "number" ||
      !Number.isInteger(input.severity) ||
      input.severity < LIMITS.MIN_SEVERITY ||
      input.severity > LIMITS.MAX_SEVERITY
    ) {
      throw new ValidationError(
        `Incident severity must be an integer between ${LIMITS.MIN_SEVERITY} and ${LIMITS.MAX_SEVERITY}`
      );
    }

    return this.repos.uow.runInTransaction(async (ctx) => {
      const existing = await this.repos.incidents.findById(
        input.venueId,
        input.incidentId,
        ctx
      );
      if (!existing) {
        throw new IncidentNotFoundError(`Incident '${input.incidentId}' not found`);
      }
      if (existing.status !== "ACTIVE") {
        throw new IncidentNotActiveError("Cannot escalate a closed incident");
      }

      const updated = await this.repos.incidents.updateSeverity(
        input.venueId,
        existing.id,
        input.severity,
        ctx
      );

      await this.repos.audit.appendEvent(
        {
          id: `evt-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: updated.id,
          eventType: "INCIDENT_ESCALATED",
          actorType: actor.role,
          actorId: actor.id,
          payload: {
            previousSeverity: existing.severity,
            nextSeverity: updated.severity,
          },
        },
        ctx
      );

      return updated;
    });
  }

  async closeIncident(
    actor: Actor,
    input: { venueId: string; incidentId: string }
  ): Promise<Incident> {
    await enforceScope(
      actor,
      { allowedRoles: ["STAFF"], venueId: input.venueId, incidentId: input.incidentId },
      this.repos
    );

    return this.repos.uow.runInTransaction(async (ctx) => {
      const existing = await this.repos.incidents.findById(
        input.venueId,
        input.incidentId,
        ctx
      );
      if (!existing) {
        throw new IncidentNotFoundError(`Incident '${input.incidentId}' not found`);
      }
      if (existing.status !== "ACTIVE") {
        throw new IncidentNotActiveError("Incident is already closed");
      }

      const closed = await this.repos.incidents.close(
        input.venueId,
        existing.id,
        new Date(),
        ctx
      );

      await this.repos.audit.appendEvent(
        {
          id: `evt-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: closed.id,
          eventType: "INCIDENT_CLOSED",
          actorType: actor.role,
          actorId: actor.id,
          payload: { incidentId: closed.id },
        },
        ctx
      );

      return closed;
    });
  }

  async listSignals(
    actor: Actor,
    venueId: string,
    incidentId?: string | null
  ): Promise<DistressSignal[]> {
    await enforceScope(
      actor,
      { allowedRoles: ["STAFF", "SYSTEM"], venueId },
      this.repos
    );
    return this.repos.signals.listByVenue(venueId, incidentId);
  }
}
