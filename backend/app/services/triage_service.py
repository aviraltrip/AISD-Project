from __future__ import annotations

import asyncio
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from app.domain.triage_rules import classify_by_rules, validate_provider_triage_output
from app.domain.types import (
    ActorRole,
    DistressSignal,
    Limits,
    SignalType,
    TriageStatus,
)
from app.events_bus import VenueEventBus
from app.ports.providers import TranscriptionProvider, TriageProvider
from app.ports.repositories import Repositories


@dataclass(frozen=True)
class TriageOutcome:
    signal: DistressSignal
    degraded_mode: bool
    reason: str | None = None


class TriageService:
    def __init__(
        self,
        repos: Repositories,
        triage_provider: TriageProvider | None,
        transcription_provider: TranscriptionProvider | None,
        bus: VenueEventBus | None = None,
    ) -> None:
        self.repos = repos
        self.triage_provider = triage_provider
        self.transcription_provider = transcription_provider
        self.bus = bus

    async def enrich_signal(
        self,
        venue_id: str,
        signal_id: str,
        timeout_ms: int = Limits.TRIAGE_PROVIDER_TIMEOUT_MS,
    ) -> TriageOutcome | None:
        signal = await self.repos.signals.find_by_id(venue_id, signal_id)
        if signal is None:
            return None
        if signal.triage_status != TriageStatus.PENDING:
            return TriageOutcome(
                signal=signal,
                degraded_mode=signal.triage_status == TriageStatus.FALLBACK,
            )

        text_for_triage = signal.raw_text or ""
        transcript = signal.transcript
        degraded_reason: str | None = None

        if signal.type == SignalType.VOICE and signal.audio_ref:
            if self.transcription_provider is None:
                degraded_reason = "Transcription provider unavailable"
            else:
                try:
                    stt = await asyncio.wait_for(
                        self.transcription_provider.transcribe(
                            audio_ref=signal.audio_ref,
                            timeout_ms=timeout_ms,
                        ),
                        timeout=timeout_ms / 1000.0,
                    )
                    transcript = stt.transcript
                    text_for_triage = stt.transcript
                except Exception as exc:
                    degraded_reason = str(exc) or "Transcription failed"

        if degraded_reason is not None:
            return await self._apply_fallback(signal, transcript, degraded_reason)

        if self.triage_provider is None or len(text_for_triage.strip()) == 0:
            reason = (
                "Triage provider unavailable" if self.triage_provider is None else "Empty text"
            )
            return await self._apply_fallback(signal, transcript, reason)

        try:
            raw_result = await asyncio.wait_for(
                self.triage_provider.triage(
                    text=text_for_triage,
                    language_hint=signal.language,
                    timeout_ms=timeout_ms,
                ),
                timeout=timeout_ms / 1000.0,
            )
            validated = validate_provider_triage_output(
                {
                    "severity": raw_result.severity,
                    "category": raw_result.category.value,
                    "language": raw_result.language,
                }
                if hasattr(raw_result, "severity")
                else raw_result
            )
            if validated is None:
                return await self._apply_fallback(
                    signal, transcript, "Invalid triage output schema"
                )

            async def _tx(ctx: object) -> DistressSignal | None:
                row = await self.repos.signals.update_triage(
                    venue_id=signal.venue_id,
                    signal_id=signal.id,
                    triage_status=TriageStatus.ENRICHED,
                    severity=validated.severity,
                    category=validated.category,
                    language=validated.language,
                    transcript=transcript,
                    triaged_at=datetime.now(timezone.utc),
                    ctx=ctx,
                )
                if row is None:
                    return None
                await self.repos.audit.append_event(
                    event_id=f"evt-{uuid.uuid4()}",
                    venue_id=signal.venue_id,
                    incident_id=signal.incident_id,
                    event_type="SIGNAL_TRIAGED",
                    actor_type=ActorRole.SYSTEM,
                    actor_id="triage-service",
                    payload={
                        "signalId": row.id,
                        "triageStatus": "ENRICHED",
                        "provisionalSeverity": signal.provisional_severity,
                        "finalSeverity": row.severity,
                        "provisionalCategory": signal.provisional_category.value,
                        "finalCategory": row.category.value,
                    },
                    ctx=ctx,
                )
                return row

            updated = await self.repos.uow.run_in_transaction(_tx)
            if updated and self.bus:
                await self.bus.publish(venue_id, "signal_triaged")
            return TriageOutcome(signal=updated or signal, degraded_mode=False)
        except Exception as exc:
            return await self._apply_fallback(
                signal, transcript, str(exc) or "Triage provider failed"
            )

    async def _apply_fallback(
        self, signal: DistressSignal, transcript: str | None, reason: str
    ) -> TriageOutcome:
        fallback = classify_by_rules(signal.type, transcript or signal.raw_text)

        async def _tx(ctx: object) -> DistressSignal | None:
            row = await self.repos.signals.update_triage(
                venue_id=signal.venue_id,
                signal_id=signal.id,
                triage_status=TriageStatus.FALLBACK,
                severity=fallback.severity,
                category=fallback.category,
                language=fallback.language,
                transcript=transcript,
                triaged_at=datetime.now(timezone.utc),
                ctx=ctx,
            )
            if row is None:
                return None
            await self.repos.audit.append_event(
                event_id=f"evt-{uuid.uuid4()}",
                venue_id=signal.venue_id,
                incident_id=signal.incident_id,
                event_type="SIGNAL_TRIAGED",
                actor_type=ActorRole.SYSTEM,
                actor_id="triage-fallback",
                payload={
                    "signalId": row.id,
                    "triageStatus": "FALLBACK",
                    "provisionalSeverity": signal.provisional_severity,
                    "finalSeverity": row.severity,
                    "reason": reason,
                },
                ctx=ctx,
            )
            return row

        updated = await self.repos.uow.run_in_transaction(_tx)
        if updated and self.bus:
            await self.bus.publish(signal.venue_id, "signal_triaged")
        return TriageOutcome(
            signal=updated or signal, degraded_mode=True, reason=reason
        )

    async def sweep_stale_pending(
        self,
        stale_threshold_ms: int = Limits.STALE_PENDING_THRESHOLD_MS,
        limit: int = 50,
        now: datetime | None = None,
    ) -> list[TriageOutcome]:
        eval_now = now or datetime.now(timezone.utc)
        stale_before = eval_now - timedelta(milliseconds=stale_threshold_ms)
        claimed = await self.repos.signals.claim_stale_pending(stale_before, limit)
        outcomes: list[TriageOutcome] = []
        for signal in claimed:
            outcome = await self.enrich_signal(signal.venue_id, signal.id)
            if outcome is not None:
                outcomes.append(outcome)
        return outcomes
