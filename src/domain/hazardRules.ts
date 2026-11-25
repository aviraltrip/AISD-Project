import { InvalidHazardError } from "./errors";
import { Hazard } from "./types";

export function validateHazardPeriod(startsAt: Date, endsAt?: Date | null): void {
  if (!(startsAt instanceof Date) || Number.isNaN(startsAt.getTime())) {
    throw new InvalidHazardError("Hazard start time must be a valid date");
  }
  if (endsAt !== undefined && endsAt !== null) {
    if (!(endsAt instanceof Date) || Number.isNaN(endsAt.getTime())) {
      throw new InvalidHazardError("Hazard end time must be a valid date");
    }
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new InvalidHazardError("Hazard end time must be strictly after start time");
    }
  }
}

export function isHazardActiveAt(hazard: Hazard, at: Date): boolean {
  if (hazard.clearedAt !== undefined && hazard.clearedAt !== null) {
    if (at.getTime() >= hazard.clearedAt.getTime()) {
      return false;
    }
  }
  const nowMs = at.getTime();
  const startMs = hazard.startsAt.getTime();
  if (nowMs < startMs) {
    return false;
  }
  if (hazard.endsAt !== undefined && hazard.endsAt !== null) {
    return nowMs < hazard.endsAt.getTime();
  }
  return true;
}
