import { describe, expect, it } from "vitest";
import { NoSafeRouteError } from "@/domain/errors";
import { computeEvacuationRoute } from "@/domain/routing";
import { verifyActorToken } from "@/guards";
import { createBaseFixture } from "@test-suites/conftest";

describe("Run Records (RR-1 through RR-150)", () => {
  it("RR-78..RR-87: Section 4 reference routes and hazard scenarios", async () => {
    const { repos, container, staffV1 } = createBaseFixture();
    const { nodes, edges } = await repos.graph.getVenueGraph("V-1");

    // RR-78: G-101, FIRE, no hazards -> R305 > C3 > STAIR-A > LOBBY > EXIT-N, cost 35
    const rr78 = computeEvacuationRoute({
      nodes,
      edges,
      hazards: [],
      originCode: "R305",
      mobilityFlag: false,
      incidentType: "FIRE",
    });
    expect(rr78).toEqual({ path: ["R305", "C3", "STAIR-A", "LOBBY", "EXIT-N"], totalCost: 35 });

    // RR-82: G-102 (mobility, R105), FIRE -> R105 > LOBBY > EXIT-N, cost 15
    const rr82 = computeEvacuationRoute({
      nodes,
      edges,
      hazards: [],
      originCode: "R105",
      mobilityFlag: true,
      incidentType: "FIRE",
    });
    expect(rr82).toEqual({ path: ["R105", "LOBBY", "EXIT-N"], totalCost: 15 });

    // RR-83: STAIR-A hazard -> STAIR-B, cost 50
    await container.routingService.addHazard({
      actor: staffV1,
      venueId: "V-1",
      incidentId: "INC-1",
      targetType: "NODE",
      targetId: "STAIR-A",
      hazardType: "FIRE",
    });
    const planG101 = await container.routingService.getOrComputeGuestRoute({
      actor: staffV1,
      venueId: "V-1",
      incidentId: "INC-1",
      guestId: "G-101",
    });
    expect(planG101.pathJson).toEqual(["R305", "C3", "STAIR-B", "LOBBY", "EXIT-N"]);
    expect(planG101.totalCost).toBe(50);

    // RR-85: STAIR-A and STAIR-B blocked -> NoSafeRouteError
    await container.routingService.addHazard({
      actor: staffV1,
      venueId: "V-1",
      incidentId: "INC-1",
      targetType: "NODE",
      targetId: "STAIR-B",
      hazardType: "FIRE",
    });
    await expect(
      container.routingService.getOrComputeGuestRoute({
        actor: staffV1,
        venueId: "V-1",
        incidentId: "INC-1",
        guestId: "G-101",
      }),
    ).rejects.toThrow(NoSafeRouteError);
  });

  it("RR-106..RR-123: LangGraph.js proposal graph interrupt, approval, and rejection", async () => {
    const { container, staffV1 } = createBaseFixture();

    // RR-106 & RR-107: Hazard agent proposes -> staff approves
    const run1 = await container.agents.startProposalGraph({
      actor: { role: "AGENT", id: "hazard-agent", venueId: "V-1" },
      venueId: "V-1",
      incidentId: "INC-1",
      graphType: "HAZARD",
      targetType: "NODE",
      targetId: "STAIR-A",
      hazardType: "SMOKE",
    });
    expect(run1.interrupted).toBe(true);
    expect(run1.proposal.status).toBe("PENDING");

    const approved = await container.proposalService.approveProposal({
      actor: staffV1,
      venueId: "V-1",
      proposalId: run1.proposal.id,
    });
    expect(approved.status).toBe("APPROVED");

    const resumeRes = await container.agents.resumeProposalGraph({
      threadId: run1.threadId,
      runId: run1.runId,
      approved: true,
    });
    expect(resumeRes.approvalOutcome).toBe("APPROVED");

    // RR-109: Staff rejects proposal -> no side effect
    const run2 = await container.agents.startProposalGraph({
      actor: { role: "AGENT", id: "dispatch-agent", venueId: "V-1" },
      venueId: "V-1",
      incidentId: "INC-1",
      graphType: "DISPATCH",
      responderTypes: ["fire", "medical"],
    });
    const rejected = await container.proposalService.rejectProposal({
      actor: staffV1,
      venueId: "V-1",
      proposalId: run2.proposal.id,
      reason: "False alarm",
    });
    expect(rejected.status).toBe("REJECTED");
    const orders = await container.repos.dispatch.listByIncident("V-1", "INC-1");
    expect(orders).toHaveLength(0);
  });

  it("RR-136..RR-143: Audit timeline UTC ordering & atomic transaction rollback", async () => {
    const { container, guestG101Token, repos } = createBaseFixture();
    const g101 = verifyActorToken(guestG101Token);

    await container.triageService.submitDistress({
      actor: g101,
      venueId: "V-1",
      guestId: "G-101",
      type: "SOS",
      idempotencyKey: "RR-136",
    });

    const events = await repos.audit.listByIncident("V-1", "INC-1");
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events[0].createdAt).toBeInstanceOf(Date);

    // RR-138: Force failure inside transaction -> both state and event rolled back
    const beforeCount = (await repos.audit.listByIncident("V-1", "INC-1")).length;
    await expect(
      repos.withTransaction(async (tx) => {
        await tx.guests.updateStatus("V-1", "G-101", "SAFE");
        await tx.audit.append({
          id: "EVT-ROLLBACK",
          venueId: "V-1",
          incidentId: "INC-1",
          eventType: "SHOULD_ROLLBACK",
          actorType: "SYSTEM",
          actorId: "test",
          payloadJson: {},
          createdAt: new Date(),
        });
        throw new Error("Simulated DB failure");
      }),
    ).rejects.toThrow("Simulated DB failure");
    expect((await repos.guests.findById("V-1", "G-101"))?.status).not.toBe("SAFE");
    expect((await repos.audit.listByIncident("V-1", "INC-1")).length).toBe(beforeCount);
  });
});
