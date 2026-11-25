from __future__ import annotations

import time
from datetime import datetime, timezone

import pytest

from app.domain.errors import (
    InvalidHazardError,
    NoSafeRouteError,
    ScopeViolationError,
    ValidationError,
)
from app.domain.routing import compute_evacuation_route
from app.domain.types import (
    EdgeType,
    GraphEdge,
    GraphNode,
    Hazard,
    HazardTargetType,
    IncidentType,
    NodeType,
)
from tests.conftest import build_harness


async def test_rr78_to_rr86_section4_reference_routes_and_hazards() -> None:
    h = build_harness()
    r101 = await h.routing_service.get_route_for_guest(h.staff_v1, "V-1", "INC-1", "G-101")
    assert r101.path == ["R305", "C3", "STAIR-A", "LOBBY", "EXIT-N"]
    assert r101.total_cost == 35.0

    r102 = await h.routing_service.get_route_for_guest(h.staff_v1, "V-1", "INC-1", "G-102")
    assert r102.path == ["R105", "LOBBY", "EXIT-N"]
    assert r102.total_cost == 15.0

    with pytest.raises(NoSafeRouteError):
        await h.routing_service.get_route_for_guest(h.staff_v1, "V-1", "INC-1", "G-103")

    haz, version = await h.routing_service.create_hazard(
        h.staff_v1, "V-1", "INC-1", HazardTargetType.NODE, "N-STAIR-A", IncidentType.FIRE
    )
    assert version == 2
    rerouted = await h.routing_service.get_route_for_guest(h.staff_v1, "V-1", "INC-1", "G-101")
    assert rerouted.path == ["R305", "C3", "STAIR-B", "LOBBY", "EXIT-N"]
    assert rerouted.total_cost == 50.0

    _, cleared_ver = await h.routing_service.clear_hazard(h.staff_v1, "V-1", "INC-1", haz.id)
    assert cleared_ver == 3
    restored = await h.routing_service.get_route_for_guest(h.staff_v1, "V-1", "INC-1", "G-101")
    assert restored.total_cost == 35.0


def test_rr79_to_rr90_elevator_origin_hazard_and_validation() -> None:
    h = build_harness()
    nodes = [n for n in h.store.nodes.values() if n.venue_id == "V-1"]
    edges = [e for e in h.store.edges.values() if e.venue_id == "V-1"]

    res = compute_evacuation_route(
        nodes=nodes,
        edges=edges,
        hazards=[],
        origin_code="R305",
        mobility_flag=True,
        incident_type=IncidentType.MEDICAL,
    )
    assert res.path == ["R305", "C3", "ELEV-1", "LOBBY", "EXIT-N"]
    assert res.total_cost == 25.0

    origin_haz = Hazard(
        id="H-1",
        venue_id="V-1",
        incident_id="INC-1",
        target_type=HazardTargetType.NODE,
        target_id="N-R305",
        hazard_type=IncidentType.FIRE,
        starts_at=datetime.now(timezone.utc),
        created_by="S-1",
        created_at=datetime.now(timezone.utc),
    )
    out = compute_evacuation_route(
        nodes=nodes,
        edges=edges,
        hazards=[origin_haz],
        origin_code="R305",
        mobility_flag=False,
        incident_type=IncidentType.FIRE,
    )
    assert out.path[0] == "R305"

    at_exit = compute_evacuation_route(
        nodes=nodes,
        edges=edges,
        hazards=[],
        origin_code="EXIT-N",
        mobility_flag=False,
        incident_type=IncidentType.FIRE,
    )
    assert at_exit.path == ["EXIT-N"] and at_exit.total_cost == 0.0

    bad_edge = GraphEdge("BAD", "V-1", "N-R305", "N-C3", EdgeType.DOOR, -1.0)
    with pytest.raises(ValidationError):
        compute_evacuation_route(
            nodes=nodes,
            edges=[*edges, bad_edge],
            hazards=[],
            origin_code="R305",
            mobility_flag=False,
            incident_type=IncidentType.FIRE,
        )


async def test_rr71_rr72_hazard_scope_and_period() -> None:
    h = build_harness()
    with pytest.raises(ScopeViolationError):
        await h.routing_service.create_hazard(
            h.staff_v1, "V-1", "INC-1", HazardTargetType.NODE, "N-V2-R1", IncidentType.FIRE
        )
    now = datetime.now(timezone.utc)
    with pytest.raises(InvalidHazardError):
        await h.routing_service.create_hazard(
            h.staff_v1,
            "V-1",
            "INC-1",
            HazardTargetType.NODE,
            "N-STAIR-A",
            IncidentType.FIRE,
            starts_at=now,
            ends_at=now,
        )


def test_rr95_5000_node_graph_under_500ms() -> None:
    nodes: list[GraphNode] = []
    edges: list[GraphEdge] = []
    for i in range(5000):
        nodes.append(
            GraphNode(
                id=f"N-{i}",
                venue_id="V-PERF",
                code=f"C-{i}",
                name=f"Node {i}",
                floor=1,
                node_type=NodeType.EXIT if i == 4999 else NodeType.CORRIDOR,
                is_exit=(i == 4999),
            )
        )
        if i > 0:
            edges.append(
                GraphEdge(
                    id=f"E-{i}",
                    venue_id="V-PERF",
                    from_node_id=f"N-{i - 1}",
                    to_node_id=f"N-{i}",
                    edge_type=EdgeType.CORRIDOR,
                    cost_meters=1.0,
                )
            )
    t0 = time.perf_counter()
    res = compute_evacuation_route(
        nodes=nodes,
        edges=edges,
        hazards=[],
        origin_code="C-0",
        mobility_flag=False,
        incident_type=IncidentType.FIRE,
    )
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert res.total_cost == 4999.0
    assert elapsed_ms < 500.0
