from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass

from app.domain.types import IncidentType


@dataclass(frozen=True)
class TriageProviderResult:
    severity: int
    category: IncidentType
    language: str
    summary: str | None = None


@dataclass(frozen=True)
class TranscriptionProviderResult:
    transcript: str
    language: str | None = None


@dataclass(frozen=True)
class NotificationSendResult:
    external_id: str


@dataclass(frozen=True)
class HelplineInfo:
    name: str
    type: str
    phone: str | None = None
    latitude: float | None = None
    longitude: float | None = None


class TriageProvider(ABC):
    name: str

    @abstractmethod
    async def triage(
        self,
        text: str,
        language_hint: str | None = None,
        timeout_ms: int = 20_000,
    ) -> TriageProviderResult:
        ...


class TranscriptionProvider(ABC):
    name: str

    @abstractmethod
    async def transcribe(
        self,
        audio_ref: str,
        timeout_ms: int = 20_000,
    ) -> TranscriptionProviderResult:
        ...


class NotificationProvider(ABC):
    name: str

    @abstractmethod
    async def send(
        self,
        channel: str,
        contact: str,
        message: str,
        dispatch_key: str,
    ) -> NotificationSendResult:
        ...


class HelplineLocator(ABC):
    name: str

    @abstractmethod
    async def find_nearby(
        self,
        latitude: float,
        longitude: float,
        radius_meters: int = 3000,
    ) -> list[HelplineInfo]:
        ...
