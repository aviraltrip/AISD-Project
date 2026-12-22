import { InvalidHazardError } from "./errors";
import type { Hazard } from "./types";

/**
 * FR-06 / BV-46..51: Validate hazard active period [startsAt, endsAt).
 */
export function validateHazardPeriod(startsAt: Date, endsAt: Date | null): void {
  if (Number.isNaN(startsAt.getTime())) {
    throw new InvalidHazardError("Hazard startsAt must be a valid timestamp");
  }
  if (endsAt !== null) {
    if (Number.isNaN(endsAt.getTime())) {
      throw new InvalidHazardError("Hazard endsAt must be a valid timestamp");
    }
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new InvalidHazardError("Hazard endsAt must be strictly after startsAt");
    }
  }
}

/**
 * FR-06 / BV-46..49: Active period is [startsAt, endsAt) when not cleared.
 */
export function isHazardActiveAt(hazard: Hazard, at: Date): boolean {
  if (hazard.clearedAt !== null) return false;
  const t = at.getTime();
  if (t < hazard.startsAt.getTime()) return false;
  if (hazard.endsAt !== null && t >= hazard.endsAt.getTime()) return false;
  return true;
}
