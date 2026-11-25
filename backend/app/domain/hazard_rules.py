from __future__ import annotations

from datetime import datetime

from .errors import InvalidHazardError
from .types import Hazard


def validate_hazard_period(starts_at: datetime, ends_at: datetime | None = None) -> None:
    if not isinstance(starts_at, datetime):
        raise InvalidHazardError("Hazard start time must be a valid datetime")
    if ends_at is not None:
        if not isinstance(ends_at, datetime):
            raise InvalidHazardError("Hazard end time must be a valid datetime")
        if ends_at.timestamp() <= starts_at.timestamp():
            raise InvalidHazardError("Hazard end time must be strictly after start time")


def is_hazard_active_at(hazard: Hazard, at: datetime) -> bool:
    if hazard.cleared_at is not None and at.timestamp() >= hazard.cleared_at.timestamp():
        return False
    now_ts = at.timestamp()
    if now_ts < hazard.starts_at.timestamp():
        return False
    if hazard.ends_at is not None:
        return now_ts < hazard.ends_at.timestamp()
    return True
