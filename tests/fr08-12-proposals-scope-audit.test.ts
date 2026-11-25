import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  ApprovalTimeoutError,
  InvalidStatusTransitionError,
  ProposalRejectedError,
  ScopeViolationError,
} from "@/domain/errors";
import { verifyActorToken } from "@/guards/tokenAuth";
import { createGuestToken, createTestHarness } from "./helpers/testHarness";

describe("FR-08 to FR-12 Status, Agent Proposals, Scope, Audit & Architecture", () => {
  it("RR-97 to RR-105: guest status state machine and soft remove preserving signals", async () => {
    const h = createTestHarness();
    const gActor = { role: "GUEST" as const, id: "G-101", venueId: "V-1", guestId: "G-101" };
    await h.incidentService.submitDistressSignal(gActor, {
      venueId: "V-1",
      guestId: "G-101",
      type: "SOS",
      idempotencyKey: "K-KEEP-1",
    });

    await h.guestService.updateStatus(h.staffV1, {
      venueId: "V-1",
      guestId: "G-101",
      status: "EVACUATING",
    });
    await h.guestService.updateStatus(h.staffV1, {
      venueId: "V-1",
      guestId: "G-101",
      status: "SAFE",
    });
    const removed = await h.guestService.removeGuest(h.staffV1, {
      venueId: "V-1",
      guestId: "G-101",
    });
    expect(removed.status).toBe("REMOVED");
    expect(h.store.signals.size).toBe(1);

    await expect(
      h.guestService.updateStatus(h.staffV1, {
        venueId: "V-1",
        guestId: "G-101",
        status: "NEEDS_HELP",
      })
    ).rejects.toThrow(InvalidStatusTransitionError);
  });

  it("RR-106 to RR-118: LangGraph agent proposals require approval, honor 120s timeout, and support auto-approve", async () => {
    const h = createTestHarness();
    const { proposal } = await h.agents.runHazardExtractionGraph(h.staffV1, {
      venueId: "V-1",
      incidentId: "INC-1",
      targetType: "NODE",
      targetId: "N-STAIR-A",
      hazardType: "FIRE",
    });
    expect(proposal).not.toBeNull();
    expect(proposal?.status).toBe("PENDING");
    expect(h.store.hazards.size).toBe(0);

    const approved = await h.proposalService.approveProposal(h.staffV1, {
      venueId: "V-1",
      proposalId: proposal!.id,
    });
    expect(approved.status).toBe("APPROVED");
    expect(h.store.hazards.size).toBe(1);
    expect(h.store.incidents.get("INC-1")?.routeVersion).toBe(2);

    const secondApprove = await h.proposalService.approveProposal(h.staffV1, {
      venueId: "V-1",
      proposalId: proposal!.id,
    });
    expect(secondApprove.status).toBe("APPROVED");
    expect(h.store.hazards.size).toBe(1);

    const { proposal: dispProp } = await h.agents.runDispatchPlannerGraph(
      h.staffV1,
      {
        venueId: "V-1",
        incidentId: "INC-1",
        responderTypes: ["fire", "medical"],
      }
    );
    expect(h.store.dispatches.size).toBe(0);
    await h.proposalService.approveProposal(h.staffV1, {
      venueId: "V-1",
      proposalId: dispProp!.id,
    });
    expect(h.store.dispatches.size).toBe(2);

    const { proposal: timeoutProp } = await h.agents.runHazardExtractionGraph(
      h.staffV1,
      {
        venueId: "V-1",
        incidentId: "INC-1",
        targetType: "NODE",
        targetId: "N-STAIR-B",
        hazardType: "FIRE",
      }
    );
    await expect(
      h.proposalService.approveProposal(h.staffV1, {
        venueId: "V-1",
        proposalId: timeoutProp!.id,
        now: new Date(timeoutProp!.expiresAt.getTime() + 1000),
      })
    ).rejects.toThrow(ApprovalTimeoutError);

    const hAuto = createTestHarness({ autoApproveV1: true });
    const { proposal: autoProp } = await hAuto.agents.runHazardExtractionGraph(
      hAuto.staffV1,
      {
        venueId: "V-1",
        incidentId: "INC-1",
        targetType: "NODE",
        targetId: "N-STAIR-A",
        hazardType: "FIRE",
      }
    );
    expect(autoProp?.status).toBe("APPROVED");
    expect(hAuto.store.hazards.size).toBe(1);

    await expect(
      hAuto.agents.runHazardExtractionGraph(hAuto.staffV1, {
        venueId: "V-1",
        incidentId: "INC-1",
        targetType: "NODE",
        targetId: "N-V2-R1",
        hazardType: "FIRE",
      })
    ).rejects.toThrow(ProposalRejectedError);
  });

  it("RR-119 & RR-122: agent toolkit denies unlisted tools and cross-venue roster reads", async () => {
    const h = createTestHarness();
    await expect(
      h.toolkit.invokeTool(
        "delete_all_signals",
        {
          actor: h.staffV1,
          venueId: "V-1",
          incidentId: "INC-1",
          agentRunId: "run-1",
        },
        {}
      )
    ).rejects.toThrow(ScopeViolationError);

    await expect(
      h.toolkit.invokeTool(
        "read_roster",
        {
          actor: h.staffV1,
          venueId: "V-1",
          incidentId: "INC-1",
          agentRunId: "run-1",
        },
        { venueId: "V-2" }
      )
    ).rejects.toThrow(ScopeViolationError);
  });

  it("RR-125 to RR-134 & BV-83 to BV-86: enforces token expiry and cross-venue isolation", async () => {
    const h = createTestHarness();
    const now = Date.now();
    const token = createGuestToken("G-101", "V-1", 10_000);
    expect(() => verifyActorToken(token, now + 9_999)).not.toThrow();
    expect(() => verifyActorToken(token, now + 10_000)).toThrow(
      ScopeViolationError
    );
    expect(() => verifyActorToken(token + "x", now)).toThrow(
      ScopeViolationError
    );

    await expect(h.guestService.listRoster(h.staffV2, "V-1")).rejects.toThrow(
      ScopeViolationError
    );
  });

  it("RR-159 to RR-164: verifies domain layer purity and zero unapproved infrastructure", () => {
    const domainDir = path.resolve(process.cwd(), "src/domain");
    const domainFiles = fs.readdirSync(domainDir);
    for (const file of domainFiles) {
      const content = fs.readFileSync(path.join(domainDir, file), "utf8");
      expect(content).not.toMatch(/from\s+["'](@prisma\/client|next|@langchain)/);
    }

    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8")
    ) as { dependencies: Record<string, string> };
    const deps = Object.keys(pkg.dependencies);
    expect(deps).not.toContain("ioredis");
    expect(deps).not.toContain("redis");
    expect(deps).not.toContain("kafkajs");
    expect(deps).not.toContain("bullmq");
  });
});
