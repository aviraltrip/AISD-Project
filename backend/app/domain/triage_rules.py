from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from .types import IncidentType, Limits, SignalType


@dataclass(frozen=True)
class TriageClassification:
    severity: int
    category: IncidentType
    language: str


FIRE_KEYWORDS = (
    "fire",
    "smoke",
    "flame",
    "flames",
    "burn",
    "burning",
    "explosion",
    "gas leak",
    "आग",
    "धुआं",
    "धुआँ",
    "जल",
    "ಬೆಂಕಿ",
    "ಹೊಗೆ",
    "ಉರಿ",
)

MEDICAL_KEYWORDS = (
    "hurt",
    "injured",
    "injury",
    "bleeding",
    "blood",
    "unconscious",
    "fainted",
    "chest pain",
    "heart",
    "breathe",
    "breathing",
    "asthma",
    "ambulance",
    "doctor",
    "medical",
    "चोट",
    "खून",
    "बेहोश",
    "सांस",
    "दिल",
    "दर्द",
    "एम्बुलेंस",
    "ಗಾಯ",
    "ರಕ್ತ",
    "ಪ್ರಜ್ಞೆ",
    "ಉಸಿರು",
    "ನೋವು",
    "ಆಂಬ್ಯುಲೆನ್ಸ್",
)

SECURITY_KEYWORDS = (
    "attack",
    "attacker",
    "weapon",
    "gun",
    "knife",
    "intruder",
    "threat",
    "fight",
    "violence",
    "trapped",
    "locked",
    "police",
    "हथियार",
    "हमला",
    "चाकू",
    "बंदूक",
    "पुलिस",
    "फंसा",
    "ದಾಳಿ",
    "ಆಯುಧ",
    "ಚಾಕು",
    "ಪೊಲೀಸ್",
    "ಸಿಕ್ಕಿಹಾಕಿಕೊಂಡ",
)

HIGH_URGENCY_KEYWORDS = (
    "trapped",
    "unconscious",
    "bleeding",
    "explosion",
    "gun",
    "knife",
    "can't breathe",
    "cannot breathe",
    "spreading",
    "आग लगी",
    "बेहोश",
    "खून",
    "ಬೆಂಕಿ ಇದೆ",
    "ಪ್ರಜ್ಞೆ",
    "ರಕ್ತ",
)


def detect_language(text: str) -> str:
    if re.search(r"[\u0900-\u097F]", text):
        return "HI"
    if re.search(r"[\u0C80-\u0CFF]", text):
        return "KN"
    return "EN"


def _includes_any(normalized_text: str, keywords: tuple[str, ...]) -> bool:
    return any(kw in normalized_text for kw in keywords)


def classify_by_rules(
    signal_type: SignalType,
    text: str | None = None,
) -> TriageClassification:
    if signal_type == SignalType.SOS and (not text or len(text.strip()) == 0):
        return TriageClassification(
            severity=4,
            category=IncidentType.GENERAL,
            language="EN",
        )

    content = (text or "").strip()
    if len(content) == 0:
        return TriageClassification(
            severity=3 if signal_type == SignalType.VOICE else 2,
            category=IncidentType.GENERAL,
            language="EN",
        )

    lower = content.lower()
    language = detect_language(content)
    category = IncidentType.GENERAL
    base_severity = 2

    if _includes_any(lower, FIRE_KEYWORDS):
        category = IncidentType.FIRE
        base_severity = 4
    elif _includes_any(lower, MEDICAL_KEYWORDS):
        category = IncidentType.MEDICAL
        base_severity = 4
    elif _includes_any(lower, SECURITY_KEYWORDS):
        category = IncidentType.SECURITY
        base_severity = 4

    if _includes_any(lower, HIGH_URGENCY_KEYWORDS):
        base_severity = min(Limits.MAX_SEVERITY, base_severity + 1)

    clamped = max(Limits.MIN_SEVERITY, min(Limits.MAX_SEVERITY, base_severity))
    return TriageClassification(severity=clamped, category=category, language=language)


def validate_provider_triage_output(output: Any) -> TriageClassification | None:
    if not isinstance(output, dict):
        return None

    severity = output.get("severity")
    category_raw = output.get("category")
    language_raw = output.get("language")

    if (
        isinstance(severity, bool)
        or not isinstance(severity, int)
        or severity < Limits.MIN_SEVERITY
        or severity > Limits.MAX_SEVERITY
    ):
        return None

    if not isinstance(category_raw, str):
        return None
    try:
        category = IncidentType(category_raw.upper())
    except ValueError:
        return None

    language = (
        language_raw.strip().upper()
        if isinstance(language_raw, str) and len(language_raw.strip()) > 0
        else "EN"
    )

    return TriageClassification(
        severity=severity,
        category=category,
        language=language,
    )
