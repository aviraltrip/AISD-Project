# ResQRoute v2.0 — Requirements & Architecture Traceability Matrix

## Functional Requirements (FR-01 to FR-12)

| ID | Requirement | Code Implementation | Test Coverage (`test-suites/`) |
|---|---|---|---|
| **FR-01** | Guest check-in & identity | `src/services/guest-service.ts`, `src/guards/token-auth.ts`, `src/app/api/guests/checkin/route.ts`, `src/app/kiosk/page.tsx` | `EP-1A..1F`, `RR-1..6`, `UJ-1` |
| **FR-02** | Distress ingestion (persist-first) | `src/services/triage-service.ts`, `src/domain/signal-validation.ts`, `src/app/api/distress/route.ts`, `src/app/guest/page.tsx` | `EP-2A..2O`, `BV-1..15`, `RR-7..25`, `UJ-2..4` |
| **FR-03** | Triage & severity (EN/HI/KN, fallback, sweeper) | `src/services/triage-service.ts`, `src/domain/triage-rules.ts`, `src/agents/graphs.ts` (`triageGraph`), `src/app/api/sweeper/route.ts` | `EP-3A..3K`, `BV-16..30`, `RR-26..40`, `UJ-2..4,11` |
| **FR-04** | Incident lifecycle (1 ACTIVE/venue) | `src/services/incident-service.ts`, `prisma/migrations/0001_init/migration.sql` (`one_active_incident_per_venue`), `src/app/api/incidents/route.ts` | `EP-4A..4H`, `BV-31..36`, `RR-41..51`, `UJ-5` |
| **FR-05** | Responder dispatch (idempotent ledger, retries, ACK) | `src/services/dispatch-service.ts`, `src/domain/dispatch-policy.ts`, `src/app/api/dispatch/route.ts`, `src/app/responder/page.tsx` | `EP-5A..5K`, `BV-37..45`, `RR-52..67`, `UJ-5,8,9,11` |
| **FR-06** | Hazard management & route versioning | `src/services/routing-service.ts`, `src/domain/hazard-rules.ts`, `src/app/api/hazards/route.ts`, `src/app/staff/page.tsx` | `EP-6A..6I`, `BV-46..53`, `RR-68..77`, `UJ-6,7` |
| **FR-07** | Evacuation routing (pure Dijkstra, mobility, FIRE) | `src/domain/routing.ts` (`computeEvacuationRoute`), `src/services/routing-service.ts`, `src/app/api/routes/route.ts` | `EP-7A..7P`, `BV-54..66`, `RR-78..96`, `UJ-6` |
| **FR-08** | Guest status & soft removal | `src/services/guest-service.ts`, `src/domain/guest-status.ts`, `src/app/api/guests/roster/route.ts` | `EP-8A..8I`, `BV-67..72`, `RR-97..105`, `UJ-10` |
| **FR-09** | Agent proposals & human approval | `src/services/proposal-service.ts`, `src/agents/graphs.ts`, `src/agents/tools.ts`, `src/app/api/proposals/route.ts` | `EP-9A..9N`, `BV-73..82`, `RR-106..124`, `UJ-7,8` |
| **FR-10** | Access control & venue/incident scope | `src/guards/scope-guard.ts`, `src/guards/token-auth.ts` | `EP-10A..10I`, `BV-83..88`, `RR-125..135`, `UJ-1,9,12` |
| **FR-11** | Audit & traceability (UTC append-only) | `src/repositories/prisma.ts`, `prisma/migrations/0001_init/migration.sql` (`trg_prevent_incident_events_update`) | `EP-11A..11F`, `BV-89..92`, `RR-136..143`, `UJ-2,5,10` |
| **FR-12** | Resilience & typed domain errors | `src/domain/errors.ts`, `src/lib/http-error.ts`, `src/adapters/providers.ts`, `src/app/api/health/route.ts` | `EP-12A..12G`, `BV-93..97`, `RR-144..150`, `UJ-4,11` |

## Architecture Decision Records (ADR-001 to ADR-005)

| ADR | Decision | Enforcing Code | Tests |
|---|---|---|---|
| **ADR-001** | Persist-first distress ingestion + `SKIP LOCKED` sweeper | `TriageService.submitDistress`, `TriageRepository.claimStalePending` | `RR-159`, `RR-7..10`, `RR-31..36` |
| **ADR-002** | Idempotent dispatch ledger + policy-driven selection | `DispatchService`, `dispatch_orders.dispatch_key` | `RR-160`, `RR-52..67` |
| **ADR-003** | Pure hazard-aware, accessibility-constrained Dijkstra | `src/domain/routing.ts` (zero Prisma/Next/LangGraph imports) | `RR-161`, `RR-78..96` |
| **ADR-004** | Venue/incident-scoped access + append-only `incident_events` | `src/guards/scope-guard.ts`, `trg_prevent_incident_events_update` | `RR-162`, `RR-125..143` |
| **ADR-005** | LangGraph.js propose-only agents + Postgres checkpointer | `src/agents/graphs.ts`, `src/agents/tools.ts`, `ProposalService` | `RR-163`, `RR-106..124` |
