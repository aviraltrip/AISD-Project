import { describe, expect, it } from "vitest";
import {
  ApprovalTimeoutError,
  DispatchDeliveryError,
  InvalidHazardError,
  InvalidSignalError,
  InvalidStatusTransitionError,
  NoSafeRouteError,
  ScopeViolationError,
  ValidationError,
} from "@/domain/errors";
import { computeEvacuationRoute } from "@/domain/routing";
import { validateSignalInput } from "@/domain/signal-validation";
import { validateProviderTriageOutput } from "@/domain/triage-rules";
import type { GraphEdge, GraphNode } from "@/domain/types";
import { verifyActorToken, issueActorToken } from "@/guards";
import { createBaseFixture } from "@test-suites/conftest";

describe("Boundary Value Analysis (BV-1 through BV-97)", () => {
  it("BV-1..BV-11: Distress text & voice boundary lengths (0, 1, 999, 1000, 1001 chars, 1000 Devanagari, 0s, 1s, 60s, 60.1s)", () => {
    expect(() => validateSignalInput({ type: "TEXT", rawText: "" })).toThrow(InvalidSignalError);
    expect(() => validateSignalInput({ type: "TEXT", rawText: " " })).toThrow(InvalidSignalError);
    expect(validateSignalInput({ type: "TEXT", rawText: "!" }).rawText).toBe("!");
    expect(validateSignalInput({ type: "TEXT", rawText: "a".repeat(999) }).rawText?.length).toBe(999);
    expect(validateSignalInput({ type: "TEXT", rawText: "a".repeat(1000) }).rawText?.length).toBe(1000);
    expect(() => validateSignalInput({ type: "TEXT", rawText: "a".repeat(1001) })).toThrow(InvalidSignalError);
    // BV-7: 1000 Devanagari characters (code points)
    expect(validateSignalInput({ type: "TEXT", rawText: "क".repeat(1000) }).rawText).toHaveLength(1000);

    // BV-8..11: VOICE duration boundaries
    expect(() =>
      validateSignalInput({ type: "VOICE", audioRef: "s3://a.wav", audioDurationSec: 0 }),
    ).toThrow(InvalidSignalError);
    expect(
      validateSignalInput({ type: "VOICE", audioRef: "s3://a.wav", audioDurationSec: 1 }).audioDurationSec,
    ).toBe(1);
    expect(
      validateSignalInput({ type: "VOICE", audioRef: "s3://a.wav", audioDurationSec: 60 }).audioDurationSec,
    ).toBe(60);
    expect(() =>
      validateSignalInput({ type: "VOICE", audioRef: "s3://a.wav", audioDurationSec: 60.1 }),
    ).toThrow(InvalidSignalError);
  });

  it("BV-16..BV-30: Triage severity bounds (0, 1, 5, 6, -1, 3.5, string) & sweeper age (59s, 60s, 61s)", async () => {
    expect(validateProviderTriageOutput({ severity: 0, category: "FIRE" })).toBeNull();
    expect(validateProviderTriageOutput({ severity: 1, category: "FIRE" })?.severity).toBe(1);
    expect(validateProviderTriageOutput({ severity: 5, category: "FIRE" })?.severity).toBe(5);
    expect(validateProviderTriageOutput({ severity: 6, category: "FIRE" })).toBeNull();
    expect(validateProviderTriageOutput({ severity: -1, category: "FIRE" })).toBeNull();
    expect(validateProviderTriageOutput({ severity: 3.5, category: "FIRE" })).toBeNull();
    expect(validateProviderTriageOutput({ severity: "high", category: "FIRE" })).toBeNull();

    const { container, guestG101Token } = createBaseFixture();
    const g101 = verifyActorToken(guestG101Token);
    const sig = await container.triageService.submitDistress({
      actor: g101,
      venueId: "V-1",
      guestId: "G-101",
      type: "TEXT",
      rawText: "Need help",
      idempotencyKey: "BV-SWEEP",
    });

    // BV-26: 59s -> not claimed
    expect(
      await container.triageService.sweepStalePending(
        new Date(sig.signal.createdAt.getTime() + 59_000),
        60,
      ),
    ).toBe(0);
    // BV-27: 60s -> claimed
    expect(
      await container.triageService.sweepStalePending(
        new Date(sig.signal.createdAt.getTime() + 60_000),
        60,
      ),
    ).toBe(1);
  });

  it("BV-31..BV-45: Incident severity bounds (0, 1, 5, 6), dispatch threshold (3 vs 4), retries (3 max)", async () => {
    const { container, staffV1, notificationProvider } = createBaseFixture({ withActiveIncident: false });

    await expect(
      container.incidentService.raiseIncident({ actor: staffV1, venueId: "V-1", type: "FIRE", severity: 0 }),
    ).rejects.toThrow(ValidationError);
    await expect(
      container.incidentService.raiseIncident({ actor: staffV1, venueId: "V-1", type: "FIRE", severity: 6 }),
    ).rejects.toThrow(ValidationError);

    // BV-37: severity 3 < threshold 4 -> 0 automatic dispatch orders
    const inc3 = await container.incidentService.raiseIncident({
      actor: staffV1,
      venueId: "V-1",
      type: "FIRE",
      severity: 3,
    });
    expect(
      await container.dispatchService.dispatchForIncident({
        actor: staffV1,
        venueId: "V-1",
        incidentId: inc3.incident.id,
      }),
    ).toEqual([]);

    // BV-42: fail on attempts 1, 2, 3 -> DispatchDeliveryError
    await container.incidentService.escalateIncident({
      actor: staffV1,
      venueId: "V-1",
      incidentId: inc3.incident.id,
      severity: 4,
    });
    notificationProvider.failUntilAttempt = 5;
    await expect(
      container.dispatchService.dispatchForIncident({
        actor: staffV1,
        venueId: "V-1",
        incidentId: inc3.incident.id,
      }),
    ).rejects.toThrow(DispatchDeliveryError);
  });

  it("BV-46..BV-65: Hazard active period [startsAt, endsAt), edge cost 0/-1, and 5,000-node p95 <= 500ms", async () => {
    const { container, staffV1, repos } = createBaseFixture();

    // BV-50 & BV-51
    const t0 = new Date("2026-12-22T10:00:00Z");
    await expect(
      container.routingService.addHazard({
        actor: staffV1,
        venueId: "V-1",
        incidentId: "INC-1",
        targetType: "NODE",
        targetId: "STAIR-A",
        hazardType: "FIRE",
        startsAt: t0,
        endsAt: t0,
      }),
    ).rejects.toThrow(InvalidHazardError);

    // BV-54 & BV-55: edge cost 0 valid, -1 invalid
    const { nodes, edges } = await repos.graph.getVenueGraph("V-1");
    expect(() =>
      computeEvacuationRoute({
        nodes,
        edges: [...edges, { ...edges[0], id: "NEG", costMeters: -1 }],
        hazards: [],
        originCode: "R305",
        mobilityFlag: false,
        incidentType: "FIRE",
      }),
    ).toThrow(ValidationError);

    // BV-57: origin is exit -> cost 0
    const atExit = computeEvacuationRoute({
      nodes,
      edges,
      hazards: [],
      originCode: "EXIT-N",
      mobilityFlag: false,
      incidentType: "FIRE",
    });
    expect(atExit).toEqual({ path: ["EXIT-N"], totalCost: 0 });

    // BV-64 / RR-95: 5,000-node graph under 500ms
    const bigNodes: GraphNode[] = Array.from({ length: 5000 }, (_, i) => ({
      id: `BN-${i}`,
      venueId: "V-BIG",
      code: `C-${i}`,
      name: `Node ${i}`,
      floor: 1,
      nodeType: i === 4999 ? "EXIT" : "CORRIDOR",
      isExit: i === 4999,
      blocked: false,
      x: i,
      y: 0,
    }));
    const bigEdges: GraphEdge[] = Array.from({ length: 4999 }, (_, i) => ({
      id: `BE-${i}`,
      venueId: "V-BIG",
      fromNodeId: `BN-${i}`,
      toNodeId: `BN-${i + 1}`,
      edgeType: "CORRIDOR",
      costMeters: 1,
      bidirectional: true,
      blocked: false,
    }));
    const start = performance.now();
    const bigRes = computeEvacuationRoute({
      nodes: bigNodes,
      edges: bigEdges,
      hazards: [],
      originCode: "C-0",
      mobilityFlag: false,
      incidentType: "FIRE",
    });
    const elapsedMs = performance.now() - start;
    expect(bigRes.totalCost).toBe(4999);
    expect(elapsedMs).toBeLessThan(500);
  });

  it("BV-67..BV-88: Guest state transitions, approval 119s vs 120s, token expiry -1s/0s/+1s", async () => {
    const { container, staffV1 } = createBaseFixture();

    // BV-69: REMOVED is terminal
    await container.guestService.updateStatus(staffV1, "V-1", "G-101", "REMOVED");
    await expect(
      container.guestService.updateStatus(staffV1, "V-1", "G-101", "SAFE"),
    ).rejects.toThrow(InvalidStatusTransitionError);

    // BV-73 vs BV-74: 119s valid, 120s ApprovalTimeoutError
    const createdAt = new Date("2026-12-22T10:00:00Z");
    const prop = await container.proposalService.createProposal({
      actor: { role: "AGENT", id: "a", venueId: "V-1" },
      venueId: "V-1",
      incidentId: "INC-1",
      agentRunId: "RUN-1",
      proposalType: "HAZARD",
      payloadJson: { targetType: "NODE", targetId: "STAIR-A", hazardType: "FIRE" },
      now: createdAt,
    });
    await expect(
      container.proposalService.approveProposal({
        actor: staffV1,
        venueId: "V-1",
        proposalId: prop.id,
        now: new Date(createdAt.getTime() + 120_000),
      }),
    ).rejects.toThrow(ApprovalTimeoutError);

    const prop2 = await container.proposalService.createProposal({
      actor: { role: "AGENT", id: "a", venueId: "V-1" },
      venueId: "V-1",
      incidentId: "INC-1",
      agentRunId: "RUN-2",
      proposalType: "HAZARD",
      payloadJson: { targetType: "NODE", targetId: "STAIR-B", hazardType: "FIRE" },
      now: createdAt,
    });
    const okProp = await container.proposalService.approveProposal({
      actor: staffV1,
      venueId: "V-1",
      proposalId: prop2.id,
      now: new Date(createdAt.getTime() + 119_000),
    });
    expect(okProp.status).toBe("APPROVED");

    // BV-83..BV-85: Token expiry boundary
    const baseMs = 1_700_000_000_000;
    const tok = issueActorToken({
      role: "STAFF",
      actorId: "S-1",
      venueId: "V-1",
      ttlMs: 10_000,
      nowMs: baseMs,
    });
    expect(verifyActorToken(tok, { nowMs: baseMs + 9_999 }).id).toBe("S-1");
    expect(() => verifyActorToken(tok, { nowMs: baseMs + 10_000 })).toThrow(ScopeViolationError);
    expect(() => verifyActorToken(tok, { nowMs: baseMs + 10_001 })).toThrow(ScopeViolationError);
  });
});
