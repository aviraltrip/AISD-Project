import crypto from "crypto";
import {
  classifyByRules,
  validateProviderTriageOutput,
} from "@/domain/triageRules";
import { DistressSignal, LIMITS } from "@/domain/types";
import {
  TranscriptionProvider,
  TriageProvider,
} from "@/ports/providers";
import { Repositories } from "@/ports/repositories";

export interface TriageOutcome {
  signal: DistressSignal;
  degradedMode: boolean;
  reason?: string;
}

export class TriageService {
  constructor(
    private readonly repos: Repositories,
    private readonly triageProvider: TriageProvider | null,
    private readonly transcriptionProvider: TranscriptionProvider | null
  ) {}

  async enrichSignal(
    venueId: string,
    signalId: string,
    timeoutMs: number = LIMITS.TRIAGE_PROVIDER_TIMEOUT_MS
  ): Promise<TriageOutcome | null> {
    const signal = await this.repos.signals.findById(venueId, signalId);
    if (!signal) {
      return null;
    }
    if (signal.triageStatus !== "PENDING") {
      return {
        signal,
        degradedMode: signal.triageStatus === "FALLBACK",
      };
    }

    let textForTriage = signal.rawText ?? "";
    let transcript: string | null = signal.transcript ?? null;
    let degradedMode = false;
    let degradedReason: string | undefined;

    if (signal.type === "VOICE" && signal.audioRef) {
      if (!this.transcriptionProvider) {
        degradedMode = true;
        degradedReason = "Transcription provider unavailable";
      } else {
        try {
          const stt = await Promise.race([
            this.transcriptionProvider.transcribe({
              audioRef: signal.audioRef,
              timeoutMs,
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error("STT timeout")), timeoutMs)
            ),
          ]);
          transcript = stt.transcript;
          textForTriage = stt.transcript;
        } catch (error) {
          degradedMode = true;
          degradedReason =
            error instanceof Error ? error.message : "Transcription failed";
        }
      }
    }

    if (degradedMode) {
      return this.applyFallback(signal, transcript, degradedReason);
    }

    if (!this.triageProvider || textForTriage.trim().length === 0) {
      return this.applyFallback(
        signal,
        transcript,
        !this.triageProvider ? "Triage provider unavailable" : "Empty text"
      );
    }

    try {
      const rawResult = await Promise.race([
        this.triageProvider.triage({
          text: textForTriage,
          languageHint: signal.language,
          timeoutMs,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Triage timeout")), timeoutMs)
        ),
      ]);

      const validated = validateProviderTriageOutput(rawResult);
      if (!validated) {
        return this.applyFallback(
          signal,
          transcript,
          "Invalid triage output schema"
        );
      }

      const updated = await this.repos.uow.runInTransaction(async (ctx) => {
        const row = await this.repos.signals.updateTriage(
          signal.venueId,
          signal.id,
          {
            triageStatus: "ENRICHED",
            severity: validated.severity,
            category: validated.category,
            language: validated.language,
            transcript,
            triagedAt: new Date(),
          },
          ctx
        );
        if (!row) {
          return null;
        }

        await this.repos.audit.appendEvent(
          {
            id: `evt-${crypto.randomUUID()}`,
            venueId: signal.venueId,
            incidentId: signal.incidentId ?? null,
            eventType: "SIGNAL_TRIAGED",
            actorType: "SYSTEM",
            actorId: "triage-service",
            payload: {
              signalId: row.id,
              triageStatus: "ENRICHED",
              provisionalSeverity: signal.provisionalSeverity,
              finalSeverity: row.severity,
              provisionalCategory: signal.provisionalCategory,
              finalCategory: row.category,
            },
          },
          ctx
        );

        return row;
      });

      return updated
        ? { signal: updated, degradedMode: false }
        : { signal, degradedMode: false };
    } catch (error) {
      return this.applyFallback(
        signal,
        transcript,
        error instanceof Error ? error.message : "Triage provider failed"
      );
    }
  }

  private async applyFallback(
    signal: DistressSignal,
    transcript: string | null,
    reason?: string
  ): Promise<TriageOutcome> {
    const fallback = classifyByRules(
      signal.type,
      transcript ?? signal.rawText
    );

    const updated = await this.repos.uow.runInTransaction(async (ctx) => {
      const row = await this.repos.signals.updateTriage(
        signal.venueId,
        signal.id,
        {
          triageStatus: "FALLBACK",
          severity: fallback.severity,
          category: fallback.category,
          language: fallback.language,
          transcript,
          triagedAt: new Date(),
        },
        ctx
      );
      if (!row) {
        return null;
      }

      await this.repos.audit.appendEvent(
        {
          id: `evt-${crypto.randomUUID()}`,
          venueId: signal.venueId,
          incidentId: signal.incidentId ?? null,
          eventType: "SIGNAL_TRIAGED",
          actorType: "SYSTEM",
          actorId: "triage-fallback",
          payload: {
            signalId: row.id,
            triageStatus: "FALLBACK",
            provisionalSeverity: signal.provisionalSeverity,
            finalSeverity: row.severity,
            reason: reason ?? "Provider fallback",
          },
        },
        ctx
      );

      return row;
    });

    return {
      signal: updated ?? signal,
      degradedMode: true,
      reason,
    };
  }

  async sweepStalePending(
    staleThresholdMs = LIMITS.STALE_PENDING_THRESHOLD_MS,
    limit = 50,
    nowMs = Date.now()
  ): Promise<TriageOutcome[]> {
    const staleBefore = new Date(nowMs - staleThresholdMs);
    const claimed = await this.repos.signals.claimStalePending(
      staleBefore,
      limit
    );

    const outcomes: TriageOutcome[] = [];
    for (const signal of claimed) {
      const result = await this.enrichSignal(signal.venueId, signal.id);
      if (result) {
        outcomes.push(result);
      }
    }
    return outcomes;
  }
}
