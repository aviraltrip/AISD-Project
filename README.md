# ResQRoute v2.0

Real-time AI incident response, automated responder dispatch, and hazard-aware evacuation routing for high-density venues (hotels, stadiums, malls, campuses).

## Core Capabilities

- **Persist-First Distress Ingestion**: `SOS`, multilingual `TEXT` (English, Hindi, Kannada), and `VOICE` signals are committed `PENDING` in one transaction with rule-based provisional severity before any AI or speech-to-text call. A `FOR UPDATE SKIP LOCKED` recovery sweeper enriches stale rows.
- **Human-Approved LangGraph Agents**: Python LangGraph (`StateGraph`, `AsyncPostgresSaver`, `interrupt()` / `Command(resume)`) triages signals and proposes hazards or dispatch plans using propose-only tools. Life-safety mutations commit only after staff approval or explicit venue policy.
- **Idempotent Responder Dispatch**: Policy-driven responder selection (`fire`, `medical`, `police`) backed by a `dispatch_orders` ledger with `UNIQUE dispatch_key` and bounded delivery retries.
- **Hazard-Aware Evacuation Routing**: Pure min-heap Dijkstra (`heapq`) excludes active hazards, enforces step-free routes for mobility-flagged guests, blocks elevators during `FIRE`, and returns an explicit `NoSafeRouteError` when no exit is reachable.
- **Scoped Access & Auditability**: HMAC-SHA256 actor tokens (`GUEST`, `STAFF`, `RESPONDER`) scoped to venue and incident, single active incident per venue, soft guest removal preserving distress history, and an append-only `incident_events` timeline.

## Tech Stack

- **Frontend (`frontend/`)**: React 19, TypeScript, Vite, Tailwind CSS v4, Server-Sent Events (`EventSource`)
- **Backend (`backend/`)**: Python, FastAPI, LangGraph, SQLAlchemy 2.0 (async), Alembic, PostgreSQL
- **External Integrations**: OpenRouter (LLM), AssemblyAI (STT), Twilio (SMS/Voice), OpenStreetMap Overpass (nearby helplines)

## Project Layout

```text
â”œâ”€â”€ backend/
â”‚   â”œâ”€â”€ app/
â”‚   â”‚   â”œâ”€â”€ domain/        # Pure business rules, routing, triage fallback, domain errors
â”‚   â”‚   â”œâ”€â”€ ports/         # Provider and repository interfaces
â”‚   â”‚   â”œâ”€â”€ adapters/      # OpenRouter, AssemblyAI, Twilio, Overpass clients
â”‚   â”‚   â”œâ”€â”€ repositories/  # PostgreSQL (SKIP LOCKED) and in-memory repositories
â”‚   â”‚   â”œâ”€â”€ guards/        # HMAC-SHA256 token auth and venue/incident scope checks
â”‚   â”‚   â”œâ”€â”€ services/      # Guest, Incident, Triage, Dispatch, Routing, Proposal
â”‚   â”‚   â”œâ”€â”€ agents/        # LangGraph StateGraphs and propose-only toolkit
â”‚   â”‚   â””â”€â”€ api/           # FastAPI REST endpoints and SSE stream
â”‚   â”œâ”€â”€ alembic/           # PostgreSQL migrations and constraints
â”‚   â””â”€â”€ tests/             # Pytest TDR suite (FR-01 to FR-12)
â”œâ”€â”€ frontend/              # React + Vite Swiss-grid operational console
â”œâ”€â”€ data/                  # Human-labelled EN/HI/KN triage evaluation set
â””â”€â”€ docker-compose.yml     # PostgreSQL + FastAPI + React
```

## Quick Start

### Backend (`:8000`)
```bash
cd backend
uv venv .venv
uv pip install --python .venv/Scripts/python.exe -e ".[dev]"
.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

### Frontend (`:5173`)
```bash
cd frontend
npm install
npm run dev
```

### Docker Compose
```bash
docker compose up --build
```

## Verification

```bash
cd backend && .venv\Scripts\python.exe -m pytest -v
cd frontend && npm run build
```

