import { InvalidStatusTransitionError } from "./errors";
import { DispatchStatus, LIMITS, VenuePolicy } from "./types";

export function buildDispatchKey(
  incidentId: string,
  responderType: string,
  channel: string
): string {
  return `${incidentId}:${responderType.toUpperCase()}:${channel.toUpperCase()}`;
}

export function isValidE164Phone(contact: string): boolean {
  return /^\+[1-9]\d{6,14}$/.test(contact.trim());
}

export interface PlannedDispatch {
  responderType: string;
  channel: string;
  contact: string;
  dispatchKey: string;
}

export function selectDispatchesFromPolicy(
  incidentId: string,
  severity: number,
  policy: VenuePolicy
): PlannedDispatch[] {
  const threshold = policy.dispatchThreshold ?? LIMITS.DEFAULT_DISPATCH_SEVERITY_THRESHOLD;
  if (severity < threshold) {
    return [];
  }

  const channels = policy.channels.length > 0 ? policy.channels : ["SMS"];
  const planned: PlannedDispatch[] = [];

  for (const responderType of policy.responderTypes) {
    const contact = policy.responderContacts[responderType] ?? "";
    for (const channel of channels) {
      planned.push({
        responderType,
        channel,
        contact,
        dispatchKey: buildDispatchKey(incidentId, responderType, channel),
      });
    }
  }

  return planned;
}

const ALLOWED_DISPATCH_TRANSITIONS: Record<DispatchStatus, DispatchStatus[]> = {
  QUEUED: ["SENT", "FAILED"],
  SENT: ["ACKED", "FAILED"],
  ACKED: [],
  FAILED: [],
};

export function validateDispatchStatusTransition(
  current: DispatchStatus,
  next: DispatchStatus
): void {
  if (current === next) {
    return;
  }
  const allowed = ALLOWED_DISPATCH_TRANSITIONS[current];
  if (!allowed.includes(next)) {
    throw new InvalidStatusTransitionError(
      `Invalid dispatch order transition from ${current} to ${next}`
    );
  }
}
