import { InvalidSignalError } from "./errors";
import type { SignalType } from "./types";

export const MAX_TEXT_LENGTH = 1000;
export const MAX_VOICE_DURATION_SEC = 60;

export interface ValidatedSignalInput {
  type: SignalType;
  rawText: string | null;
  audioRef: string | null;
  audioDurationSec: number | null;
}

/**
 * FR-02: Validate distress signal payload before persist-first write.
 * Counts Unicode code points (not UTF-16 code units) for multilingual text (BV-7).
 */
export function validateSignalInput(input: {
  type: string;
  rawText?: string | null;
  audioRef?: string | null;
  audioDurationSec?: number | null;
}): ValidatedSignalInput {
  const upper = typeof input.type === "string" ? input.type.trim().toUpperCase() : "";
  if (upper !== "SOS" && upper !== "TEXT" && upper !== "VOICE") {
    throw new InvalidSignalError(`Unsupported signal type: '${input.type}'`);
  }

  if (upper === "SOS") {
    return {
      type: "SOS",
      rawText: input.rawText?.trim() || "SOS Emergency Triggered",
      audioRef: null,
      audioDurationSec: null,
    };
  }

  if (upper === "TEXT") {
    const raw = input.rawText ?? "";
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new InvalidSignalError("TEXT distress signal cannot be empty or whitespace");
    }
    const codePointLength = Array.from(raw).length;
    if (codePointLength > MAX_TEXT_LENGTH) {
      throw new InvalidSignalError(
        `TEXT distress signal exceeds maximum length of ${MAX_TEXT_LENGTH} characters`,
      );
    }
    return {
      type: "TEXT",
      rawText: raw,
      audioRef: null,
      audioDurationSec: null,
    };
  }

  // VOICE
  const audioRef = input.audioRef?.trim() ?? "";
  const dur = input.audioDurationSec;
  if (!audioRef) {
    throw new InvalidSignalError("VOICE distress signal requires an audio reference");
  }
  if (typeof dur !== "number" || !Number.isFinite(dur) || dur <= 0) {
    throw new InvalidSignalError("VOICE distress signal duration must be greater than 0 seconds");
  }
  if (dur > MAX_VOICE_DURATION_SEC) {
    throw new InvalidSignalError(
      `VOICE distress signal exceeds maximum duration of ${MAX_VOICE_DURATION_SEC} seconds`,
    );
  }
  return {
    type: "VOICE",
    rawText: input.rawText ?? null,
    audioRef,
    audioDurationSec: dur,
  };
}

/**
 * EP-2M / RR-22: Escape HTML/script tags for safe display while preserving raw text.
 */
export function escapeUntrustedText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
