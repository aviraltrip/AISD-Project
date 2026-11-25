import { describe, expect, it } from "vitest";
import { InvalidSignalError, ScopeViolationError } from "@/domain/errors";
import { Actor } from "@/domain/types";
import { createTestHarness } from "./helpers/testHarness";

const guest101: Actor = {
  role: "GUEST",
  id: "G-101",
  venueId: "V-1",
  guestId: "G-101",
};

describe("FR-02 Distress Ingestion (RR-7 to RR-25, BV-1 to BV-15)", () => {
  it("RR-7: SOS saves PENDING with provisional severity and transitions guest to NEEDS_HELP", async () => {
    const h = createTestHarness();
    const res = await h.incidentService.submitDistressSignal(guest101, {
      venueId: "V-1",
      guestId: "G-101",
      type: "SOS",
      idempotencyKey: "K-001",
    });

    expect(res.created).toBe(true);
    expect(res.signal.triageStatus).toBe("PENDING");
    expect(res.signal.provisionalSeverity).toBeGreaterThanOrEqual(1);
    expect(res.signal.provisionalSeverity).toBeLessThanOrEqual(5);
    expect(h.store.guests.get("G-101")?.status).toBe("NEEDS_HELP");
  });

  it("RR-8 & RR-9: TEXT saved PENDING and DB INSERT happens before any AI/STT call", async () => {
    const h = createTestHarness();
    const res = await h.incidentService.submitDistressSignal(guest101, {
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: "Smoke in my room",
      idempotencyKey: "K-001",
    });

    expect(res.signal.rawText).toBe("Smoke in my room");
    expect(res.signal.triageStatus).toBe("PENDING");
    expect(h.callOrder).toEqual(["DB_INSERT_SIGNAL"]);
  });

  it("RR-10: VOICE saves audio reference before STT", async () => {
    const h = createTestHarness();
    const res = await h.incidentService.submitDistressSignal(guest101, {
      venueId: "V-1",
      guestId: "G-101",
      type: "VOICE",
      audioRef: "voice://clip-1.wav",
      audioDurationSec: 10,
      audioByteLength: 1024,
      idempotencyKey: "K-VOICE-1",
    });

    expect(res.signal.audioRef).toBe("voice://clip-1.wav");
    expect(res.signal.transcript).toBeNull();
    expect(res.signal.triageStatus).toBe("PENDING");
  });

  it("RR-11 & RR-12: preserves Hindi and Kannada Unicode text byte-for-byte", async () => {
    const h = createTestHarness();
    const hindi = "मेरे कमरे में आग लगी है";
    const kannada = "ನನ್ನ ಕೋಣೆಯಲ್ಲಿ ಬೆಂಕಿ ಇದೆ";

    const rHi = await h.incidentService.submitDistressSignal(guest101, {
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: hindi,
      idempotencyKey: "K-HI",
    });
    const rKn = await h.incidentService.submitDistressSignal(guest101, {
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: kannada,
      idempotencyKey: "K-KN",
    });

    expect(rHi.signal.rawText).toBe(hindi);
    expect(rKn.signal.rawText).toBe(kannada);
  });

  it("RR-13 to RR-17 & BV-1 to BV-11: rejects invalid signal types, empty/too-long text, empty/too-long voice", async () => {
    const h = createTestHarness();
    const before = h.store.signals.size;

    await expect(
      h.incidentService.submitDistressSignal(guest101, {
        venueId: "V-1",
        guestId: "G-101",
        type: "PHONE",
      })
    ).rejects.toThrow(InvalidSignalError);

    await expect(
      h.incidentService.submitDistressSignal(guest101, {
        venueId: "V-1",
        guestId: "G-101",
        type: "TEXT",
        rawText: "   ",
      })
    ).rejects.toThrow(InvalidSignalError);

    await expect(
      h.incidentService.submitDistressSignal(guest101, {
        venueId: "V-1",
        guestId: "G-101",
        type: "TEXT",
        rawText: "a".repeat(1001),
      })
    ).rejects.toThrow(InvalidSignalError);

    await expect(
      h.incidentService.submitDistressSignal(guest101, {
        venueId: "V-1",
        guestId: "G-101",
        type: "VOICE",
        audioRef: "voice://empty.wav",
        audioDurationSec: 5,
        audioByteLength: 0,
      })
    ).rejects.toThrow(InvalidSignalError);

    await expect(
      h.incidentService.submitDistressSignal(guest101, {
        venueId: "V-1",
        guestId: "G-101",
        type: "VOICE",
        audioRef: "voice://long.wav",
        audioDurationSec: 60.1,
        audioByteLength: 100,
      })
    ).rejects.toThrow(InvalidSignalError);

    expect(h.store.signals.size).toBe(before);
  });

  it("BV-7: counts 1000 Devanagari characters as valid", async () => {
    const h = createTestHarness();
    const hindi1000 = "अ".repeat(1000);
    const res = await h.incidentService.submitDistressSignal(guest101, {
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: hindi1000,
      idempotencyKey: "K-HI-1000",
    });
    expect(res.signal.rawText).toBe(hindi1000);
  });

  it("RR-18 to RR-20: idempotency key replay, different payload with same key, and missing key", async () => {
    const h = createTestHarness();
    const first = await h.incidentService.submitDistressSignal(guest101, {
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: "Smoke",
      idempotencyKey: "K-REPLAY",
    });
    const second = await h.incidentService.submitDistressSignal(guest101, {
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: "Different text",
      idempotencyKey: "K-REPLAY",
    });
    expect(second.created).toBe(false);
    expect(second.signal.id).toBe(first.signal.id);

    const noKey = await h.incidentService.submitDistressSignal(guest101, {
      venueId: "V-1",
      guestId: "G-101",
      type: "SOS",
      idempotencyKey: "",
    });
    expect(noKey.created).toBe(true);
    expect(noKey.signal.idempotencyKey.startsWith("srv-")).toBe(true);
  });

  it("RR-22 & RR-23: stores XSS payload as inert text and accepts signal when no incident is ACTIVE", async () => {
    const h = createTestHarness({ seedActiveIncident: false });
    const res = await h.incidentService.submitDistressSignal(guest101, {
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: "<script>alert(1)</script>",
      idempotencyKey: "K-XSS",
    });
    expect(res.signal.rawText).toBe("<script>alert(1)</script>");
    expect(res.signal.incidentId).toBeNull();
  });

  it("RR-24 & RR-25: rolls back on DB failure and blocks cross-guest submission", async () => {
    const h = createTestHarness();
    h.store.failNextEventInsert = true;
    await expect(
      h.incidentService.submitDistressSignal(guest101, {
        venueId: "V-1",
        guestId: "G-101",
        type: "SOS",
        idempotencyKey: "K-FAIL",
      })
    ).rejects.toThrow();
    expect(h.store.signals.size).toBe(0);

    await expect(
      h.incidentService.submitDistressSignal(guest101, {
        venueId: "V-1",
        guestId: "G-102",
        type: "SOS",
        idempotencyKey: "K-CROSS",
      })
    ).rejects.toThrow(ScopeViolationError);
  });
});
