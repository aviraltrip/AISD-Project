import crypto from "node:crypto";
import { ScopeViolationError } from "@/domain/errors";
import type { Actor, ActorRole } from "@/domain/types";
import type { Repositories } from "@/ports/repositories";
import { verifyActorToken } from "./token-auth";

/**
 * FR-10 / ADR-004: Enforce role, venue, guest-session, and responder-incident boundaries
 * before any service call executes.
 */
export async function enforceScope(params: {
  actor: Actor;
  allowedRoles: readonly ActorRole[];
  venueId: string;
  repos: Repositories;
  incidentId?: string | null;
  guestId?: string | null;
}): Promise<void> {
  const { actor, allowedRoles, venueId, repos, incidentId, guestId } = params;

  if (!allowedRoles.includes(actor.role)) {
    throw new ScopeViolationError(`Role '${actor.role}' is not permitted for this operation`);
  }

  if (actor.venueId !== venueId) {
    throw new ScopeViolationError(
      `Actor venue '${actor.venueId}' does not match target venue '${venueId}'`,
    );
  }

  if (actor.role === "GUEST") {
    const actorGuestId = actor.guestId ?? actor.id;
    const guest = await repos.guests.findById(actor.venueId, actorGuestId);
    if (!guest || guest.status === "REMOVED") {
      throw new ScopeViolationError("Guest session is no longer active");
    }
    if (guestId && guestId !== actorGuestId) {
      throw new ScopeViolationError("Guest cannot access or modify another guest");
    }
  }

  if (actor.role === "RESPONDER" && incidentId && actor.incidentId !== incidentId) {
    throw new ScopeViolationError("Responder token is not scoped to this incident");
  }
}

export async function resolveAndAuthorize(params: {
  token: string | null | undefined;
  allowedRoles: readonly ActorRole[];
  venueId: string;
  repos: Repositories;
  incidentId?: string | null;
  guestId?: string | null;
  nowMs?: number;
}): Promise<Actor> {
  const actor = verifyActorToken(params.token, { nowMs: params.nowMs });
  await enforceScope({
    actor,
    allowedRoles: params.allowedRoles,
    venueId: params.venueId,
    repos: params.repos,
    incidentId: params.incidentId,
    guestId: params.guestId,
  });
  return actor;
}

export function normalizeIdempotencyKey(rawKey: string | null | undefined): string {
  if (typeof rawKey === "string" && rawKey.trim().length > 0) {
    return rawKey.trim();
  }
  return `srv-${crypto.randomUUID()}`;
}
