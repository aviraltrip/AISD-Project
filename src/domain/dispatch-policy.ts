import { InvalidStatusTransitionError, ValidationError } from "./errors";
import type { DispatchStatus, VenuePolicy } from "./types";

export const MAX_DISPATCH_ATTEMPTS = 3;
export const DEFAULT_DISPATCH_THRESHOLD = 4;

/**
 * FR-05 / ADR-002: Deterministic unique dispatch key per incident + responder + channel.
 */
export function buildDispatchKey(
  incidentId: string,
  responderType: string,
  channel: string,
): string {
  return `${incidentId}:${responderType.trim().toLowerCase()}:${channel.trim().toUpperCase()}`;
}

export function selectRespondersForIncident(
  policy: VenuePolicy | null,
  severity: number,
): string[] {
  const threshold = policy?.dispatchThreshold ?? DEFAULT_DISPATCH_THRESHOLD;
  if (severity < threshold) {
    return [];
  }
  return policy?.responderTypes ?? [];
}

export function validateDispatchTransition(
  current: DispatchStatus,
  next: DispatchStatus,
): DispatchStatus {
  const allowed: Record<DispatchStatus, ReadonlySet<DispatchStatus>> = {
    QUEUED: new Set(["QUEUED", "SENT", "FAILED"]),
    SENT: new Set(["SENT", "ACKED", "FAILED"]),
    ACKED: new Set(["ACKED"]),
    FAILED: new Set(["FAILED"]),
  };
  if (!allowed[current].has(next)) {
    throw new InvalidStatusTransitionError(
      `Invalid dispatch status transition: '${current}' -> '${next}'`,
    );
  }
  return next;
}

export function validateResponderContact(contact: string | null | undefined): string {
  const trimmed = (contact ?? "").trim();
  // E.164 phone or valid non-short contact identifier (BV-44 / BV-45)
  if (!/^\+[1-9]\d{7,14}$/.test(trimmed)) {
    throw new ValidationError(`Invalid responder contact format: '${trimmed}'`);
  }
  return trimmed;
}
