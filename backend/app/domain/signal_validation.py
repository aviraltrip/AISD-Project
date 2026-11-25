from __future__ import annotations

import math
from dataclasses import dataclass

from .errors import InvalidSignalError
from .types import Limits, SignalType


@dataclass(frozen=True)
class ValidatedSignalInput:
    type: SignalType
    raw_text: str | None
    audio_ref: str | None
    audio_duration_sec: float | None


def validate_distress_signal_input(
    signal_type: str,
    raw_text: str | None = None,
    audio_ref: str | None = None,
    audio_duration_sec: float | None = None,
    audio_byte_length: int | None = None,
) -> ValidatedSignalInput:
    try:
        parsed_type = SignalType(signal_type)
    except ValueError as exc:
        raise InvalidSignalError(f"Unsupported signal type: {signal_type}") from exc

    if parsed_type == SignalType.SOS:
        if raw_text is not None and len(raw_text) > Limits.MAX_TEXT_LENGTH:
            raise InvalidSignalError(
                f"SOS text exceeds maximum length of {Limits.MAX_TEXT_LENGTH} characters"
            )
        return ValidatedSignalInput(
            type=parsed_type,
            raw_text=raw_text,
            audio_ref=None,
            audio_duration_sec=None,
        )

    if parsed_type == SignalType.TEXT:
        if not isinstance(raw_text, str) or len(raw_text.strip()) == 0:
            raise InvalidSignalError("TEXT signal requires non-empty text")
        if len(raw_text) > Limits.MAX_TEXT_LENGTH:
            raise InvalidSignalError(
                f"TEXT signal exceeds maximum length of {Limits.MAX_TEXT_LENGTH} characters"
            )
        return ValidatedSignalInput(
            type=parsed_type,
            raw_text=raw_text,
            audio_ref=None,
            audio_duration_sec=None,
        )

    if not isinstance(audio_ref, str) or len(audio_ref.strip()) == 0:
        raise InvalidSignalError("VOICE signal requires an audio reference")
    if audio_byte_length is not None and audio_byte_length <= 0:
        raise InvalidSignalError("VOICE signal audio cannot be empty")
    if (
        audio_duration_sec is None
        or not math.isfinite(audio_duration_sec)
        or audio_duration_sec <= 0
    ):
        raise InvalidSignalError("VOICE signal duration must be greater than 0 seconds")
    if audio_duration_sec > Limits.MAX_VOICE_DURATION_SEC:
        raise InvalidSignalError(
            f"VOICE signal exceeds maximum duration of {Limits.MAX_VOICE_DURATION_SEC} seconds"
        )

    return ValidatedSignalInput(
        type=parsed_type,
        raw_text=raw_text,
        audio_ref=audio_ref.strip(),
        audio_duration_sec=float(audio_duration_sec),
    )
