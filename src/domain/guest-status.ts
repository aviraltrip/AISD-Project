import { InvalidStatusTransitionError } from "./errors";
import type { GuestStatus } from "./types";

const ALLOWED_TRANSITIONS: Record<GuestStatus, ReadonlySet<GuestStatus>> = {
  CHECKED_IN: new Set(["CHECKED_IN", "NEEDS_HELP", "EVACUATING", "SAFE", "REMOVED"]),
  NEEDS_HELP: new Set(["NEEDS_HELP", "EVACUATING", "SAFE", "REMOVED"]),
  EVACUATING: new Set(["EVACUATING", "NEEDS_HELP", "SAFE", "REMOVED"]),
  SAFE: new Set(["SAFE", "NEEDS_HELP", "EVACUATING", "REMOVED"]),
  REMOVED: new Set(["REMOVED"]),
};

/**
 * FR-08: Deterministic guest status state machine.
 * REMOVED is terminal; valid transitions include CHECKED_IN -> SAFE if policy allows.
 */
export function validateGuestTransition(
  current: GuestStatus,
  next: GuestStatus,
): GuestStatus {
  const allowed = ALLOWED_TRANSITIONS[current];
  if (!allowed || !allowed.has(next)) {
    throw new InvalidStatusTransitionError(
      `Cannot transition guest status from '${current}' to '${next}'`,
    );
  }
  return next;
}
