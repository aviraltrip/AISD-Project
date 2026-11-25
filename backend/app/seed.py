from __future__ import annotations

import os
from datetime import datetime, timezone

from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.types import (
    EdgeType,
    GraphEdge,
    GraphNode,
    Guest,
    GuestStatus,
    Incident,
    IncidentStatus,
    IncidentType,
    NodeType,
    Venue,
    VenuePolicy,
)
from app.repositories.memory import MemoryStore
from app.repositories.models import (
    GraphEdgeModel,
    GraphNodeModel,
    VenueModel,
    VenuePolicyModel,
)


def default_venues() -> list[Venue]:
    return [
        Venue(
            id="V-1",
            name="Grand Horizon Hotel",
            venue_type="HOTEL",
            auto_approve_proposals=False,
            latitude=12.9716,
            longitude=77.5946,
        ),
        Venue(
            id="V-2",
            name="Metro Convention Center",
            venue_type="STADIUM",
            auto_approve_proposals=False,
            latitude=12.9352,
            longitude=77.6245,
        ),
    ]


def default_nodes() -> list[GraphNode]:
    return [
        GraphNode("N-R305", "V-1", "R305", "Room 305", 3, NodeType.ROOM, False, False, 10, 20),
        GraphNode("N-C3", "V-1", "C3", "Floor 3 Corridor", 3, NodeType.CORRIDOR, False, False, 35, 20),
        GraphNode("N-STAIR-A", "V-1", "STAIR-A", "Stairwell A", 2, NodeType.STAIRS, False, False, 55, 15),
        GraphNode("N-STAIR-B", "V-1", "STAIR-B", "Stairwell B", 2, NodeType.STAIRS, False, False, 55, 35),
        GraphNode("N-ELEV-1", "V-1", "ELEV-1", "Main Elevator", 2, NodeType.ELEVATOR, False, False, 45, 45),
        GraphNode("N-LOBBY", "V-1", "LOBBY", "Ground Lobby", 1, NodeType.CORRIDOR, False, False, 75, 25),
        GraphNode("N-EXIT-N", "V-1", "EXIT-N", "North Exit", 1, NodeType.EXIT, True, False, 95, 15),
        GraphNode("N-EXIT-S", "V-1", "EXIT-S", "South Exit", 1, NodeType.EXIT, True, False, 95, 40),
        GraphNode("N-R105", "V-1", "R105", "Room 105 (Accessible)", 1, NodeType.ROOM, False, False, 65, 45),
        GraphNode("N-V2-R1", "V-2", "R-V2-1", "Hall A", 1, NodeType.ROOM, False, False, 20, 20),
        GraphNode("N-V2-EXIT", "V-2", "V2-EXIT", "Main Gate", 1, NodeType.EXIT, True, False, 80, 20),
    ]


def default_edges() -> list[GraphEdge]:
    return [
        GraphEdge("E1", "V-1", "N-R305", "N-C3", EdgeType.DOOR, 5.0),
        GraphEdge("E2-A", "V-1", "N-C3", "N-STAIR-A", EdgeType.STAIRS, 12.5),
        GraphEdge("E2-B", "V-1", "N-STAIR-A", "N-LOBBY", EdgeType.STAIRS, 12.5),
        GraphEdge("E3-A", "V-1", "N-C3", "N-STAIR-B", EdgeType.STAIRS, 20.0),
        GraphEdge("E3-B", "V-1", "N-STAIR-B", "N-LOBBY", EdgeType.STAIRS, 20.0),
        GraphEdge("E4-A", "V-1", "N-C3", "N-ELEV-1", EdgeType.ELEVATOR, 7.5),
        GraphEdge("E4-B", "V-1", "N-ELEV-1", "N-LOBBY", EdgeType.ELEVATOR, 7.5),
        GraphEdge("E5", "V-1", "N-LOBBY", "N-EXIT-N", EdgeType.CORRIDOR, 5.0),
        GraphEdge("E6", "V-1", "N-LOBBY", "N-EXIT-S", EdgeType.CORRIDOR, 20.0),
        GraphEdge("E7", "V-1", "N-R105", "N-LOBBY", EdgeType.CORRIDOR, 10.0),
        GraphEdge("E-V2-1", "V-2", "N-V2-R1", "N-V2-EXIT", EdgeType.CORRIDOR, 15.0),
    ]


def default_policies() -> list[VenuePolicy]:
    contacts = {
        "fire": os.getenv("V1_FIRE_CONTACT", "+919000000001"),
        "medical": os.getenv("V1_MEDICAL_CONTACT", "+919000000002"),
        "police": os.getenv("V1_POLICE_CONTACT", "+919000000003"),
    }
    return [
        VenuePolicy("POL-V1-FIRE", "V-1", IncidentType.FIRE, 4, ["fire"], contacts, ["SMS"]),
        VenuePolicy(
            "POL-V1-MED",
            "V-1",
            IncidentType.MEDICAL,
            4,
            ["medical"],
            {"medical": contacts["medical"]},
            ["SMS"],
        ),
        VenuePolicy(
            "POL-V1-SEC",
            "V-1",
            IncidentType.SECURITY,
            4,
            ["police"],
            {"police": contacts["police"]},
            ["SMS"],
        ),
        VenuePolicy(
            "POL-V2-FIRE",
            "V-2",
            IncidentType.FIRE,
            4,
            ["fire"],
            {"fire": os.getenv("V2_FIRE_CONTACT", "+919111111111")},
            ["SMS"],
        ),
    ]


def seed_memory_store(
    store: MemoryStore,
    include_test_guests: bool = False,
    seed_active_incident: bool = False,
    auto_approve_v1: bool = False,
) -> None:
    for venue in default_venues():
        if venue.id == "V-1":
            venue.auto_approve_proposals = auto_approve_v1
        store.venues[venue.id] = venue

    for node in default_nodes():
        store.nodes[node.id] = node

    for edge in default_edges():
        store.edges[edge.id] = edge

    for policy in default_policies():
        store.policies[f"{policy.venue_id}:{policy.category.value}"] = policy

    now = datetime.now(timezone.utc)
    if include_test_guests:
        store.guests["G-101"] = Guest("G-101", "V-1", "Guest 101", "R305", 3, False, GuestStatus.CHECKED_IN, now, now, "QR-101")
        store.guests["G-102"] = Guest("G-102", "V-1", "Guest 102", "R105", 1, True, GuestStatus.CHECKED_IN, now, now, "QR-102")
        store.guests["G-103"] = Guest("G-103", "V-1", "Guest 103", "R305", 3, True, GuestStatus.CHECKED_IN, now, now, "QR-103")

    if seed_active_incident:
        store.incidents["INC-1"] = Incident(
            id="INC-1",
            venue_id="V-1",
            type=IncidentType.FIRE,
            status=IncidentStatus.ACTIVE,
            severity=4,
            raised_by="S-1",
            route_version=1,
            created_at=now,
        )


async def seed_postgres(session: AsyncSession) -> None:
    for v in default_venues():
        await session.merge(
            VenueModel(
                id=v.id,
                name=v.name,
                venue_type=v.venue_type,
                auto_approve_proposals=v.auto_approve_proposals,
                latitude=v.latitude,
                longitude=v.longitude,
            )
        )
    for n in default_nodes():
        await session.merge(
            GraphNodeModel(
                id=n.id,
                venue_id=n.venue_id,
                code=n.code,
                name=n.name,
                floor=n.floor,
                node_type=n.node_type.value,
                is_exit=n.is_exit,
                blocked=n.blocked,
                x=n.x,
                y=n.y,
            )
        )
    for e in default_edges():
        await session.merge(
            GraphEdgeModel(
                id=e.id,
                venue_id=e.venue_id,
                from_node_id=e.from_node_id,
                to_node_id=e.to_node_id,
                edge_type=e.edge_type.value,
                cost_meters=e.cost_meters,
                bidirectional=e.bidirectional,
                blocked=e.blocked,
            )
        )
    for p in default_policies():
        await session.merge(
            VenuePolicyModel(
                id=p.id,
                venue_id=p.venue_id,
                category=p.category.value,
                dispatch_threshold=p.dispatch_threshold,
                responder_types=p.responder_types,
                responder_contacts=p.responder_contacts,
                channels=p.channels,
            )
        )
    await session.commit()
