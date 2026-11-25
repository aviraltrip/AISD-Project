from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import router
from app.config import settings
from app.container import build_container, get_container, set_container
from app.domain.errors import (
    ApprovalTimeoutError,
    DispatchDeliveryError,
    DomainError,
    GuestNotFoundError,
    IncidentNotActiveError,
    IncidentNotFoundError,
    InvalidHazardError,
    InvalidSignalError,
    InvalidStatusTransitionError,
    NoSafeRouteError,
    ProposalRejectedError,
    ScopeViolationError,
    ValidationError,
    VenueNotFoundError,
)


async def _sweeper_loop() -> None:
    logger = logging.getLogger("resqroute.sweeper")
    while True:
        await asyncio.sleep(30)
        try:
            await get_container().triage_service.sweep_stale_pending()
        except Exception as exc:
            logger.warning("Triage sweeper iteration failed: %s", exc)


@asynccontextmanager
async def lifespan(_: FastAPI):
    sweeper_task: asyncio.Task[None] | None = None
    if settings.checkpoint_database_url:
        from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver

        async with AsyncPostgresSaver.from_conn_string(
            settings.checkpoint_database_url
        ) as checkpointer:
            await checkpointer.setup()
            set_container(build_container(checkpointer=checkpointer))
            sweeper_task = asyncio.create_task(_sweeper_loop())
            try:
                yield
            finally:
                sweeper_task.cancel()
    else:
        sweeper_task = asyncio.create_task(_sweeper_loop())
        try:
            yield
        finally:
            sweeper_task.cancel()


app = FastAPI(title="ResQRoute v2.0 API", version="2.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(DomainError)
async def domain_error_handler(_: Request, exc: DomainError) -> JSONResponse:
    if isinstance(exc, ScopeViolationError):
        return JSONResponse({"error": exc.message, "code": exc.code}, status_code=403)
    if isinstance(exc, (GuestNotFoundError, IncidentNotFoundError, VenueNotFoundError)):
        return JSONResponse({"error": exc.message, "code": exc.code}, status_code=404)
    if isinstance(exc, IncidentNotActiveError):
        return JSONResponse({"error": exc.message, "code": exc.code}, status_code=409)
    if isinstance(
        exc,
        (
            InvalidSignalError,
            InvalidHazardError,
            InvalidStatusTransitionError,
            ValidationError,
            ProposalRejectedError,
        ),
    ):
        return JSONResponse({"error": exc.message, "code": exc.code}, status_code=400)
    if isinstance(exc, ApprovalTimeoutError):
        return JSONResponse({"error": exc.message, "code": exc.code}, status_code=408)
    if isinstance(exc, NoSafeRouteError):
        return JSONResponse(
            {"error": exc.message, "code": exc.code, "status": "NO_SAFE_ROUTE"},
            status_code=422,
        )
    if isinstance(exc, DispatchDeliveryError):
        return JSONResponse(
            {"error": exc.message, "code": exc.code, "degradedMode": True},
            status_code=502,
        )
    return JSONResponse({"error": exc.message, "code": exc.code}, status_code=400)


app.include_router(router)
