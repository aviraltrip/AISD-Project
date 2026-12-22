# ResQRoute v2.0 — Specification Decisions (Section 15 Gaps Resolved)

All dagger-marked (`†`) specification assumptions from Section 15 of the Consolidated Project Document are locked below and enforced in code and `test-suites/`:

| Gap / Assumption | Locked Decision | Code Constant / Enforcement |
|---|---|---|
| Signal when no ACTIVE incident | Accepted & persisted (`incident_id = null`); staff may raise incident | `TriageService.submitDistress` |
| Input limits | Text max `1000` Unicode chars (trimmed non-empty); Voice max `60.0` seconds (`> 0`) | `MAX_TEXT_LENGTH = 1000`, `MAX_VOICE_DURATION_SEC = 60` |
| Stale PENDING threshold | `60` seconds | `STALE_PENDING_SECONDS = 60` |
| Provider timeout | `20` seconds per provider call | `PROVIDER_TIMEOUT_MS = 20_000` |
| Dispatch retries | Max `3` attempts; terminal state `FAILED` on 3rd failure | `MAX_DISPATCH_ATTEMPTS = 3` |
| Approval timeout | `120` seconds; expired proposals cannot be approved (`ApprovalTimeoutError`) | `APPROVAL_TIMEOUT_SECONDS = 120` |
| Dispatch severity threshold | Default `4` (configurable per venue & category in `venue_policies`) | `DEFAULT_DISPATCH_THRESHOLD = 4` |
| Guest statuses | `CHECKED_IN`, `NEEDS_HELP`, `EVACUATING`, `SAFE`, `REMOVED` (`REMOVED` is terminal) | `GuestStatus` enum + `ALLOWED_GUEST_TRANSITIONS` |
| Canonical typed error names | `InvalidSignalError`, `IncidentNotActiveError`, `ScopeViolationError`, `NoSafeRouteError`, `DispatchDeliveryError`, `ProposalRejectedError`, `ApprovalTimeoutError`, `InvalidHazardError`, `InvalidStatusTransitionError`, `GuestNotFoundError`, `IncidentNotFoundError`, `VenueNotFoundError`, `ValidationError` | `src/domain/errors.ts` |
| Idempotency key semantics | Composite `(venue_id, idempotency_key)`; missing/empty key generates server key; same-key replay returns existing row | `normalizeIdempotencyKey` + `uq_signals_venue_idemp` |
| Hazard on origin room | Route leaves origin room and avoids all other active hazards | `computeEvacuationRoute` |
| FALLBACK re-enrichment | `FALLBACK` is terminal for automatic sweeper; never reverts to `PENDING` | `TriageService.sweepStalePending` |
| Dispatch ACK authority | Only `RESPONDER` with token scoped to that `incident_id` may acknowledge | `DispatchService.acknowledgeOrder` + `enforceScope` |
| Scheduled sweeper trigger | `/api/sweeper` endpoint (Vercel Cron compatible) + `FOR UPDATE SKIP LOCKED` | `TriageRepository.claimStalePending` |
| Supabase Realtime scope | Clients read via `GET` / Realtime; all writes go through Application Services | `src/lib/realtime.ts` |
| LangGraph execution limits | Short resumable TypeScript nodes with PostgreSQL checkpointer (`@langchain/langgraph-checkpoint-postgres`) | `src/agents/graphs.ts` |
