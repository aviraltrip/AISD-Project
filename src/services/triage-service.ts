import crypto from "node:crypto";
import { GuestNotFoundError, VenueNotFoundError } from "@/domain/errors";
import { validateSignalInput } from "@/domain/signal-validation";
import { classifyByRules, validateProviderTriageOutput } from "@/domain/triage-rules";
import type { Actor, DistressSignal, TriageStatus } from "@/domain/types";
import { enforceScope, normalizeIdempotencyKey } from "@/guards";
import type { TranscriptionProvider, TriageProvider } from "@/ports/providers";
import type { Repositories } from "@/ports/repositories";

export const STALE_PENDING_SECONDS = 60;

/**
 * FR-02 (Persist-first distress ingestion) & FR-03 (Triage, fallback & SKIP LOCKED sweeper).
 * ADR-001: Signal is always committed to DB before any AI/STT provider call.
 */
export class TriageService {
  constructor(
    private readonly repos: Repositories,
    private readonly triageProvider?: TriageProvider | null,
    private readonly transcriptionProvider?: TranscriptionProvider | null,
  ) {}

  async submitDistress(params: {
    actor: Actor;
    venueId: string;
    guestId: string;
    type: string;
    rawText?: string | null;
    audioRef?: string | null;
    audioDurationSec?: number | null;
    idempotencyKey?: string | null;
  }): Promise<{ signal: DistressSignal; created: boolean }> {
    await enforceScope({
      actor: params.actor,
      allowedRoles: ["GUEST", "STAFF", "SYSTEM"],
      venueId: params.venueId,
      repos: this.repos,
      guestId: params.guestId,
    });

    const venue = await this.repos.venues.findById(params.venueId);
    if (!venue) throw new VenueNotFoundError(`Venue '${params.venueId}' not found`);

    const guest = await this.repos.guests.findById(params.venueId, params.guestId);
    if (!guest) throw new GuestNotFoundError(`Guest '${params.guestId}' not found`);

    const validated = validateSignalInput({
      type: params.type,
      rawText: params.rawText,
      audioRef: params.audioRef,
      audioDurationSec: params.audioDurationSec,
    });

    const idempotencyKey = normalizeIdempotencyKey(params.idempotencyKey);
    const provisional = classifyByRules(validated.type, validated.rawText);
    const now = new Date();

    return this.repos.withTransaction(async (tx) => {
      const existing = await tx.signals.findByIdempotencyKey(params.venueId, idempotencyKey);
      if (existing) {
        return { signal: existing, created: false };
      }

      const activeIncident = await tx.incidents.findActiveByVenue(params.venueId);
      const signalId = `SIG-${crypto.randomUUID().slice(0, 8)}`;

      const { signal, created } = await tx.signals.createPersistFirst({
        id: signalId,
        venueId: params.venueId,
        incidentId: activeIncident?.id ?? null,
        guestId: params.guestId,
        type: validated.type,
        rawText: validated.rawText,
        audioRef: validated.audioRef,
        audioDurationSec: validated.audioDurationSec,
        transcript: null,
        language: provisional.language,
        triageStatus: "PENDING",
        severity: provisional.severity,
        provisionalSeverity: provisional.severity,
        category: provisional.category,
        provisionalCategory: provisional.category,
        idempotencyKey,
        createdAt: now,
        triagedAt: null,
      });

      if (created) {
        if (guest.status === "CHECKED_IN") {
          await tx.guests.updateStatus(params.venueId, guest.id, "NEEDS_HELP");
        }
        await tx.audit.append({
          id: `EVT-${crypto.randomUUID()}`,
          venueId: params.venueId,
          incidentId: activeIncident?.id ?? null,
          eventType: "SIGNAL_PERSISTED",
          actorType: params.actor.role,
          actorId: params.actor.id,
          payloadJson: {
            signalId: signal.id,
            type: signal.type,
            triageStatus: signal.triageStatus,
            provisionalSeverity: signal.provisionalSeverity,
          },
          createdAt: now,
        });
      }

      return { signal, created };
    });
  }

  async enrichSignal(
    venueId: string,
    signalId: string,
  ): Promise<{ signal: DistressSignal; degraded: boolean }> {
    const signal = await this.repos.signals.findById(venueId, signalId);
    if (!signal) {
      throw new GuestNotFoundError(`Signal '${signalId}' not found`);
    }
    if (signal.triageStatus !== "PENDING") {
      return { signal, degraded: signal.triageStatus === "FALLBACK" };
    }

    let textForTriage = signal.rawText ?? "";
    let transcript = signal.transcript;
    let degraded = false;

    if (signal.type === "VOICE" && signal.audioRef) {
      if (!this.transcriptionProvider) {
        degraded = true;
      } else {
        try {
          const stt = await this.transcriptionProvider.transcribe({ audioRef: signal.audioRef });
          transcript = stt.transcript;
          textForTriage = stt.transcript;
        } catch {
          degraded = true;
        }
      }
    }

    let finalTriage = classifyByRules(signal.type, textForTriage);
    let triageStatus: TriageStatus = "FALLBACK";

    if (!degraded && this.triageProvider && textForTriage.trim().length > 0) {
      try {
        const raw = await this.triageProvider.triage({
          text: textForTriage,
          languageHint: signal.language,
        });
        const validated = validateProviderTriageOutput(raw);
        if (validated) {
          finalTriage = validated;
          triageStatus = "ENRICHED";
        } else {
          degraded = true;
          triageStatus = "FALLBACK";
        }
      } catch {
        degraded = true;
        triageStatus = "FALLBACK";
      }
    } else if (!degraded && signal.type === "SOS" && this.triageProvider) {
      triageStatus = "ENRICHED";
    } else {
      degraded = true;
      triageStatus = "FALLBACK";
    }

    const now = new Date();
    const updated = await this.repos.withTransaction(async (tx) => {
      const saved = await tx.signals.updateTriage({
        venueId,
        signalId,
        triageStatus,
        severity: finalTriage.severity,
        category: finalTriage.category,
        language: finalTriage.language,
        transcript,
        triagedAt: now,
      });
      await tx.audit.append({
        id: `EVT-${crypto.randomUUID()}`,
        venueId,
        incidentId: signal.incidentId,
        eventType: triageStatus === "ENRICHED" ? "SIGNAL_ENRICHED" : "SIGNAL_FALLBACK",
        actorType: "SYSTEM",
        actorId: "triage-worker",
        payloadJson: {
          signalId,
          triageStatus,
          severity: finalTriage.severity,
          category: finalTriage.category,
          degraded,
        },
        createdAt: now,
      });
      return saved!;
    });

    return { signal: updated, degraded };
  }

  async sweepStalePending(now = new Date(), thresholdSec = STALE_PENDING_SECONDS): Promise<number> {
    const cutoff = new Date(now.getTime() - thresholdSec * 1000);
    const stale = await this.repos.signals.claimStalePending(cutoff, 25);
    let processed = 0;
    for (const sig of stale) {
      await this.enrichSignal(sig.venueId, sig.id);
      processed += 1;
    }
    return processed;
  }

  async listSignals(actor: Actor, venueId: string): Promise<DistressSignal[]> {
    await enforceScope({
      actor,
      allowedRoles: ["STAFF", "AGENT", "SYSTEM"],
      venueId,
      repos: this.repos,
    });
    return this.repos.signals.listByVenue(venueId);
  }
}
