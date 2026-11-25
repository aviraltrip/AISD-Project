import { describe, expect, it } from "vitest";
import {
  InvalidHazardError,
  NoSafeRouteError,
  ScopeViolationError,
  ValidationError,
} from "@/domain/errors";
import { computeEvacuationRoute } from "@/domain/routing";
import { GraphEdge, GraphNode } from "@/domain/types";
import { createTestHarness } from "./helpers/testHarness";

describe("FR-06 Hazard Management & FR-07 Evacuation Routing (RR-68 to RR-96)", () => {
  it("RR-78 to RR-86: computes exact Section 4 reference routes and NoSafeRouteError", async () => {
    const h = createTestHarness();
    const r101 = await h.routingService.getRouteForGuest(h.staffV1, {
      venueId: "V-1",
      incidentId: "INC-1",
      guestId: "G-101",
    });
    expect(r101.path).toEqual(["R305", "C3", "STAIR-A", "LOBBY", "EXIT-N"]);
    expect(r101.totalCost).toBe(35);

    const r102 = await h.routingService.getRouteForGuest(h.staffV1, {
      venueId: "V-1",
      incidentId: "INC-1",
      guestId: "G-102",
    });
    expect(r102.path).toEqual(["R105", "LOBBY", "EXIT-N"]);
    expect(r102.totalCost).toBe(15);

    await expect(
      h.routingService.getRouteForGuest(h.staffV1, {
        venueId: "V-1",
        incidentId: "INC-1",
        guestId: "G-103",
      })
    ).rejects.toThrow(NoSafeRouteError);

    const { hazard } = await h.routingService.createHazard(h.staffV1, {
      venueId: "V-1",
      incidentId: "INC-1",
      targetType: "NODE",
      targetId: "N-STAIR-A",
      hazardType: "FIRE",
    });

    const rerouted = await h.routingService.getRouteForGuest(h.staffV1, {
      venueId: "V-1",
      incidentId: "INC-1",
      guestId: "G-101",
    });
    expect(rerouted.path).toEqual(["R305", "C3", "STAIR-B", "LOBBY", "EXIT-N"]);
    expect(rerouted.totalCost).toBe(50);
    expect(rerouted.version).toBe(2);

    await h.routingService.clearHazard(h.staffV1, {
      venueId: "V-1",
      incidentId: "INC-1",
      hazardId: hazard.id,
    });
    const restored = await h.routingService.getRouteForGuest(h.staffV1, {
      venueId: "V-1",
      incidentId: "INC-1",
      guestId: "G-101",
    });
    expect(restored.totalCost).toBe(35);
    expect(restored.version).toBe(3);
  });

  it("RR-79 & RR-80: allows elevator for non-FIRE incidents including mobility-flagged guests", () => {
    const h = createTestHarness();
    const nodes = Array.from(h.store.nodes.values()).filter(
      (n) => n.venueId === "V-1"
    );
    const edges = Array.from(h.store.edges.values()).filter(
      (e) => e.venueId === "V-1"
    );

    const res = computeEvacuationRoute({
      nodes,
      edges,
      hazards: [],
      originCode: "R305",
      mobilityFlag: true,
      incidentType: "MEDICAL",
    });
    expect(res.path).toEqual(["R305", "C3", "ELEV-1", "LOBBY", "EXIT-N"]);
    expect(res.totalCost).toBe(25);
  });

  it("RR-87, RR-88 & RR-90: origin-room hazard, origin=EXIT cost 0, and negative edge cost rejection", () => {
    const h = createTestHarness();
    const nodes = Array.from(h.store.nodes.values()).filter(
      (n) => n.venueId === "V-1"
    );
    const edges = Array.from(h.store.edges.values()).filter(
      (e) => e.venueId === "V-1"
    );

    const originHaz = computeEvacuationRoute({
      nodes,
      edges,
      hazards: [
        {
          id: "H-1",
          venueId: "V-1",
          incidentId: "INC-1",
          targetType: "NODE",
          targetId: "N-R305",
          hazardType: "FIRE",
          startsAt: new Date(Date.now() - 1000),
          endsAt: null,
          clearedAt: null,
          createdBy: "S-1",
          createdAt: new Date(),
        },
      ],
      originCode: "R305",
      mobilityFlag: false,
      incidentType: "FIRE",
    });
    expect(originHaz.path[0]).toBe("R305");

    const atExit = computeEvacuationRoute({
      nodes,
      edges,
      hazards: [],
      originCode: "EXIT-N",
      mobilityFlag: false,
      incidentType: "FIRE",
    });
    expect(atExit).toEqual({ path: ["EXIT-N"], totalCost: 0 });

    const badEdges = [...edges, { ...edges[0], id: "BAD", costMeters: -1 }];
    expect(() =>
      computeEvacuationRoute({
        nodes,
        edges: badEdges,
        hazards: [],
        originCode: "R305",
        mobilityFlag: false,
        incidentType: "FIRE",
      })
    ).toThrow(ValidationError);
  });

  it("RR-71 & RR-72: rejects cross-venue hazard target and invalid period", async () => {
    const h = createTestHarness();
    await expect(
      h.routingService.createHazard(h.staffV1, {
        venueId: "V-1",
        incidentId: "INC-1",
        targetType: "NODE",
        targetId: "N-V2-R1",
        hazardType: "FIRE",
      })
    ).rejects.toThrow(ScopeViolationError);

    const now = new Date();
    await expect(
      h.routingService.createHazard(h.staffV1, {
        venueId: "V-1",
        incidentId: "INC-1",
        targetType: "NODE",
        targetId: "N-STAIR-A",
        hazardType: "FIRE",
        startsAt: now,
        endsAt: now,
      })
    ).rejects.toThrow(InvalidHazardError);
  });

  it("RR-95 & BV-64: routes 5,000-node graph under 500ms", () => {
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    for (let i = 0; i < 5000; i++) {
      nodes.push({
        id: `N-${i}`,
        venueId: "V-PERF",
        code: `C-${i}`,
        name: `Node ${i}`,
        floor: 1,
        nodeType: i === 4999 ? "EXIT" : "CORRIDOR",
        isExit: i === 4999,
        blocked: false,
      });
      if (i > 0) {
        edges.push({
          id: `E-${i}`,
          venueId: "V-PERF",
          fromNodeId: `N-${i - 1}`,
          toNodeId: `N-${i}`,
          edgeType: "CORRIDOR",
          costMeters: 1,
          bidirectional: true,
          blocked: false,
        });
      }
    }

    const start = performance.now();
    const res = computeEvacuationRoute({
      nodes,
      edges,
      hazards: [],
      originCode: "C-0",
      mobilityFlag: false,
      incidentType: "FIRE",
    });
    const elapsedMs = performance.now() - start;

    expect(res.totalCost).toBe(4999);
    expect(elapsedMs).toBeLessThan(500);
  });
});
