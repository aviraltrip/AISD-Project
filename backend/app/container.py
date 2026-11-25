from __future__ import annotations

from dataclasses import dataclass

from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.checkpoint.memory import MemorySaver
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.adapters.providers import (
    AssemblyAITranscriptionAdapter,
    OpenRouterTriageAdapter,
    OverpassHelplineAdapter,
    TwilioNotificationAdapter,
)
from app.agents.graphs import ResQRouteAgents
from app.agents.tools import AgentToolkit
from app.config import settings
from app.events_bus import VenueEventBus
from app.ports.repositories import Repositories
from app.repositories.memory import create_memory_repositories
from app.repositories.postgres import create_postgres_repositories
from app.seed import seed_memory_store
from app.services.dispatch_service import DispatchService
from app.services.guest_service import GuestService
from app.services.incident_service import IncidentService
from app.services.proposal_service import ProposalService
from app.services.routing_service import RoutingService
from app.services.triage_service import TriageService


@dataclass
class AppContainer:
    repos: Repositories
    bus: VenueEventBus
    guest_service: GuestService
    incident_service: IncidentService
    triage_service: TriageService
    dispatch_service: DispatchService
    routing_service: RoutingService
    proposal_service: ProposalService
    toolkit: AgentToolkit
    agents: ResQRouteAgents
    helpline_locator: OverpassHelplineAdapter


_container: AppContainer | None = None


def build_container(checkpointer: BaseCheckpointSaver | None = None) -> AppContainer:
    bus = VenueEventBus()

    if settings.database_url:
        engine = create_async_engine(settings.database_url, pool_pre_ping=True)
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        repos = create_postgres_repositories(session_factory)
    else:
        repos, store = create_memory_repositories()
        seed_memory_store(store)

    triage_provider = (
        OpenRouterTriageAdapter(settings.openrouter_api_key, settings.openrouter_model)
        if settings.openrouter_api_key
        else None
    )
    stt_provider = (
        AssemblyAITranscriptionAdapter(settings.assemblyai_api_key)
        if settings.assemblyai_api_key
        else None
    )
    notify_provider = (
        TwilioNotificationAdapter(
            settings.twilio_account_sid,
            settings.twilio_auth_token,
            settings.twilio_from_number,
        )
        if settings.twilio_account_sid and settings.twilio_auth_token
        else None
    )
    helpline_locator = OverpassHelplineAdapter(settings.overpass_endpoint)

    guest_service = GuestService(repos, bus)
    incident_service = IncidentService(repos, bus)
    triage_service = TriageService(repos, triage_provider, stt_provider, bus)
    dispatch_service = DispatchService(repos, notify_provider, bus)
    routing_service = RoutingService(repos, bus)
    proposal_service = ProposalService(repos, routing_service, dispatch_service, bus)
    toolkit = AgentToolkit(guest_service, proposal_service)
    agents = ResQRouteAgents(
        repos=repos,
        toolkit=toolkit,
        triage_provider=triage_provider,
        checkpointer=checkpointer or MemorySaver(),
    )

    return AppContainer(
        repos=repos,
        bus=bus,
        guest_service=guest_service,
        incident_service=incident_service,
        triage_service=triage_service,
        dispatch_service=dispatch_service,
        routing_service=routing_service,
        proposal_service=proposal_service,
        toolkit=toolkit,
        agents=agents,
        helpline_locator=helpline_locator,
    )


def get_container() -> AppContainer:
    global _container
    if _container is None:
        _container = build_container()
    return _container


def set_container(container: AppContainer) -> None:
    global _container
    _container = container
