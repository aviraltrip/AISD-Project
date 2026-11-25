import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.venue.upsert({
    where: { id: "V-1" },
    update: {},
    create: {
      id: "V-1",
      name: "Grand Horizon Hotel",
      venueType: "HOTEL",
      autoApproveProposals: false,
      latitude: 12.9716,
      longitude: 77.5946,
    },
  });

  await prisma.venue.upsert({
    where: { id: "V-2" },
    update: {},
    create: {
      id: "V-2",
      name: "Metro Convention Center",
      venueType: "STADIUM",
      autoApproveProposals: false,
      latitude: 12.9352,
      longitude: 77.6245,
    },
  });

  const nodes = [
    { id: "N-R305", venueId: "V-1", code: "R305", name: "Room 305", floor: 3, nodeType: "ROOM" as const, isExit: false, x: 10, y: 20 },
    { id: "N-C3", venueId: "V-1", code: "C3", name: "Floor 3 Corridor", floor: 3, nodeType: "CORRIDOR" as const, isExit: false, x: 35, y: 20 },
    { id: "N-STAIR-A", venueId: "V-1", code: "STAIR-A", name: "Stairwell A", floor: 2, nodeType: "STAIRS" as const, isExit: false, x: 55, y: 15 },
    { id: "N-STAIR-B", venueId: "V-1", code: "STAIR-B", name: "Stairwell B", floor: 2, nodeType: "STAIRS" as const, isExit: false, x: 55, y: 35 },
    { id: "N-ELEV-1", venueId: "V-1", code: "ELEV-1", name: "Main Elevator", floor: 2, nodeType: "ELEVATOR" as const, isExit: false, x: 45, y: 45 },
    { id: "N-LOBBY", venueId: "V-1", code: "LOBBY", name: "Ground Lobby", floor: 1, nodeType: "CORRIDOR" as const, isExit: false, x: 75, y: 25 },
    { id: "N-EXIT-N", venueId: "V-1", code: "EXIT-N", name: "North Exit", floor: 1, nodeType: "EXIT" as const, isExit: true, x: 95, y: 15 },
    { id: "N-EXIT-S", venueId: "V-1", code: "EXIT-S", name: "South Exit", floor: 1, nodeType: "EXIT" as const, isExit: true, x: 95, y: 40 },
    { id: "N-R105", venueId: "V-1", code: "R105", name: "Room 105 (Accessible)", floor: 1, nodeType: "ROOM" as const, isExit: false, x: 65, y: 45 },
    { id: "N-V2-R1", venueId: "V-2", code: "R-V2-1", name: "Hall A", floor: 1, nodeType: "ROOM" as const, isExit: false, x: 20, y: 20 },
    { id: "N-V2-EXIT", venueId: "V-2", code: "V2-EXIT", name: "Main Gate", floor: 1, nodeType: "EXIT" as const, isExit: true, x: 80, y: 20 },
  ];

  for (const node of nodes) {
    await prisma.graphNode.upsert({
      where: { id: node.id },
      update: {},
      create: node,
    });
  }

  const edges = [
    { id: "E1", venueId: "V-1", fromNodeId: "N-R305", toNodeId: "N-C3", edgeType: "DOOR" as const, costMeters: 5 },
    { id: "E2-A", venueId: "V-1", fromNodeId: "N-C3", toNodeId: "N-STAIR-A", edgeType: "STAIRS" as const, costMeters: 12.5 },
    { id: "E2-B", venueId: "V-1", fromNodeId: "N-STAIR-A", toNodeId: "N-LOBBY", edgeType: "STAIRS" as const, costMeters: 12.5 },
    { id: "E3-A", venueId: "V-1", fromNodeId: "N-C3", toNodeId: "N-STAIR-B", edgeType: "STAIRS" as const, costMeters: 20 },
    { id: "E3-B", venueId: "V-1", fromNodeId: "N-STAIR-B", toNodeId: "N-LOBBY", edgeType: "STAIRS" as const, costMeters: 20 },
    { id: "E4-A", venueId: "V-1", fromNodeId: "N-C3", toNodeId: "N-ELEV-1", edgeType: "ELEVATOR" as const, costMeters: 7.5 },
    { id: "E4-B", venueId: "V-1", fromNodeId: "N-ELEV-1", toNodeId: "N-LOBBY", edgeType: "ELEVATOR" as const, costMeters: 7.5 },
    { id: "E5", venueId: "V-1", fromNodeId: "N-LOBBY", toNodeId: "N-EXIT-N", edgeType: "CORRIDOR" as const, costMeters: 5 },
    { id: "E6", venueId: "V-1", fromNodeId: "N-LOBBY", toNodeId: "N-EXIT-S", edgeType: "CORRIDOR" as const, costMeters: 20 },
    { id: "E7", venueId: "V-1", fromNodeId: "N-R105", toNodeId: "N-LOBBY", edgeType: "CORRIDOR" as const, costMeters: 10 },
    { id: "E-V2-1", venueId: "V-2", fromNodeId: "N-V2-R1", toNodeId: "N-V2-EXIT", edgeType: "CORRIDOR" as const, costMeters: 15 },
  ];

  for (const edge of edges) {
    await prisma.graphEdge.upsert({
      where: { id: edge.id },
      update: {},
      create: edge,
    });
  }

  await prisma.venuePolicy.upsert({
    where: { venueId_category: { venueId: "V-1", category: "FIRE" } },
    update: {},
    create: {
      id: "POL-V1-FIRE",
      venueId: "V-1",
      category: "FIRE",
      dispatchThreshold: 4,
      responderTypes: ["fire"],
      responderContacts: { fire: "+919000000001", medical: "+919000000002", police: "+919000000003" },
      channels: ["SMS"],
    },
  });
}

main()
  .finally(async () => {
    await prisma.$disconnect();
  });
