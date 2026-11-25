import { describe, expect, it } from "vitest";
import {
  ScopeViolationError,
  ValidationError,
  VenueNotFoundError,
} from "@/domain/errors";
import { verifyActorToken } from "@/guards/tokenAuth";
import { createTestHarness } from "./helpers/testHarness";

describe("FR-01 Guest Check-in & Identity (RR-1 to RR-6)", () => {
  it("RR-1: checks in guest at V-1, issues scoped token and writes event", async () => {
    const h = createTestHarness();
    const res = await h.guestService.checkIn({
      venueId: "V-1",
      name: "Alice",
      roomCode: "R305",
      mobilityFlag: false,
    });

    expect(res.guest.status).toBe("CHECKED_IN");
    expect(res.guest.venueId).toBe("V-1");
    expect(res.guest.roomCode).toBe("R305");
    const actor = verifyActorToken(res.token);
    expect(actor.venueId).toBe("V-1");
    expect(actor.guestId).toBe(res.guest.id);
    expect(h.store.events.some((e) => e.eventType === "GUEST_CHECKED_IN")).toBe(
      true
    );
  });

  it("RR-2: persists mobilityFlag True", async () => {
    const h = createTestHarness();
    const res = await h.guestService.checkIn({
      venueId: "V-1",
      name: "Bob",
      roomCode: "R305",
      mobilityFlag: true,
    });
    expect(res.guest.mobilityFlag).toBe(true);
    const roster = await h.guestService.listRoster(h.staffV1, "V-1");
    const saved = roster.find((g) => g.id === res.guest.id);
    expect(saved?.mobilityFlag).toBe(true);
  });

  it("RR-3: throws VenueNotFoundError when venue does not exist", async () => {
    const h = createTestHarness();
    const beforeCount = h.store.guests.size;
    await expect(
      h.guestService.checkIn({
        venueId: "99999",
        name: "Alice",
        roomCode: "R305",
      })
    ).rejects.toThrow(VenueNotFoundError);
    expect(h.store.guests.size).toBe(beforeCount);
  });

  it("RR-4: throws ScopeViolationError when room belongs to V-2", async () => {
    const h = createTestHarness();
    const beforeCount = h.store.guests.size;
    await expect(
      h.guestService.checkIn({
        venueId: "V-1",
        name: "Alice",
        roomCode: "R-V2-1",
      })
    ).rejects.toThrow(ScopeViolationError);
    expect(h.store.guests.size).toBe(beforeCount);
  });

  it("RR-5: throws ValidationError on blank name or room", async () => {
    const h = createTestHarness();
    await expect(
      h.guestService.checkIn({
        venueId: "V-1",
        name: "   ",
        roomCode: "R305",
      })
    ).rejects.toThrow(ValidationError);
  });

  it("RR-6: scanning the same QR pass twice is idempotent", async () => {
    const h = createTestHarness();
    const first = await h.guestService.checkIn({
      venueId: "V-1",
      name: "Alice",
      roomCode: "R305",
      qrCode: "QR-UNIQUE-1",
    });
    const second = await h.guestService.checkIn({
      venueId: "V-1",
      name: "Alice",
      roomCode: "R305",
      qrCode: "QR-UNIQUE-1",
    });
    expect(second.guest.id).toBe(first.guest.id);
  });
});
