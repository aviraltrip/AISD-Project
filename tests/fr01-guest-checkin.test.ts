import { describe, expect, it } from "vitest";
import {
  ScopeViolationError,
  ValidationError,
  VenueNotFoundError,
} from "@/domain/errors";
import { resolveAndAuthorize } from "@/guards/scopeGuard";
import { verifyActorToken } from "@/guards/tokenAuth";
import { createTestHarness } from "./helpers/testHarness";

describe("FR-01 Guest Check-in & Identity (EP-1A to EP-1F, RR-1 to RR-6, UJ-1)", () => {
  it("RR-1 / EP-1A: checks in guest at V-1 with CHECKED_IN status, issues scoped token, and logs UTC audit event", async () => {
    const h = createTestHarness();
    const before = new Date();
    const res = await h.guestService.checkIn({
      venueId: "V-1",
      name: "Alice",
      roomCode: "R305",
      mobilityFlag: false,
    });
    const after = new Date();

    expect(res.guest.status).toBe("CHECKED_IN");
    expect(res.guest.venueId).toBe("V-1");
    expect(res.guest.roomCode).toBe("R305");
    expect(res.guest.floor).toBe(3);
    expect(res.guest.mobilityFlag).toBe(false);

    const actor = verifyActorToken(res.token);
    expect(actor.role).toBe("GUEST");
    expect(actor.venueId).toBe("V-1");
    expect(actor.guestId).toBe(res.guest.id);

    const event = h.store.events.find(
      (e) => e.eventType === "GUEST_CHECKED_IN" && e.actorId === res.guest.id
    );
    expect(event).toBeDefined();
    expect(event!.createdAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(event!.createdAt.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  it("RR-2 / EP-1B: persists mobilityFlag True for step-free routing", async () => {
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

  it("RR-3 / EP-1C: throws VenueNotFoundError when venue does not exist and creates no guest", async () => {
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

  it("RR-4 / EP-1D: throws ScopeViolationError when room belongs to V-2 and creates no guest", async () => {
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

  it("RR-5 / EP-1E: throws ValidationError on blank name or missing room and creates no guest", async () => {
    const h = createTestHarness();
    const beforeCount = h.store.guests.size;

    await expect(
      h.guestService.checkIn({
        venueId: "V-1",
        name: "   ",
        roomCode: "R305",
      })
    ).rejects.toThrow(ValidationError);

    await expect(
      h.guestService.checkIn({
        venueId: "V-1",
        name: "Alice",
        roomCode: "",
      })
    ).rejects.toThrow(ValidationError);

    expect(h.store.guests.size).toBe(beforeCount);
  });

  it("RR-6 / EP-1F: scanning the same QR pass twice is idempotent and returns existing guest", async () => {
    const h = createTestHarness();
    const first = await h.guestService.checkIn({
      venueId: "V-1",
      name: "Alice",
      roomCode: "R305",
      qrCode: "QR-UNIQUE-1",
    });
    const countAfterFirst = h.store.guests.size;

    const second = await h.guestService.checkIn({
      venueId: "V-1",
      name: "Alice",
      roomCode: "R305",
      qrCode: "QR-UNIQUE-1",
    });

    expect(second.guest.id).toBe(first.guest.id);
    expect(h.store.guests.size).toBe(countAfterFirst);
  });

  it("UJ-1 / FR-10: issued guest token resolves strictly to that guest and venue only", async () => {
    const h = createTestHarness();
    const { guest, token } = await h.guestService.checkIn({
      venueId: "V-1",
      name: "Charlie",
      roomCode: "R305",
    });

    const actor = await resolveAndAuthorize(
      token,
      { allowedRoles: ["GUEST"], venueId: "V-1", guestId: guest.id },
      h.repos
    );
    const ownState = await h.guestService.getGuestState(actor, "V-1", guest.id);
    expect(ownState.guest.id).toBe(guest.id);

    await expect(
      resolveAndAuthorize(
        token,
        { allowedRoles: ["GUEST"], venueId: "V-1", guestId: "G-102" },
        h.repos
      )
    ).rejects.toThrow(ScopeViolationError);

    await expect(
      resolveAndAuthorize(
        token,
        { allowedRoles: ["GUEST"], venueId: "V-2", guestId: guest.id },
        h.repos
      )
    ).rejects.toThrow(ScopeViolationError);

    await expect(
      resolveAndAuthorize(
        `${token}tampered`,
        { allowedRoles: ["GUEST"], venueId: "V-1", guestId: guest.id },
        h.repos
      )
    ).rejects.toThrow(ScopeViolationError);
  });
});
