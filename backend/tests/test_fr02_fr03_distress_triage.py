from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from app.domain.errors import InvalidSignalError, ScopeViolationError
from app.domain.triage_rules import classify_by_rules
from app.domain.types import Actor, ActorRole, GuestStatus, IncidentType, SignalType, TriageStatus
from app.ports.providers import TranscriptionProvider, TriageProvider, TriageProviderResult
from tests.conftest import build_harness

GUEST_101 = Actor(role=ActorRole.GUEST, id="G-101", venue_id="V-1", guest_id="G-101")


async def test_rr7_to_rr12_persist_first_and_unicode() -> None:
    h = build_harness()
    sig, created = await h.incident_service.submit_distress_signal(
        GUEST_101,
        venue_id="V-1",
        guest_id="G-101",
        signal_type="TEXT",
        raw_text="Smoke in my room",
        idempotency_key="K-001",
    )
    assert created is True
    assert sig.triage_status == TriageStatus.PENDING
    assert h.call_order == ["DB_INSERT_SIGNAL"]
    assert h.store.guests["G-101"].status == GuestStatus.NEEDS_HELP

    hindi = "मेरे कमरे में आग लगी है"
    kannada = "ನನ್ನ ಕೋಣೆಯಲ್ಲಿ ಬೆಂಕಿ ಇದೆ"
    s_hi, _ = await h.incident_service.submit_distress_signal(
        GUEST_101, "V-1", "G-101", "TEXT", raw_text=hindi, idempotency_key="K-HI"
    )
    s_kn, _ = await h.incident_service.submit_distress_signal(
        GUEST_101, "V-1", "G-101", "TEXT", raw_text=kannada, idempotency_key="K-KN"
    )
    assert s_hi.raw_text == hindi
    assert s_kn.raw_text == kannada


async def test_rr13_to_rr25_validation_idempotency_and_rollback() -> None:
    h = build_harness(seed_active_incident=False)
    invalid_cases: list[tuple[str, str | None, str | None, float | None, int | None]] = [
        ("PHONE", None, None, None, None),
        ("TEXT", "   ", None, None, None),
        ("TEXT", "a" * 1001, None, None, None),
        ("VOICE", None, "v://1", 5.0, 0),
        ("VOICE", None, "v://1", 60.1, None),
    ]
    for sig_type, text, audio_ref, duration, byte_len in invalid_cases:
        with pytest.raises(InvalidSignalError):
            await h.incident_service.submit_distress_signal(
                GUEST_101,
                "V-1",
                "G-101",
                sig_type,
                raw_text=text,
                audio_ref=audio_ref,
                audio_duration_sec=duration,
                audio_byte_length=byte_len,
            )

    s1, c1 = await h.incident_service.submit_distress_signal(
        GUEST_101, "V-1", "G-101", "TEXT", raw_text="Smoke", idempotency_key="K-REP"
    )
    s2, c2 = await h.incident_service.submit_distress_signal(
        GUEST_101, "V-1", "G-101", "TEXT", raw_text="Other", idempotency_key="K-REP"
    )
    assert c1 is True and c2 is False and s1.id == s2.id
    assert s1.incident_id is None

    h.store.fail_next_event_insert = True
    with pytest.raises(RuntimeError):
        await h.incident_service.submit_distress_signal(
            GUEST_101, "V-1", "G-101", "SOS", idempotency_key="K-FAIL"
        )
    assert len(h.store.signals) == 1

    with pytest.raises(ScopeViolationError):
        await h.incident_service.submit_distress_signal(
            GUEST_101, "V-1", "G-102", "SOS", idempotency_key="K-CROSS"
        )


async def test_rr26_to_rr40_triage_fallback_and_sweeper() -> None:
    h = build_harness()
    sig, _ = await h.incident_service.submit_distress_signal(
        GUEST_101, "V-1", "G-101", "TEXT", raw_text="Smoke in my room", idempotency_key="K-TRI"
    )
    outcome = await h.triage_service.enrich_signal("V-1", sig.id)
    assert outcome is not None
    assert outcome.signal.triage_status == TriageStatus.ENRICHED
    assert outcome.signal.severity == 4

    class _BadTriage(TriageProvider):
        name = "bad"

        async def triage(self, text: str, language_hint: str | None = None, timeout_ms: int = 20_000):
            return TriageProviderResult(severity=99, category=IncidentType.FIRE, language="EN")

    h.triage_mock[0] = _BadTriage()
    sig2, _ = await h.incident_service.submit_distress_signal(
        GUEST_101, "V-1", "G-101", "TEXT", raw_text="Fire", idempotency_key="K-BAD"
    )
    fb = await h.triage_service.enrich_signal("V-1", sig2.id)
    assert fb is not None and fb.signal.triage_status == TriageStatus.FALLBACK and fb.degraded_mode

    class _FailingStt(TranscriptionProvider):
        name = "fail-stt"

        async def transcribe(self, audio_ref: str, timeout_ms: int = 20_000):
            raise RuntimeError("STT down")

    h.stt_mock[0] = _FailingStt()
    sig_v, _ = await h.incident_service.submit_distress_signal(
        GUEST_101, "V-1", "G-101", "VOICE", audio_ref="v://clip.wav", audio_duration_sec=10, idempotency_key="K-V"
    )
    v_out = await h.triage_service.enrich_signal("V-1", sig_v.id)
    assert v_out is not None and v_out.signal.triage_status == TriageStatus.FALLBACK
    assert v_out.signal.audio_ref == "v://clip.wav"

    h2 = build_harness()
    stale, _ = await h2.incident_service.submit_distress_signal(
        GUEST_101, "V-1", "G-101", "TEXT", raw_text="Help", idempotency_key="K-STALE"
    )
    fresh, _ = await h2.incident_service.submit_distress_signal(
        GUEST_101, "V-1", "G-101", "TEXT", raw_text="Help", idempotency_key="K-FRESH"
    )
    now = datetime.now(timezone.utc)
    h2.store.signals[stale.id].created_at = now - timedelta(seconds=60)
    h2.store.signals[fresh.id].created_at = now - timedelta(seconds=59)

    r1, r2 = await asyncio.gather(
        h2.triage_service.sweep_stale_pending(60_000, 50, now),
        h2.triage_service.sweep_stale_pending(60_000, 50, now),
    )
    assert len(r1) + len(r2) == 1
    assert h2.store.signals[stale.id].triage_status == TriageStatus.ENRICHED
    assert h2.store.signals[fresh.id].triage_status == TriageStatus.PENDING

    eval_path = Path(__file__).resolve().parents[2] / "data" / "triage-eval-set.json"
    dataset = json.loads(eval_path.read_text(encoding="utf-8"))
    for row in dataset:
        res = classify_by_rules(SignalType.TEXT, row["text"])
        assert res.category.value == row["expectedCategory"]
        assert row["minSeverity"] <= res.severity <= row["maxSeverity"]
