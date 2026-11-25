from __future__ import annotations

import heapq
import math
from dataclasses import dataclass
from datetime import datetime, timezone

from .errors import NoSafeRouteError, ValidationError
from .hazard_rules import is_hazard_active_at
from .types import (
    EdgeType,
    GraphEdge,
    GraphNode,
    Hazard,
    HazardTargetType,
    IncidentType,
    NodeType,
)


@dataclass(frozen=True)
class RouteComputationResult:
    path: list[str]
    total_cost: float


def compute_evacuation_route(
    nodes: list[GraphNode],
    edges: list[GraphEdge],
    hazards: list[Hazard],
    origin_code: str,
    mobility_flag: bool,
    incident_type: IncidentType,
    now: datetime | None = None,
) -> RouteComputationResult:
    eval_time = now or datetime.now(timezone.utc)
    node_by_id = {n.id: n for n in nodes}
    node_by_code = {n.code: n for n in nodes}

    origin_node = node_by_code.get(origin_code)
    if origin_node is None:
        raise ValidationError(f"Origin node '{origin_code}' not found in venue graph")

    for edge in edges:
        if (
            isinstance(edge.cost_meters, bool)
            or not isinstance(edge.cost_meters, (int, float))
            or not math.isfinite(edge.cost_meters)
            or edge.cost_meters < 0
        ):
            raise ValidationError(
                f"Invalid edge cost for edge '{edge.id}': must be a non-negative finite number"
            )

    hazard_nodes: set[str] = set()
    hazard_edges: set[str] = set()
    for hazard in hazards:
        if not is_hazard_active_at(hazard, eval_time):
            continue
        if hazard.target_type == HazardTargetType.NODE:
            hazard_nodes.add(hazard.target_id)
        elif hazard.target_type == HazardTargetType.EDGE:
            hazard_edges.add(hazard.target_id)

    if origin_node.is_exit and origin_node.id not in hazard_nodes and not origin_node.blocked:
        return RouteComputationResult(path=[origin_node.code], total_cost=0.0)

    def is_node_passable(node: GraphNode) -> bool:
        if node.id == origin_node.id:
            return True
        if node.blocked or node.id in hazard_nodes:
            return False
        if mobility_flag and node.node_type == NodeType.STAIRS:
            return False
        return not (incident_type == IncidentType.FIRE and node.node_type == NodeType.ELEVATOR)

    def is_edge_passable(edge: GraphEdge) -> bool:
        if edge.blocked or edge.id in hazard_edges:
            return False
        if mobility_flag and edge.edge_type == EdgeType.STAIRS:
            return False
        return not (incident_type == IncidentType.FIRE and edge.edge_type == EdgeType.ELEVATOR)

    adjacency: dict[str, list[tuple[str, str, float]]] = {n.id: [] for n in nodes}
    for edge in edges:
        if not is_edge_passable(edge):
            continue
        from_node = node_by_id.get(edge.from_node_id)
        to_node = node_by_id.get(edge.to_node_id)
        if from_node is None or to_node is None:
            continue
        if is_node_passable(from_node) and is_node_passable(to_node):
            adjacency[edge.from_node_id].append((to_node.code, edge.to_node_id, edge.cost_meters))
        if edge.bidirectional and is_node_passable(to_node) and is_node_passable(from_node):
            adjacency[edge.to_node_id].append((from_node.code, edge.from_node_id, edge.cost_meters))

    for neighbors in adjacency.values():
        neighbors.sort(key=lambda item: item[0])

    dist: dict[str, float] = {origin_node.id: 0.0}
    prev: dict[str, str | None] = {origin_node.id: None}
    visited: set[str] = set()
    heap: list[tuple[float, str, str]] = [(0.0, origin_node.code, origin_node.id)]

    best_exit_id: str | None = None
    best_exit_cost = math.inf

    while heap:
        current_cost, current_code, current_id = heapq.heappop(heap)
        if current_id in visited:
            continue
        visited.add(current_id)

        current_node = node_by_id[current_id]
        if current_node.is_exit and current_id not in hazard_nodes and not current_node.blocked:
            if current_cost < best_exit_cost or (
                current_cost == best_exit_cost
                and best_exit_id is not None
                and current_code < node_by_id[best_exit_id].code
            ):
                best_exit_cost = current_cost
                best_exit_id = current_id
            continue

        if current_cost > best_exit_cost:
            break

        for neighbor_code, neighbor_id, edge_cost in adjacency[current_id]:
            if neighbor_id in visited:
                continue
            next_cost = current_cost + edge_cost
            existing = dist.get(neighbor_id)
            if existing is None or next_cost < existing:
                dist[neighbor_id] = next_cost
                prev[neighbor_id] = current_id
                heapq.heappush(heap, (next_cost, neighbor_code, neighbor_id))

    if best_exit_id is None:
        raise NoSafeRouteError(f"No safe evacuation route from '{origin_code}'")

    path: list[str] = []
    cursor: str | None = best_exit_id
    while cursor is not None:
        path.append(node_by_id[cursor].code)
        cursor = prev.get(cursor)
    path.reverse()

    return RouteComputationResult(path=path, total_cost=best_exit_cost)
