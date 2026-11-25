import { NoSafeRouteError, ValidationError } from "./errors";
import { isHazardActiveAt } from "./hazardRules";
import { GraphEdge, GraphNode, Hazard, IncidentType } from "./types";

export interface RouteComputationInput {
  nodes: GraphNode[];
  edges: GraphEdge[];
  hazards: Hazard[];
  originCode: string;
  mobilityFlag: boolean;
  incidentType: IncidentType;
  now?: Date;
}

export interface RouteComputationResult {
  path: string[];
  totalCost: number;
}

interface HeapItem {
  nodeId: string;
  cost: number;
}

class MinHeap {
  private items: HeapItem[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: HeapItem): void {
    this.items.push(item);
    this.bubbleUp(this.items.length - 1);
  }

  pop(): HeapItem | undefined {
    if (this.items.length === 0) {
      return undefined;
    }
    const top = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  private bubbleUp(index: number): void {
    while (index > 0) {
      const parentIndex = (index - 1) >> 1;
      if (this.items[index].cost >= this.items[parentIndex].cost) {
        break;
      }
      const temp = this.items[index];
      this.items[index] = this.items[parentIndex];
      this.items[parentIndex] = temp;
      index = parentIndex;
    }
  }

  private sinkDown(index: number): void {
    const length = this.items.length;
    while (true) {
      let smallest = index;
      const left = 2 * index + 1;
      const right = 2 * index + 2;

      if (left < length && this.items[left].cost < this.items[smallest].cost) {
        smallest = left;
      }
      if (right < length && this.items[right].cost < this.items[smallest].cost) {
        smallest = right;
      }
      if (smallest === index) {
        break;
      }
      const temp = this.items[index];
      this.items[index] = this.items[smallest];
      this.items[smallest] = temp;
      index = smallest;
    }
  }
}

export function computeEvacuationRoute(
  input: RouteComputationInput
): RouteComputationResult {
  const now = input.now ?? new Date();
  const nodeById = new Map<string, GraphNode>();
  const nodeByCode = new Map<string, GraphNode>();

  for (const node of input.nodes) {
    nodeById.set(node.id, node);
    nodeByCode.set(node.code, node);
  }

  const originNode = nodeByCode.get(input.originCode);
  if (!originNode) {
    throw new ValidationError(`Origin node '${input.originCode}' not found in venue graph`);
  }

  for (const edge of input.edges) {
    if (
      typeof edge.costMeters !== "number" ||
      !Number.isFinite(edge.costMeters) ||
      edge.costMeters < 0
    ) {
      throw new ValidationError(
        `Invalid edge cost for edge '${edge.id}': must be a non-negative finite number`
      );
    }
  }

  const hazardNodes = new Set<string>();
  const hazardEdges = new Set<string>();

  for (const hazard of input.hazards) {
    if (!isHazardActiveAt(hazard, now)) {
      continue;
    }
    if (hazard.targetType === "NODE") {
      hazardNodes.add(hazard.targetId);
    } else if (hazard.targetType === "EDGE") {
      hazardEdges.add(hazard.targetId);
    }
  }

  if (originNode.isExit && !hazardNodes.has(originNode.id) && !originNode.blocked) {
    return {
      path: [originNode.code],
      totalCost: 0,
    };
  }

  const isNodePassable = (node: GraphNode): boolean => {
    if (node.id === originNode.id) {
      return true;
    }
    if (node.blocked || hazardNodes.has(node.id)) {
      return false;
    }
    if (input.mobilityFlag && node.nodeType === "STAIRS") {
      return false;
    }
    if (input.incidentType === "FIRE" && node.nodeType === "ELEVATOR") {
      return false;
    }
    return true;
  };

  const isEdgePassable = (edge: GraphEdge): boolean => {
    if (edge.blocked || hazardEdges.has(edge.id)) {
      return false;
    }
    if (input.mobilityFlag && edge.edgeType === "STAIRS") {
      return false;
    }
    if (input.incidentType === "FIRE" && edge.edgeType === "ELEVATOR") {
      return false;
    }
    return true;
  };

  const adjacency = new Map<string, Array<{ neighborId: string; cost: number }>>();
  for (const node of input.nodes) {
    adjacency.set(node.id, []);
  }

  for (const edge of input.edges) {
    if (!isEdgePassable(edge)) {
      continue;
    }
    const fromNode = nodeById.get(edge.fromNodeId);
    const toNode = nodeById.get(edge.toNodeId);
    if (!fromNode || !toNode) {
      continue;
    }
    if (isNodePassable(fromNode) && isNodePassable(toNode)) {
      adjacency.get(edge.fromNodeId)!.push({
        neighborId: edge.toNodeId,
        cost: edge.costMeters,
      });
    }
    if (edge.bidirectional && isNodePassable(toNode) && isNodePassable(fromNode)) {
      adjacency.get(edge.toNodeId)!.push({
        neighborId: edge.fromNodeId,
        cost: edge.costMeters,
      });
    }
  }

  for (const neighbors of adjacency.values()) {
    neighbors.sort((a, b) => {
      const codeA = nodeById.get(a.neighborId)?.code ?? "";
      const codeB = nodeById.get(b.neighborId)?.code ?? "";
      return codeA.localeCompare(codeB);
    });
  }

  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const visited = new Set<string>();
  const heap = new MinHeap();

  dist.set(originNode.id, 0);
  prev.set(originNode.id, null);
  heap.push({ nodeId: originNode.id, cost: 0 });

  let bestExitNodeId: string | null = null;
  let bestExitCost = Infinity;

  while (heap.size > 0) {
    const current = heap.pop()!;
    if (visited.has(current.nodeId)) {
      continue;
    }
    visited.add(current.nodeId);

    const currentNode = nodeById.get(current.nodeId)!;
    if (
      currentNode.isExit &&
      !hazardNodes.has(currentNode.id) &&
      !currentNode.blocked
    ) {
      if (
        current.cost < bestExitCost ||
        (current.cost === bestExitCost &&
          bestExitNodeId !== null &&
          currentNode.code.localeCompare(nodeById.get(bestExitNodeId)!.code) < 0)
      ) {
        bestExitCost = current.cost;
        bestExitNodeId = currentNode.id;
      }
      continue;
    }

    if (current.cost > bestExitCost) {
      break;
    }

    const neighbors = adjacency.get(current.nodeId) ?? [];
    for (const edge of neighbors) {
      if (visited.has(edge.neighborId)) {
        continue;
      }
      const nextCost = current.cost + edge.cost;
      const existingCost = dist.get(edge.neighborId);
      if (existingCost === undefined || nextCost < existingCost) {
        dist.set(edge.neighborId, nextCost);
        prev.set(edge.neighborId, current.nodeId);
        heap.push({ nodeId: edge.neighborId, cost: nextCost });
      }
    }
  }

  if (bestExitNodeId === null) {
    throw new NoSafeRouteError(
      `No safe evacuation route from '${input.originCode}'`
    );
  }

  const path: string[] = [];
  let cursor: string | null = bestExitNodeId;
  while (cursor !== null) {
    const node = nodeById.get(cursor)!;
    path.push(node.code);
    cursor = prev.get(cursor) ?? null;
  }
  path.reverse();

  return {
    path,
    totalCost: bestExitCost,
  };
}
