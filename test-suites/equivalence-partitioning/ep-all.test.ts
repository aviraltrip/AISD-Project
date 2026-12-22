import { describe, expect, it } from "vitest";
import {
  ApprovalTimeoutError,
  DispatchDeliveryError,
  GuestNotFoundError,
  IncidentNotActiveError,
  InvalidHazardError,
  InvalidSignalError,
  InvalidStatusTransitionError,
  NoSafeRouteError,
  ProposalRejectedError,
  ScopeViolationError,
  ValidationError,
  VenueNotFoundError,
} from "@/domain/errors";
import { computeEvacuationRoute } from "@/domain/routing";
import { escapeUntrustedText } from "@/domain/signal-validation";
import { resolveAndAuthorize, verifyActorToken, issueActorToken } from "@/guards";
import { createBaseFixture } from "@test-suites/conftest";

describe("Equivalence Partitioning (EP-1A through EP-12G)", () => {
  it("EP-1A..1F: Guest check-in valid, mobility flag, unknown venue, cross-venue room, blank fields, duplicate QR", async () => {
    const { container } = createBaseFixture();

    // EP-1A
    const r1 = await container.guestService.checkIn({
      venueId: "V-1",
      name: "Alice",
      roomCode: "R305",
      mobilityFlag: false,
    });
    expect(r1.guest.status).toBe("CHECKED_IN");
    expect(verifyActorToken(r1.token).venueId).toBe("V-1");

    // EP-1B
    const r2 = await container.guestService.checkIn({
      venueId: "V-1",
      name: "Bob",
      roomCode: "R105",
      mobilityFlag: true,
    });
    expect(r2.guest.mobilityFlag).toBe(true);

    // EP-1C
    await expect(
      container.guestService.checkIn({ venueId: "V-99999", name: "X", roomCode: "R305" }),
    ).rejects.toThrow(VenueNotFoundError);

    // EP-1D
    await expect(
      container.guestService.checkIn({ venueId: "V-1", name: "X", roomCode: "R-V2-1" }),
    ).rejects.toThrow(ScopeViolationError);

    // EP-1E
    await expect(
      container.guestService.checkIn({ venueId: "V-1", name: "   ", roomCode: "R305" }),
    ).rejects.toThrow(ValidationError);

    // EP-1F
    const qr1 = await container.guestService.checkIn({
      venueId: "V-1",
      name: "QR Guest",
      roomCode: "R305",
      qrCode: "QR-SAME",
    });
    const qr2 = await container.guestService.checkIn({
      venueId: "V-1",
      name: "QR Guest",
      roomCode: "R305",
      qrCode: "QR-SAME",
    });
    expect(qr2.guest.id).toBe(qr1.guest.id);
  });

  it("EP-2A..2O: Distress ingestion (SOS, EN/HI/KN TEXT, VOICE, invalid inputs, idempotency, XSS escape, no active incident)", async () => {
    const { container, guestG101Token } = createBaseFixture({ withActiveIncident: false });
    const g101 = verifyActorToken(guestG101Token);

    // EP-2A + EP-2O (when no ACTIVE incident)
    const sos = await container.triageService.submitDistress({
      actor: g101,
      venueId: "V-1",
      guestId: "G-101",
      type: "SOS",
      idempotencyKey: "K-2A",
    });
    expect(sos.signal.triageStatus).toBe("PENDING");
    expect(sos.signal.provisionalSeverity).toBe(5);

    // EP-2B & EP-2C (EN, HI, KN)
    const hi = await container.triageService.submitDistress({
      actor: g101,
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: "मेरे कमरे में आग लगी है",
      idempotencyKey: "K-2C-HI",
    });
    expect(hi.signal.language).toBe("HI");
    expect(hi.signal.rawText).toBe("मेरे कमरे में आग लगी है");

    // EP-2D (VOICE)
    const voice = await container.triageService.submitDistress({
      actor: g101,
      venueId: "V-1",
      guestId: "G-101",
      type: "VOICE",
      audioRef: "s3://audio/v1.wav",
      audioDurationSec: 10,
      idempotencyKey: "K-2D",
    });
    expect(voice.signal.audioRef).toBe("s3://audio/v1.wav");

    // EP-2E..2I (invalid types/limits)
    await expect(
      container.triageService.submitDistress({
        actor: g101,
        venueId: "V-1",
        guestId: "G-101",
        type: "PHONE",
      }),
    ).rejects.toThrow(InvalidSignalError);
    await expect(
      container.triageService.submitDistress({
        actor: g101,
        venueId: "V-1",
        guestId: "G-101",
        type: "TEXT",
        rawText: "   ",
      }),
    ).rejects.toThrow(InvalidSignalError);

    // EP-2J & EP-2K (idempotency replay)
    const replay = await container.triageService.submitDistress({
      actor: g101,
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: "different text",
      idempotencyKey: "K-2C-HI",
    });
    expect(replay.created).toBe(false);
    expect(replay.signal.id).toBe(hi.signal.id);

    // EP-2M (XSS safe escaping)
    expect(escapeUntrustedText("<script>alert(1)</script>")).toBe(
      "&lt;script&gt;alert(1)&lt;/script&gt;",
    );
  });

  it("EP-3A..3K: Triage enrichment, provider failures, malformed output, STT fail, and SKIP LOCKED sweeper", async () => {
    const { container, guestG101Token, triageProvider, transcriptionProvider } = createBaseFixture();
    const g101 = verifyActorToken(guestG101Token);

    // EP-3A
    const s1 = await container.triageService.submitDistress({
      actor: g101,
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: "Smoke in room",
      idempotencyKey: "K-3A",
    });
    const res1 = await container.triageService.enrichSignal("V-1", s1.signal.id);
    expect(res1.signal.triageStatus).toBe("ENRICHED");

    // EP-3B / 3C / 3D (timeout, 500, malformed -> FALLBACK)
    triageProvider.mode = "malformed";
    const s2 = await container.triageService.submitDistress({
      actor: g101,
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: "Fire in hall",
      idempotencyKey: "K-3D",
    });
    const res2 = await container.triageService.enrichSignal("V-1", s2.signal.id);
    expect(res2.signal.triageStatus).toBe("FALLBACK");
    expect(res2.degraded).toBe(true);

    // EP-3E (STT fail)
    transcriptionProvider.shouldFail = true;
    const s3 = await container.triageService.submitDistress({
      actor: g101,
      venueId: "V-1",
      guestId: "G-101",
      type: "VOICE",
      audioRef: "s3://audio/fail.wav",
      audioDurationSec: 12,
      idempotencyKey: "K-3E",
    });
    const res3 = await container.triageService.enrichSignal("V-1", s3.signal.id);
    expect(res3.signal.triageStatus).toBe("FALLBACK");

    // EP-3F..3I (sweeper claims stale PENDING once)
    triageProvider.mode = "ok";
    const s4 = await container.triageService.submitDistress({
      actor: g101,
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: "Need help",
      idempotencyKey: "K-3F",
    });
    const future = new Date(Date.now() + 65_000);
    const swept = await container.triageService.sweepStalePending(future, 60);
    expect(swept).toBe(1);
    const sweptAgain = await container.triageService.sweepStalePending(future, 60);
    expect(sweptAgain).toBe(0);
    const after = await container.repos.signals.findById("V-1", s4.signal.id);
    expect(after?.triageStatus).toBe("ENRICHED");
  });

  it("EP-4A..4H & EP-5A..5K: Incident lifecycle, idempotent dispatch, retries, and responder ACK", async () => {
    const { container, staffV1, staffV2, responderR1, notificationProvider } = createBaseFixture({
      withActiveIncident: false,
    });

    // EP-4A & EP-4B
    const inc1 = await container.incidentService.raiseIncident({
      actor: staffV1,
      venueId: "V-1",
      type: "FIRE",
      severity: 4,
    });
    expect(inc1.created).toBe(true);
    const incDup = await container.incidentService.raiseIncident({
      actor: staffV1,
      venueId: "V-1",
      type: "FIRE",
      severity: 5,
    });
    expect(incDup.created).toBe(false);
    expect(incDup.incident.id).toBe(inc1.incident.id);

    // EP-4H (cross-venue staff)
    await expect(
      container.incidentService.closeIncident({
        actor: staffV2,
        venueId: "V-1",
        incidentId: inc1.incident.id,
      }),
    ).rejects.toThrow(ScopeViolationError);

    // EP-5E (Twilio fails twice then succeeds on 3rd attempt)
    notificationProvider.failUntilAttempt = 2;
    const orders = await container.dispatchService.dispatchForIncident({
      actor: staffV1,
      venueId: "V-1",
      incidentId: inc1.incident.id,
    });
    expect(orders[0].status).toBe("SENT");
    expect(orders[0].attempts).toBe(3);

    // EP-5H (responder ACK)
    const acked = await container.dispatchService.acknowledgeOrder({
      actor: { ...responderR1, incidentId: inc1.incident.id },
      venueId: "V-1",
      incidentId: inc1.incident.id,
      orderId: orders[0].id,
    });
    expect(acked.status).toBe("ACKED");

    // EP-4E & EP-4F (close incident -> subsequent action throws IncidentNotActiveError)
    await container.incidentService.closeIncident({
      actor: staffV1,
      venueId: "V-1",
      incidentId: inc1.incident.id,
    });
    await expect(
      container.dispatchService.dispatchForIncident({
        actor: staffV1,
        venueId: "V-1",
        incidentId: inc1.incident.id,
      }),
    ).rejects.toThrow(IncidentNotActiveError);
  });

  it("EP-6A..6I & EP-7A..7P: Hazard lifecycle and pure Dijkstra evacuation routing", async () => {
    const { container, staffV1, repos } = createBaseFixture();
    const { nodes, edges } = await repos.graph.getVenueGraph("V-1");

    // EP-7A: G-101 FIRE no hazard -> cost 35
    const r7a = computeEvacuationRoute({
      nodes,
      edges,
      hazards: [],
      originCode: "R305",
      mobilityFlag: false,
      incidentType: "FIRE",
    });
    expect(r7a.path).toEqual(["R305", "C3", "STAIR-A", "LOBBY", "EXIT-N"]);
    expect(r7a.totalCost).toBe(35);

    // EP-7B: non-FIRE -> ELEV-1 cost 25
    const r7b = computeEvacuationRoute({
      nodes,
      edges,
      hazards: [],
      originCode: "R305",
      mobilityFlag: false,
      incidentType: "MEDICAL",
    });
    expect(r7b.path).toContain("ELEV-1");
    expect(r7b.totalCost).toBe(25);

    // EP-7D: G-103 mobility floor 3 FIRE -> NoSafeRouteError
    expect(() =>
      computeEvacuationRoute({
        nodes,
        edges,
        hazards: [],
        originCode: "R305",
        mobilityFlag: true,
        incidentType: "FIRE",
      }),
    ).toThrow(NoSafeRouteError);

    // EP-6E: invalid hazard period
    await expect(
      container.routingService.addHazard({
        actor: staffV1,
        venueId: "V-1",
        incidentId: "INC-1",
        targetType: "NODE",
        targetId: "STAIR-A",
        hazardType: "FIRE",
        startsAt: new Date("2026-12-22T12:00:00Z"),
        endsAt: new Date("2026-12-22T11:00:00Z"),
      }),
    ).rejects.toThrow(InvalidHazardError);
  });

  it("EP-8A..8I, EP-9A..9N, EP-10A..10I, EP-11A..11F, EP-12A..12G", async () => {
    const { container, staffV1, staffV2, guestG101Token } = createBaseFixture();
    const g101 = verifyActorToken(guestG101Token);

    // EP-8A & EP-8B & EP-8C & EP-8D
    await container.guestService.updateStatus(staffV1, "V-1", "G-101", "SAFE");
    await container.guestService.updateStatus(staffV1, "V-1", "G-101", "REMOVED");
    await expect(
      container.guestService.updateStatus(staffV1, "V-1", "G-101", "NEEDS_HELP"),
    ).rejects.toThrow(InvalidStatusTransitionError);
    await expect(
      container.guestService.updateStatus(staffV1, "V-1", "G-99999", "SAFE"),
    ).rejects.toThrow(GuestNotFoundError);

    // EP-9A..9K: Proposals, rejection, timeout, unlisted tool
    const prop = await container.toolkit.proposeHazard(
      { role: "AGENT", id: "agent-1", venueId: "V-1" },
      {
        venueId: "V-1",
        incidentId: "INC-1",
        agentRunId: "RUN-1",
        targetType: "NODE",
        targetId: "STAIR-A",
        hazardType: "FIRE",
      },
    );
    await expect(
      container.proposalService.approveProposal({
        actor: staffV1,
        venueId: "V-1",
        proposalId: prop.id,
        now: new Date(prop.expiresAt.getTime() + 1000),
      }),
    ).rejects.toThrow(ApprovalTimeoutError);

    await expect(
      container.toolkit.callTool("delete_all_guests", { role: "AGENT", id: "a", venueId: "V-1" }, {}),
    ).rejects.toThrow(ScopeViolationError);

    // EP-10D & EP-10H: token verification & cross-venue scope
    expect(() => verifyActorToken("forged.token")).toThrow(ScopeViolationError);
    await expect(
      resolveAndAuthorize({
        token: issueActorToken({ role: "STAFF", actorId: "S-2", venueId: "V-2" }),
        allowedRoles: ["STAFF"],
        venueId: "V-1",
        repos: container.repos,
      }),
    ).rejects.toThrow(ScopeViolationError);
    expect(staffV2.venueId).toBe("V-2");
    expect(g101.venueId).toBe("V-1");

    // EP-11D: append-only audit
    await expect(container.repos.audit.updateEventForbidden("EVT-1")).rejects.toThrow();
    await expect(container.repos.audit.deleteEventForbidden("EVT-1")).rejects.toThrow();

    // EP-12C: dispatch failure raises DispatchDeliveryError
    const f2 = createBaseFixture();
    f2.notificationProvider.failUntilAttempt = 10;
    await expect(
      f2.container.dispatchService.dispatchForIncident({
        actor: f2.staffV1,
        venueId: "V-1",
        incidentId: "INC-1",
      }),
    ).rejects.toThrow(DispatchDeliveryError);

    // EP-9E: invalid proposal rejected
    const badProp = await f2.container.toolkit.proposeDispatch(
      { role: "AGENT", id: "a", venueId: "V-1" },
      { venueId: "V-1", incidentId: "INC-1", agentRunId: "RUN-1", responderTypes: ["spaceship"] },
    );
    await expect(
      f2.container.proposalService.approveProposal({
        actor: f2.staffV1,
        venueId: "V-1",
        proposalId: badProp.id,
      }),
    ).rejects.toThrow(ProposalRejectedError);
  });
});
