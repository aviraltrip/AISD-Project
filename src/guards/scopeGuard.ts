import crypto from "crypto";
import { ScopeViolationError } from "@/domain/errors";
import { Actor, ActorRole } from "@/domain/types";
import { Repositories } from "@/ports/repositories";
import { verifyActorToken } from "./tokenAuth";

export interface ScopeRequirement {
  allowedRoles: ActorRole[];
  venueId: string;
  incidentId?: string;
  guestId?: string;
}

export async function enforceScope(
  actor: Actor,
  requirement: ScopeRequirement,
  repos: Repositories
): Promise<void> {
  if (!requirement.allowedRoles.includes(actor.role)) {
    throw new ScopeViolationError(
      `Role '${actor.role}' is not permitted for this operation`
    );
  }

  if (actor.venueId !== requirement.venueId) {
    throw new ScopeViolationError(
      `Actor venue '${actor.venueId}' does not match target venue '${requirement.venueId}'`
    );
  }

  if (actor.role === "GUEST") {
    const actorGuestId = actor.guestId ?? actor.id;
    const guest = await repos.guests.findById(actor.venueId, actorGuestId);
    if (!guest || guest.status === "REMOVED") {
      throw new ScopeViolationError("Guest session is no longer active");
    }
    if (requirement.guestId && requirement.guestId !== actorGuestId) {
      throw new ScopeViolationError("Guest cannot access or modify another guest");
    }
  }

  if (actor.role === "RESPONDER" && requirement.incidentId) {
    if (actor.incidentId !== requirement.incidentId) {
      throw new ScopeViolationError(
        "Responder token is not scoped to this incident"
      );
    }
  }
}

export async function resolveAndAuthorize(
  token: string | null | undefined,
  requirement: ScopeRequirement,
  repos: Repositories,
  nowMs = Date.now()
): Promise<Actor> {
  const actor = verifyActorToken(token, nowMs);
  await enforceScope(actor, requirement, repos);
  return actor;
}

export function normalizeIdempotencyKey(rawKey?: string | null): string {
  if (typeof rawKey === "string" && rawKey.trim().length > 0) {
    return rawKey.trim();
  }
  return `srv-${crypto.randomUUID()}`;
}
