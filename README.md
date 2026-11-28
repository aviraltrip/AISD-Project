# ResQRoute 2.0

Emergency distress triage, idempotent responder dispatch, and hazard-aware evacuation routing for high-density venues.

## Core Features

- **Persist-First Distress Ingestion**: Saves `SOS`, multilingual `TEXT` (EN/HI/KN), and `VOICE` signals immediately with rule-based fallback and a `SKIP LOCKED` recovery sweeper.
- **Human-Approved LangGraph Agents**: Python LangGraph (`interrupt()` / `Command(resume)`) proposes hazards and dispatch plans; staff approval commits state.
- **Hazard-Aware Routing**: Pure min-heap Dijkstra avoids active hazards, enforces step-free routes for mobility-flagged guests, and blocks elevators during `FIRE`.
- **Idempotent Dispatch & Audit**: `UNIQUE dispatch_key` order ledger, venue/incident-scoped HMAC tokens, and append-only `incident_events`.

## Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4
- **Backend**: Python, FastAPI, LangGraph, SQLAlchemy, PostgreSQL

## Run Locally

```bash
# Backend (:8000)
cd backend
uv venv .venv
uv pip install --python .venv/Scripts/python.exe -e ".[dev]"
.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000

# Frontend (:5173)
cd frontend
npm install
npm run dev
```

Or with Docker:
```bash
docker compose up --build
```

## Tests

```bash
cd backend && .venv\Scripts\python.exe -m pytest -v
cd frontend && npm run build
```
