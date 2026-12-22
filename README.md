# ResQRoute v2.0

AI-assisted incident response, idempotent responder dispatch, and hazard-aware evacuation routing for high-density venues.

## Architecture (7-Layer Modular Monolith)

- **Stack**: TypeScript, Next.js App Router (Vercel serverless), LangGraph.js, PostgreSQL + Prisma, Supabase Realtime (with SSE fallback).
- **Layers**:
  1. `src/app/` — Client UI & Route Handlers
  2. `src/guards/` — HMAC Actor Token Resolver, Venue/Incident Scope Guard, Idempotency Check
  3. `src/services/` — `GuestService`, `TriageService`, `IncidentService`, `DispatchService`, `RoutingService`, `ProposalService`
  4. `src/agents/` — LangGraph.js (`triageGraph`, `hazardExtractionGraph`, `dispatchPlannerGraph`) with Postgres checkpointer & `interrupt()`/`resume`
  5. `src/domain/` — Pure domain rules, min-heap Dijkstra routing, typed `DomainError`s (zero I/O)
  6. `src/ports/` & `src/adapters/` — OpenRouter, AssemblyAI, Twilio, Overpass with timeouts & degraded fallback
  7. `src/repositories/` — Prisma & In-Memory repositories, `FOR UPDATE SKIP LOCKED` sweeper, append-only `incident_events`

## Commands

```bash
npm install
npm run db:generate
npm run dev
npm test
npm run build
```
