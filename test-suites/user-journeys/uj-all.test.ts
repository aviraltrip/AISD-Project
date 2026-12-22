import { describe, expect, it } from "vitest";
import { NoSafeRouteError, ScopeViolationError } from "@/domain/errors";
import { verifyActorToken } from "@/guards";
import { createBaseFixture } from "@test-suites/conftest";

describe("End-to-End User Journeys (UJ-1 through UJ-12 / RR-151..RR-158)", () => {
  it("UJ-1..UJ-12: Full lifecycle from check-in to SOS, triage, incident, dispatch, hazard reroute, ACK, and cross-venue isolation", async () => {
    const { container, staffV1, staffV2, triageProvider, repos } = createBaseFixture({
      withActiveIncident: false,
    });

    // UJ-1: Guest checks in at kiosk
    const { guest, token } = await container.guestService.checkIn({
      venueId: "V-1",
      name: "Priya Nair",
      roomCode: "R305",
      mobilityFlag: false,
    });
    const guestActor = verifyActorToken(token);

    // UJ-2 & UJ-11: SOS saved PENDING even when AI provider is down, then FALLBACK
    triageProvider.mode = "http500";
    const sos = await container.triageService.submitDistress({
      actor: guestActor,
      venueId: "V-1",
      guestId: guest.id,
      type: "SOS",
      idempotencyKey: "UJ-SOS-1",
    });
    expect(sos.signal.triageStatus).toBe("PENDING");
    const fallback = await container.triageService.enrichSignal("V-1", sos.signal.id);
    expect(fallback.signal.triageStatus).toBe("FALLBACK");
    expect(fallback.degraded).toBe(true);

    // UJ-3: Hindi text triaged when provider recovers
    triageProvider.mode = "ok";
    triageProvider.fixedOutput = { severity: 5, category: "FIRE", language: "HI" };
    const hiSig = await container.triageService.submitDistress({
      actor: guestActor,
      venueId: "V-1",
      guestId: guest.id,
      type: "TEXT",
      rawText: "कमरे में धुआं है",
      idempotencyKey: "UJ-HI-1",
    });
    const enriched = await container.triageService.enrichSignal("V-1", hiSig.signal.id);
    expect(enriched.signal.triageStatus).toBe("ENRICHED");
    expect(enriched.signal.rawText).toBe("कमरे में धुआं है");

    // UJ-5: Staff raises alarm -> dispatch orders created -> responder acknowledges (UJ-9)
    const { incident } = await container.incidentService.raiseIncident({
      actor: staffV1,
      venueId: "V-1",
      type: "FIRE",
      severity: 5,
    });
    const orders = await container.dispatchService.dispatchForIncident({
      actor: staffV1,
      venueId: "V-1",
      incidentId: incident.id,
    });
    expect(orders[0].status).toBe("SENT");

    const acked = await container.dispatchService.acknowledgeOrder({
      actor: { role: "RESPONDER", id: "R-1", venueId: "V-1", incidentId: incident.id },
      venueId: "V-1",
      incidentId: incident.id,
      orderId: orders[0].id,
    });
    expect(acked.status).toBe("ACKED");

    // UJ-6: Add hazard -> route version increments -> G-101 rerouted, G-103 gets NoSafeRouteError
    const haz = await container.routingService.addHazard({
      actor: staffV1,
      venueId: "V-1",
      incidentId: incident.id,
      targetType: "NODE",
      targetId: "STAIR-A",
      hazardType: "FIRE",
    });
    expect(haz.routeVersion).toBe(2);
    const plan = await container.routingService.getOrComputeGuestRoute({
      actor: guestActor,
      venueId: "V-1",
      incidentId: incident.id,
      guestId: guest.id,
    });
    expect(plan.pathJson).toEqual(["R305", "C3", "STAIR-B", "LOBBY", "EXIT-N"]);
    await expect(
      container.routingService.getOrComputeGuestRoute({
        actor: staffV1,
        venueId: "V-1",
        incidentId: incident.id,
        guestId: "G-103",
      }),
    ).rejects.toThrow(NoSafeRouteError);

    // UJ-10: Staff marks guest SAFE then REMOVED; distress signals retained
    await container.guestService.updateStatus(staffV1, "V-1", guest.id, "SAFE");
    await container.guestService.updateStatus(staffV1, "V-1", guest.id, "REMOVED");
    expect((await repos.signals.listByVenue("V-1")).length).toBeGreaterThanOrEqual(2);

    // UJ-12: Cross-venue staff denied
    await expect(container.guestService.listRoster(staffV2, "V-1")).rejects.toThrow(
      ScopeViolationError,
    );
  });
});
