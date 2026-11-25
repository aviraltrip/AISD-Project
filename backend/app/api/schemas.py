from __future__ import annotations

from dataclasses import asdict
from datetime import datetime
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field

from app.domain.types import GuestStatus, HazardTargetType, IncidentType


def serialize_dataclass(obj: Any) -> Any:
    if isinstance(obj, list):
        return [serialize_dataclass(item) for item in obj]
    if isinstance(obj, dict):
        return {k: serialize_dataclass(v) for k, v in obj.items()}
    if isinstance(obj, Enum):
        return obj.value
    if isinstance(obj, datetime):
        return obj.isoformat()
    if hasattr(obj, "__dataclass_fields__"):
        return {k: serialize_dataclass(v) for k, v in asdict(obj).items()}
    return obj


class SessionRequest(BaseModel):
    role: str
    actor_id: str = Field(min_length=1)
    venue_id: str = Field(min_length=1)
    incident_id: str | None = None


class CheckInRequest(BaseModel):
    venue_id: str
    name: str
    room_code: str
    mobility_flag: bool = False
    qr_code: str | None = None


class DistressRequest(BaseModel):
    venue_id: str
    guest_id: str
    type: str
    raw_text: str | None = None
    audio_ref: str | None = None
    audio_duration_sec: float | None = None
    audio_byte_length: int | None = None


class IncidentActionRequest(BaseModel):
    venue_id: str
    action: str = "RAISE"
    incident_id: str | None = None
    type: IncidentType = IncidentType.FIRE
    severity: int = 4


class RosterPatchRequest(BaseModel):
    venue_id: str
    guest_id: str
    status: GuestStatus


class HazardCreateRequest(BaseModel):
    venue_id: str
    incident_id: str
    target_type: HazardTargetType = HazardTargetType.NODE
    target_id: str
    hazard_type: IncidentType = IncidentType.FIRE
    description: str | None = None
    starts_at: datetime | None = None
    ends_at: datetime | None = None


class HazardClearRequest(BaseModel):
    venue_id: str
    incident_id: str
    hazard_id: str


class DispatchRequest(BaseModel):
    venue_id: str
    incident_id: str
    responder_types: list[str] | None = None
    force_manual: bool = True


class ProposalActionRequest(BaseModel):
    venue_id: str
    incident_id: str
    action: str
    proposal_id: str | None = None
    reason: str | None = None
    target_type: HazardTargetType = HazardTargetType.NODE
    target_id: str | None = None
    hazard_type: IncidentType = IncidentType.FIRE
    description: str | None = None
    responder_types: list[str] | None = None


class ResponderAckRequest(BaseModel):
    venue_id: str
    incident_id: str
    order_id: str
