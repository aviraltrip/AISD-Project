import { NoSafeRouteError, ValidationError } from "./errors";
import { isHazardActiveAt } from "./hazard-rules";
import type { GraphEdge, GraphNode, Hazard, IncidentType } from "./types";

export interface RouteComputationResult {
  path: string[];
  totalCost: number;
}

interface HeapItem {
  cost: number;
  code: string;
  id: string;
}

class MinHeap {
  private items: HeapItem[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: HeapItem): void {
    this.items.push(item);
    let idx = this.items.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.compare(this.items[idx], this.items[parent]) < 0) {
        [this.items[idx], this.items[parent]] = [this.items[parent], this.items[idx]];
        idx = parent;
      } else {
        break;
      }
    }
  }

  pop(): HeapItem | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      let idx = 0;
      const n = this.items.length;
      while (true) {
        let best = idx;
        const left = 2 * idx + 1;
        const right = 2 * idx + 2;
        if (left < n && this.compare(this.items[left], this.items[best]) < 0) best = left;
        if (right < n && this.compare(this.items[right], this.items[best]) < 0) best = right;
        if (best === idx) break;
        [this.items[idx], this.items[best]] = [this.items[best], this.items[idx]];
        idx = best;
      }
    }
    return top;
  }

  private compare(a: HeapItem, b: HeapItem): number {
    if (a.cost !== b.cost) return a.cost - b.cost;
    return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
  }
}

/**
 * FR-07 / ADR-003: Pure hazard-aware, accessibility-constrained Dijkstra evacuation router.
 * Zero I/O, zero Prisma/Next/LangGraph imports.
 */
export function computeEvacuationRoute(params: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  hazards: Hazard[];
  originCode: string;
  mobilityFlag: boolean;
  incidentType: IncidentType;
  now?: Date;
}): RouteComputationResult {
  const { nodes, edges, hazards, originCode, mobilityFlag, incidentType } = params;
  const evalTime = params.now ?? new Date();

  const nodeById = new Map<string, GraphNode>();
  const nodeByCode = new Map<string, GraphNode>();
  for (const n of nodes) {
    nodeById.set(n.id, n);
    nodeByCode.set(n.code, n);
  }

  const originNode = nodeByCode.get(originCode);
  if (!originNode) {
    throw new ValidationError(`Origin node '${originCode}' not found in venue graph`);
  }

  for (const edge of edges) {
    if (
      typeof edge.costMeters !== "number" ||
      !Number.isFinite(edge.costMeters) ||
      edge.costMeters < 0
    ) {
      throw new ValidationError(
        `Invalid edge cost for edge '${edge.id}': must be a non-negative finite number`,
      );
    }
  }

  const hazardNodes = new Set<string>();
  const hazardEdges = new Set<string>();
  for (const h of hazards) {
    if (!isHazardActiveAt(h, evalTime)) continue;
    if (h.targetType === "NODE") hazardNodes.add(h.targetId);
    else if (h.targetType === "EDGE") hazardEdges.add(h.targetId);
  }

  if (originNode.isExit && !hazardNodes.has(originNode.id) && !originNode.blocked) {
    return { path: [originNode.code], totalCost: 0 };
  }

  const isNodePassable = (node: GraphNode): boolean => {
    if (node.id === originNode.id) return true; // RR-87: always allow leaving origin room
    if (node.blocked || hazardNodes.has(node.id)) return false;
    if (mobilityFlag && node.nodeType === "STAIRS") return false;
    if (incidentType === "FIRE" && node.nodeType === "ELEVATOR") return false;
    return true;
  };

  const isEdgePassable = (edge: GraphEdge): boolean => {
    if (edge.blocked || hazardEdges.has(edge.id)) return false;
    if (mobilityFlag && edge.edgeType === "STAIRS") return false;
    if (incidentType === "FIRE" && edge.edgeType === "ELEVATOR") return false;
    return true;
  };

  const adjacency = new Map<string, Array<{ code: string; id: string; cost: number }>>();
  for (const n of nodes) adjacency.set(n.id, []);

  for (const edge of edges) {
    if (!isEdgePassable(edge)) continue;
    const fromNode = nodeById.get(edge.fromNodeId);
    const toNode = nodeById.get(edge.toNodeId);
    if (!fromNode || !toNode) continue;
    if (isNodePassable(fromNode) && isNodePassable(toNode)) {
      adjacency.get(edge.fromNodeId)!.push({ code: toNode.code, id: toNode.id, cost: edge.costMeters });
      if (edge.bidirectional) {
        adjacency.get(edge.toNodeId)!.push({ code: fromNode.code, id: fromNode.id, cost: edge.costMeters });
      }
    }
  }

  for (const neighbors of adjacency.values()) {
    neighbors.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
  }

  const dist = new Map<string, number>([[originNode.id, 0]]);
  const prev = new Map<string, string | null>([[originNode.id, null]]);
  const visited = new Set<string>();
  const heap = new MinHeap();
  heap.push({ cost: 0, code: originNode.code, id: originNode.id });

  let bestExitId: string | null = null;
  let bestExitCost = Number.POSITIVE_INFINITY;

  while (heap.size > 0) {
    const cur = heap.pop()!;
    if (visited.has(cur.id)) continue;
    visited.add(cur.id);

    const curNode = nodeById.get(cur.id)!;
    if (curNode.isExit && !hazardNodes.has(cur.id) && !curNode.blocked) {
      if (
        cur.cost < bestExitCost ||
        (cur.cost === bestExitCost && bestExitId !== null && cur.code < nodeById.get(bestExitId)!.code)
      ) {
        bestExitCost = cur.cost;
        bestExitId = cur.id;
      }
      continue;
    }

    if (cur.cost > bestExitCost) break;

    for (const next of adjacency.get(cur.id) ?? []) {
      if (visited.has(next.id)) continue;
      const nextCost = cur.cost + next.cost;
      const existing = dist.get(next.id);
      if (existing === undefined || nextCost < existing) {
        dist.set(next.id, nextCost);
        prev.set(next.id, cur.id);
        heap.push({ cost: nextCost, code: next.code, id: next.id });
      }
    }
  }

  if (bestExitId === null) {
    throw new NoSafeRouteError(
      `No safe evacuation route from '${originCode}' under current hazards and constraints`,
    );
  }

  const path: string[] = [];
  let cursor: string | null = bestExitId;
  while (cursor !== null) {
    path.push(nodeById.get(cursor)!.code);
    cursor = prev.get(cursor) ?? null;
  }
  path.reverse();

  return { path, totalCost: bestExitCost };
}
