import { InvalidSignalError } from "./errors";
import { LIMITS, SignalType } from "./types";

export interface ValidatedSignalInput {
  type: SignalType;
  rawText: string | null;
  audioRef: string | null;
  audioDurationSec: number | null;
}

const VALID_SIGNAL_TYPES = new Set<SignalType>(["SOS", "TEXT", "VOICE"]);

export function countUnicodeCharacters(value: string): number {
  return Array.from(value).length;
}

export function validateDistressSignalInput(input: {
  type: string;
  rawText?: string | null;
  audioRef?: string | null;
  audioDurationSec?: number | null;
  audioByteLength?: number | null;
}): ValidatedSignalInput {
  if (!VALID_SIGNAL_TYPES.has(input.type as SignalType)) {
    throw new InvalidSignalError(`Unsupported signal type: ${input.type}`);
  }

  const type = input.type as SignalType;

  if (type === "SOS") {
    const text = input.rawText ?? null;
    if (text !== null && countUnicodeCharacters(text) > LIMITS.MAX_TEXT_LENGTH) {
      throw new InvalidSignalError(
        `SOS text exceeds maximum length of ${LIMITS.MAX_TEXT_LENGTH} characters`
      );
    }
    return {
      type,
      rawText: text,
      audioRef: null,
      audioDurationSec: null,
    };
  }

  if (type === "TEXT") {
    const rawText = input.rawText;
    if (typeof rawText !== "string" || rawText.trim().length === 0) {
      throw new InvalidSignalError("TEXT signal requires non-empty text");
    }
    const charCount = countUnicodeCharacters(rawText);
    if (charCount > LIMITS.MAX_TEXT_LENGTH) {
      throw new InvalidSignalError(
        `TEXT signal exceeds maximum length of ${LIMITS.MAX_TEXT_LENGTH} characters`
      );
    }
    return {
      type,
      rawText,
      audioRef: null,
      audioDurationSec: null,
    };
  }

  const audioRef = input.audioRef;
  if (typeof audioRef !== "string" || audioRef.trim().length === 0) {
    throw new InvalidSignalError("VOICE signal requires an audio reference");
  }
  if (
    typeof input.audioByteLength === "number" &&
    input.audioByteLength <= 0
  ) {
    throw new InvalidSignalError("VOICE signal audio cannot be empty");
  }
  const duration = input.audioDurationSec;
  if (
    typeof duration !== "number" ||
    !Number.isFinite(duration) ||
    duration <= 0
  ) {
    throw new InvalidSignalError("VOICE signal duration must be greater than 0 seconds");
  }
  if (duration > LIMITS.MAX_VOICE_DURATION_SEC) {
    throw new InvalidSignalError(
      `VOICE signal exceeds maximum duration of ${LIMITS.MAX_VOICE_DURATION_SEC} seconds`
    );
  }

  return {
    type,
    rawText: input.rawText ?? null,
    audioRef: audioRef.trim(),
    audioDurationSec: duration,
  };
}
