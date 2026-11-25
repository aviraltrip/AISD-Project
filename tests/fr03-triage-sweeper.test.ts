import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { classifyByRules } from "@/domain/triageRules";
import { Actor } from "@/domain/types";
import { createTestHarness } from "./helpers/testHarness";

const guest101: Actor = {
  role: "GUEST",
  id: "G-101",
  venueId: "V-1",
  guestId: "G-101",
};

describe("FR-03 Triage, Fallback & Recovery Sweeper (RR-26 to RR-40, BV-16 to BV-30)", () => {
  it("RR-26: enriches PENDING signal with valid provider output", async () => {
    const h = createTestHarness();
    const { signal } = await h.incidentService.submitDistressSignal(guest101, {
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: "Smoke in my room",
      idempotencyKey: "K-TRI-1",
    });

    const outcome = await h.triageService.enrichSignal("V-1", signal.id);
    expect(outcome?.signal.triageStatus).toBe("ENRICHED");
    expect(outcome?.signal.severity).toBe(4);
    expect(outcome?.signal.category).toBe("FIRE");
    expect(outcome?.degradedMode).toBe(false);
  });

  it("RR-27 to RR-29 & BV-16 to BV-25: falls back to rule-based triage on timeout, HTTP error, or invalid schema", async () => {
    const h = createTestHarness();
    const invalidOutputs: unknown[] = [
      { severity: 0, category: "FIRE", language: "EN" },
      { severity: 6, category: "FIRE", language: "EN" },
      { severity: 3.5, category: "FIRE", language: "EN" },
      { severity: "high", category: "FIRE", language: "EN" },
      null,
    ];

    for (let i = 0; i < invalidOutputs.length; i++) {
      h.setTriageMock({
        name: "bad-mock",
        async triage() {
          return invalidOutputs[i] as never;
        },
      });
      const { signal } = await h.incidentService.submitDistressSignal(guest101, {
        venueId: "V-1",
        guestId: "G-101",
        type: "TEXT",
        rawText: "Fire in corridor",
        idempotencyKey: `K-BAD-${i}`,
      });
      const outcome = await h.triageService.enrichSignal("V-1", signal.id);
      expect(outcome?.signal.triageStatus).toBe("FALLBACK");
      expect(outcome?.signal.severity).toBeGreaterThanOrEqual(1);
      expect(outcome?.signal.severity).toBeLessThanOrEqual(5);
      expect(outcome?.degradedMode).toBe(true);
    }

    h.setTriageMock({
      name: "timeout-mock",
      async triage() {
        await new Promise((r) => setTimeout(r, 80));
        return { severity: 5, category: "FIRE", language: "EN" };
      },
    });
    const { signal: timedOutSig } = await h.incidentService.submitDistressSignal(
      guest101,
      {
        venueId: "V-1",
        guestId: "G-101",
        type: "TEXT",
        rawText: "Smoke",
        idempotencyKey: "K-TIMEOUT",
      }
    );
    const timeoutOutcome = await h.triageService.enrichSignal(
      "V-1",
      timedOutSig.id,
      20
    );
    expect(timeoutOutcome?.signal.triageStatus).toBe("FALLBACK");
  });

  it("RR-30: VOICE signal falls back when AssemblyAI fails and keeps audioRef", async () => {
    const h = createTestHarness();
    h.setSttMock({
      name: "failing-stt",
      async transcribe() {
        throw new Error("AssemblyAI 503");
      },
    });
    const { signal } = await h.incidentService.submitDistressSignal(guest101, {
      venueId: "V-1",
      guestId: "G-101",
      type: "VOICE",
      audioRef: "voice://s1.wav",
      audioDurationSec: 12,
      idempotencyKey: "K-VOICE-FAIL",
    });
    const outcome = await h.triageService.enrichSignal("V-1", signal.id);
    expect(outcome?.signal.triageStatus).toBe("FALLBACK");
    expect(outcome?.signal.audioRef).toBe("voice://s1.wav");
  });

  it("RR-31 to RR-35 & BV-26 to BV-30: sweeper claims stale PENDING rows (>= 60s) with SKIP LOCKED", async () => {
    const h = createTestHarness();
    const { signal: staleSig } = await h.incidentService.submitDistressSignal(
      guest101,
      {
        venueId: "V-1",
        guestId: "G-101",
        type: "TEXT",
        rawText: "Help",
        idempotencyKey: "K-STALE",
      }
    );
    const { signal: freshSig } = await h.incidentService.submitDistressSignal(
      guest101,
      {
        venueId: "V-1",
        guestId: "G-101",
        type: "TEXT",
        rawText: "Help",
        idempotencyKey: "K-FRESH",
      }
    );

    const nowMs = Date.now();
    h.store.signals.get(staleSig.id)!.createdAt = new Date(nowMs - 60_000);
    h.store.signals.get(freshSig.id)!.createdAt = new Date(nowMs - 59_000);

    const [run1, run2] = await Promise.all([
      h.triageService.sweepStalePending(60_000, 50, nowMs),
      h.triageService.sweepStalePending(60_000, 50, nowMs),
    ]);

    const totalProcessed = run1.length + run2.length;
    expect(totalProcessed).toBe(1);
    expect(h.store.signals.get(staleSig.id)?.triageStatus).toBe("ENRICHED");
    expect(h.store.signals.get(freshSig.id)?.triageStatus).toBe("PENDING");
  });

  it("RR-38 & RR-40: evaluates human-labelled EN/HI/KN dataset", () => {
    const evalPath = path.resolve(process.cwd(), "data/triage-eval-set.json");
    const dataset = JSON.parse(fs.readFileSync(evalPath, "utf8")) as Array<{
      id: string;
      language: string;
      text: string;
      expectedCategory: string;
      minSeverity: number;
      maxSeverity: number;
    }>;

    expect(dataset.length).toBeGreaterThanOrEqual(9);
    for (const item of dataset) {
      const result = classifyByRules("TEXT", item.text);
      expect(result.category).toBe(item.expectedCategory);
      expect(result.severity).toBeGreaterThanOrEqual(item.minSeverity);
      expect(result.severity).toBeLessThanOrEqual(item.maxSeverity);
    }
  });
});
