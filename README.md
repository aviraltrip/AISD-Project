# ResQRoute v2.0 — AI Incident Response & Evacuation Routing

ResQRoute v2.0 is a persist-first emergency triage, idempotent responder dispatch, and hazard-aware evacuation routing platform built with Next.js (App Router), TypeScript, Prisma/PostgreSQL, LangGraph.js, and Supabase Realtime.

## Architecture Highlights

- **ADR-001 (Persist-First Distress Ingestion)**: Every `SOS`, `TEXT`, or `VOICE` signal is persisted in one transaction with `triage_status = PENDING` and rule-based provisional severity/category before any AI or STT call. A `SELECT ... FOR UPDATE SKIP LOCKED` recovery sweeper enriches stale `PENDING` rows.
- **ADR-002 (Idempotent Dispatch Ledger)**: `dispatch_orders` uses `UNIQUE dispatch_key` (`incidentId:responderType:channel`), policy-driven responder selection, and bounded retries (`MAX_DISPATCH_ATTEMPTS = 3`).
- **ADR-003 (Pure Hazard-Aware Routing)**: Min-heap Dijkstra (`src/domain/routing.ts`) excludes active hazards, enforces wheelchair/mobility stair restrictions, blocks elevators during `FIRE`, and returns an explicit `NoSafeRouteError` when no exit is reachable.
- **ADR-004 (Scoped Access & Append-Only Audit)**: HMAC-SHA256 actor tokens (`GUEST`, `STAFF`, `RESPONDER`) are verified and venue/incident-scoped before every service call. Partial unique index enforces one `ACTIVE` incident per venue, and `incident_events` is append-only.
- **ADR-005 (Agents Propose, Deterministic Core Disposes)**: LangGraph.js graphs (`triage_graph`, `hazard_extraction_graph`, `dispatch_planner_graph`) with PostgreSQL checkpointing (`agent_checkpoints`) only call `read_roster`, `propose_hazard`, and `propose_dispatch`.

## Environment Configuration

Copy `.env.example` to `.env.local` and configure:

- `DATABASE_URL` / `DIRECT_URL`: PostgreSQL connection string (optional for local in-memory demo mode)
- `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Supabase Realtime read-only fan-out
- `AUTH_SECRET`: Secret key for HMAC-SHA256 actor tokens
- `OPENROUTER_API_KEY` / `OPENROUTER_MODEL`: LLM triage & agent provider
- `ASSEMBLYAI_API_KEY`: Voice speech-to-text provider
- `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_FROM_NUMBER`: SMS/Voice dispatch provider
- `OVERPASS_ENDPOINT`: OpenStreetMap Overpass API endpoint for nearby helplines
- `CRON_SECRET`: Bearer token for `/api/cron/triage-sweeper`

## Database Setup & Migrations

```bash
npm run db:generate
npm run db:migrate
npm run db:seed
```

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`:
- `/kiosk` — Guest Check-in Kiosk
- `/guest` — Guest Portal (SOS, EN/HI/KN Text, Voice, Live Route & Floor Plan)
- `/staff` — Staff Command Center
- `/responder` — Responder Tactical View

## Testing & Verification

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

## Deployment (Vercel + Supabase)

1. Provision PostgreSQL on Supabase and run `prisma/migrations/0001_constraints/migration.sql` plus `npm run db:migrate` and `npm run db:seed`.
2. Configure environment variables in Vercel Project Settings.
3. Configure a Vercel Cron Job calling `POST /api/cron/triage-sweeper` every minute with `Authorization: Bearer $CRON_SECRET`.
