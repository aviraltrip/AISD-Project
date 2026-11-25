# ResQRoute v2.0 — React + FastAPI + Python LangGraph

ResQRoute v2.0 is a persist-first emergency triage, idempotent responder dispatch, and hazard-aware evacuation routing platform built with a **React (Vite + TypeScript)** frontend and a **Python FastAPI + LangGraph** backend.

## Architecture Overview

- **Frontend (`frontend/`)**: React 19, Vite, React Router, Tailwind CSS v4 (Swiss-grid operational console) with live Server-Sent Events (`/api/events/stream`).
- **Backend (`backend/`)**: FastAPI + SQLAlchemy 2.0 async + PostgreSQL + Python LangGraph (`StateGraph`, `AsyncPostgresSaver`, `interrupt()` / `Command(resume=...)`).
- **Deterministic Core (`backend/app/domain/`, `backend/app/services/`)**:
  - Persist-first distress ingestion (`PENDING` commit before AI/STT calls) with `FOR UPDATE SKIP LOCKED` background recovery sweeper
  - Idempotent `dispatch_orders` ledger with `UNIQUE dispatch_key` and bounded retries
  - Pure min-heap Dijkstra evacuation router (`heapq`) honoring wheelchair mobility flags and `FIRE` elevator exclusions
  - Scoped HMAC-SHA256 actor tokens (`GUEST`, `STAFF`, `RESPONDER`) and append-only `incident_events`

## Running Locally

### 1. Python Backend (`:8000`)
```bash
cd backend
uv venv .venv
uv pip install --python .venv/Scripts/python.exe -e ".[dev]"
.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

### 2. React Frontend (`:5173`)
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`.

### 3. Docker Compose (PostgreSQL + FastAPI + React)
```bash
docker compose up --build
```

## Testing & Verification

```bash
# Backend Pytest TDR suite
cd backend && .venv\Scripts\python.exe -m pytest -v

# Backend Ruff lint
cd backend && .venv\Scripts\ruff.exe check app tests

# Frontend Typecheck & Production Build
cd frontend && npm run build
```
