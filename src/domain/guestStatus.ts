import { InvalidStatusTransitionError } from "./errors";
import { GuestStatus } from "./types";

const ALLOWED_TRANSITIONS: Record<GuestStatus, GuestStatus[]> = {
  CHECKED_IN: ["NEEDS_HELP", "EVACUATING", "SAFE", "REMOVED"],
  NEEDS_HELP: ["EVACUATING", "SAFE", "REMOVED"],
  EVACUATING: ["SAFE", "NEEDS_HELP", "REMOVED"],
  SAFE: ["NEEDS_HELP", "EVACUATING", "REMOVED"],
  REMOVED: [],
};

export interface StatusTransitionOutcome {
  changed: boolean;
  nextStatus: GuestStatus;
}

export function validateGuestStatusTransition(
  currentStatus: GuestStatus,
  targetStatus: GuestStatus
): StatusTransitionOutcome {
  if (currentStatus === "REMOVED") {
    throw new InvalidStatusTransitionError(
      `Cannot transition guest from terminal status REMOVED to ${targetStatus}`
    );
  }

  if (currentStatus === targetStatus) {
    return {
      changed: false,
      nextStatus: currentStatus,
    };
  }

  const allowed = ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed.includes(targetStatus)) {
    throw new InvalidStatusTransitionError(
      `Invalid guest status transition from ${currentStatus} to ${targetStatus}`
    );
  }

  return {
    changed: true,
    nextStatus: targetStatus,
  };
}
