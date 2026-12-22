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
      venueType: "CONVENTION",
      autoApproveProposals: false,
      latitude: 12.9352,
      longitude: 77.6245,
    },
  });

  const nodes = [
    { id: "N-R305", venueId: "V-1", code: "R305", name: "Room 305", floor: 3, nodeType: "ROOM", isExit: false, x: 80, y: 80 },
    { id: "N-C3", venueId: "V-1", code: "C3", name: "Floor 3 Corridor", floor: 3, nodeType: "CORRIDOR", isExit: false, x: 220, y: 80 },
    { id: "N-STAIR-A", venueId: "V-1", code: "STAIR-A", name: "Stairwell A", floor: 2, nodeType: "STAIRS", isExit: false, x: 360, y: 80 },
    { id: "N-STAIR-B", venueId: "V-1", code: "STAIR-B", name: "Stairwell B", floor: 2, nodeType: "STAIRS", isExit: false, x: 360, y: 180 },
    { id: "N-ELEV-1", venueId: "V-1", code: "ELEV-1", name: "Elevator 1", floor: 2, nodeType: "ELEVATOR", isExit: false, x: 220, y: 180 },
    { id: "N-R105", venueId: "V-1", code: "R105", name: "Room 105", floor: 1, nodeType: "ROOM", isExit: false, x: 80, y: 280 },
    { id: "N-LOBBY", venueId: "V-1", code: "LOBBY", name: "Main Lobby", floor: 1, nodeType: "CORRIDOR", isExit: false, x: 500, y: 180 },
    { id: "N-EXIT-N", venueId: "V-1", code: "EXIT-N", name: "North Exit", floor: 1, nodeType: "EXIT", isExit: true, x: 640, y: 100 },
    { id: "N-EXIT-S", venueId: "V-1", code: "EXIT-S", name: "South Exit", floor: 1, nodeType: "EXIT", isExit: true, x: 640, y: 260 },
    { id: "N-V2-R1", venueId: "V-2", code: "R-V2-1", name: "Hall A", floor: 1, nodeType: "ROOM", isExit: false, x: 100, y: 100 },
    { id: "N-V2-EXIT", venueId: "V-2", code: "V2-EXIT", name: "Main Gate", floor: 1, nodeType: "EXIT", isExit: true, x: 300, y: 100 },
  ];

  for (const n of nodes) {
    await prisma.graphNode.upsert({ where: { id: n.id }, update: n, create: n });
  }

  const edges = [
    { id: "E1", venueId: "V-1", fromNodeId: "N-R305", toNodeId: "N-C3", edgeType: "DOOR", costMeters: 5 },
    { id: "E2", venueId: "V-1", fromNodeId: "N-C3", toNodeId: "N-STAIR-A", edgeType: "STAIRS", costMeters: 15 },
    { id: "E2b", venueId: "V-1", fromNodeId: "N-STAIR-A", toNodeId: "N-LOBBY", edgeType: "STAIRS", costMeters: 10 },
    { id: "E3", venueId: "V-1", fromNodeId: "N-C3", toNodeId: "N-STAIR-B", edgeType: "STAIRS", costMeters: 20 },
    { id: "E3b", venueId: "V-1", fromNodeId: "N-STAIR-B", toNodeId: "N-LOBBY", edgeType: "STAIRS", costMeters: 20 },
    { id: "E4", venueId: "V-1", fromNodeId: "N-C3", toNodeId: "N-ELEV-1", edgeType: "ELEVATOR", costMeters: 10 },
    { id: "E4b", venueId: "V-1", fromNodeId: "N-ELEV-1", toNodeId: "N-LOBBY", edgeType: "ELEVATOR", costMeters: 5 },
    { id: "E5", venueId: "V-1", fromNodeId: "N-LOBBY", toNodeId: "N-EXIT-N", edgeType: "CORRIDOR", costMeters: 5 },
    { id: "E6", venueId: "V-1", fromNodeId: "N-LOBBY", toNodeId: "N-EXIT-S", edgeType: "CORRIDOR", costMeters: 20 },
    { id: "E7", venueId: "V-1", fromNodeId: "N-R105", toNodeId: "N-LOBBY", edgeType: "CORRIDOR", costMeters: 10 },
    { id: "E-V2-1", venueId: "V-2", fromNodeId: "N-V2-R1", toNodeId: "N-V2-EXIT", edgeType: "CORRIDOR", costMeters: 10 },
  ];

  for (const e of edges) {
    await prisma.graphEdge.upsert({ where: { id: e.id }, update: e, create: e });
  }

  const policies = [
    {
      id: "POL-V1-FIRE",
      venueId: "V-1",
      category: "FIRE",
      dispatchThreshold: 4,
      responderTypes: ["fire"],
      responderContacts: { fire: "+919000000001", medical: "+919000000002", security: "+919000000003" },
      channels: ["SMS"],
    },
    {
      id: "POL-V1-MEDICAL",
      venueId: "V-1",
      category: "MEDICAL",
      dispatchThreshold: 3,
      responderTypes: ["medical"],
      responderContacts: { medical: "+919000000002" },
      channels: ["SMS"],
    },
    {
      id: "POL-V2-FIRE",
      venueId: "V-2",
      category: "FIRE",
      dispatchThreshold: 4,
      responderTypes: ["fire"],
      responderContacts: { fire: "+919000000099" },
      channels: ["SMS"],
    },
  ];

  for (const p of policies) {
    await prisma.venuePolicy.upsert({ where: { id: p.id }, update: p, create: p });
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
