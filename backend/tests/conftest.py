from __future__ import annotations

from dataclasses import dataclass

from app.agents.graphs import ResQRouteAgents
from app.agents.tools import AgentToolkit
from app.domain.types import Actor, ActorRole, IncidentType
from app.events_bus import VenueEventBus
from app.ports.providers import (
    NotificationProvider,
    NotificationSendResult,
    TranscriptionProvider,
    TranscriptionProviderResult,
    TriageProvider,
    TriageProviderResult,
)
from app.ports.repositories import Repositories
from app.repositories.memory import MemoryStore, create_memory_repositories
from app.seed import seed_memory_store
from app.services.dispatch_service import DispatchService
from app.services.guest_service import GuestService
from app.services.incident_service import IncidentService
from app.services.proposal_service import ProposalService
from app.services.routing_service import RoutingService
from app.services.triage_service import TriageService


@dataclass
class Harness:
    store: MemoryStore
    repos: Repositories
    guest_service: GuestService
    incident_service: IncidentService
    triage_service: TriageService
    dispatch_service: DispatchService
    routing_service: RoutingService
    proposal_service: ProposalService
    toolkit: AgentToolkit
    agents: ResQRouteAgents
    staff_v1: Actor
    staff_v2: Actor
    call_order: list[str]
    triage_mock: list[TriageProvider | None]
    stt_mock: list[TranscriptionProvider | None]
    notify_mock: list[NotificationProvider | None]


class _DefaultTriage(TriageProvider):
    name = "mock-openrouter"

    def __init__(self, call_order: list[str]) -> None:
        self.call_order = call_order

    async def triage(
        self, text: str, language_hint: str | None = None, timeout_ms: int = 20_000
    ) -> TriageProviderResult:
        self.call_order.append("TRIAGE_PROVIDER")
        return TriageProviderResult(severity=4, category=IncidentType.FIRE, language="EN")


class _DefaultStt(TranscriptionProvider):
    name = "mock-assemblyai"

    def __init__(self, call_order: list[str]) -> None:
        self.call_order = call_order

    async def transcribe(
        self, audio_ref: str, timeout_ms: int = 20_000
    ) -> TranscriptionProviderResult:
        self.call_order.append("STT_PROVIDER")
        return TranscriptionProviderResult(transcript="Smoke in my room", language="EN")


class _DefaultNotify(NotificationProvider):
    name = "mock-twilio"

    def __init__(self, call_order: list[str]) -> None:
        self.call_order = call_order

    async def send(
        self, channel: str, contact: str, message: str, dispatch_key: str
    ) -> NotificationSendResult:
        self.call_order.append("NOTIFY_PROVIDER")
        return NotificationSendResult(external_id=f"ext-{dispatch_key}")


def build_harness(
    auto_approve_v1: bool = False,
    seed_active_incident: bool = True,
) -> Harness:
    repos, store = create_memory_repositories()
    seed_memory_store(
        store,
        include_test_guests=True,
        seed_active_incident=seed_active_incident,
        auto_approve_v1=auto_approve_v1,
    )
    call_order: list[str] = []

    orig_create = repos.signals.create

    async def tracked_create(*args, **kwargs):
        call_order.append("DB_INSERT_SIGNAL")
        return await orig_create(*args, **kwargs)

    setattr(repos.signals, "create", tracked_create)

    triage_holder: list[TriageProvider | None] = [_DefaultTriage(call_order)]
    stt_holder: list[TranscriptionProvider | None] = [_DefaultStt(call_order)]
    notify_holder: list[NotificationProvider | None] = [_DefaultNotify(call_order)]

    class _TriageProxy(TriageProvider):
        name = "proxy-triage"

        async def triage(
            self, text: str, language_hint: str | None = None, timeout_ms: int = 20_000
        ) -> TriageProviderResult:
            if triage_holder[0] is None:
                raise RuntimeError("Triage provider down")
            return await triage_holder[0].triage(text, language_hint, timeout_ms)

    class _SttProxy(TranscriptionProvider):
        name = "proxy-stt"

        async def transcribe(
            self, audio_ref: str, timeout_ms: int = 20_000
        ) -> TranscriptionProviderResult:
            if stt_holder[0] is None:
                raise RuntimeError("STT provider down")
            return await stt_holder[0].transcribe(audio_ref, timeout_ms)

    class _NotifyProxy(NotificationProvider):
        name = "proxy-notify"

        async def send(
            self, channel: str, contact: str, message: str, dispatch_key: str
        ) -> NotificationSendResult:
            if notify_holder[0] is None:
                raise RuntimeError("Notify provider down")
            return await notify_holder[0].send(channel, contact, message, dispatch_key)

    bus = VenueEventBus()
    guest_service = GuestService(repos, bus)
    incident_service = IncidentService(repos, bus)
    triage_service = TriageService(repos, _TriageProxy(), _SttProxy(), bus)
    dispatch_service = DispatchService(repos, _NotifyProxy(), bus)
    routing_service = RoutingService(repos, bus)
    proposal_service = ProposalService(repos, routing_service, dispatch_service, bus)
    toolkit = AgentToolkit(guest_service, proposal_service)
    agents = ResQRouteAgents(repos, toolkit, _TriageProxy())

    return Harness(
        store=store,
        repos=repos,
        guest_service=guest_service,
        incident_service=incident_service,
        triage_service=triage_service,
        dispatch_service=dispatch_service,
        routing_service=routing_service,
        proposal_service=proposal_service,
        toolkit=toolkit,
        agents=agents,
        staff_v1=Actor(role=ActorRole.STAFF, id="S-1", venue_id="V-1"),
        staff_v2=Actor(role=ActorRole.STAFF, id="S-2", venue_id="V-2"),
        call_order=call_order,
        triage_mock=triage_holder,
        stt_mock=stt_holder,
        notify_mock=notify_holder,
    )
