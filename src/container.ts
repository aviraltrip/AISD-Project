import { AssemblyAITranscriptionAdapter } from "@/adapters/assemblyaiTranscription";
import { OpenRouterTriageAdapter } from "@/adapters/openrouterTriage";
import { OverpassHelplineAdapter } from "@/adapters/overpassHelpline";
import { TwilioNotificationAdapter } from "@/adapters/twilioNotification";
import { ResQRouteAgents } from "@/agents/graphs";
import { PrismaCheckpointSaver } from "@/agents/postgresCheckpointer";
import { AgentToolkit } from "@/agents/tools";
import { Repositories } from "@/ports/repositories";
import {
  createMemoryRepositories,
  createMemoryStore,
  MemoryStore,
} from "@/repositories/memory/memoryRepositories";
import { prisma } from "@/repositories/prisma/client";
import { createPrismaRepositories } from "@/repositories/prisma/prismaRepositories";
import { DispatchService } from "@/services/dispatchService";
import { GuestService } from "@/services/guestService";
import { IncidentService } from "@/services/incidentService";
import { ProposalService } from "@/services/proposalService";
import { RoutingService } from "@/services/routingService";
import { TriageService } from "@/services/triageService";

export interface AppContainer {
  repos: Repositories;
  guestService: GuestService;
  incidentService: IncidentService;
  triageService: TriageService;
  dispatchService: DispatchService;
  routingService: RoutingService;
  proposalService: ProposalService;
  agents: ResQRouteAgents;
  helplineLocator: OverpassHelplineAdapter;
}

function seedDemoStore(store: MemoryStore): void {
  store.venues.set("V-1", {
    id: "V-1",
    name: "Grand Horizon Hotel",
    venueType: "HOTEL",
    autoApproveProposals: false,
    latitude: 12.9716,
    longitude: 77.5946,
  });
  store.venues.set("V-2", {
    id: "V-2",
    name: "Metro Convention Center",
    venueType: "STADIUM",
    autoApproveProposals: false,
    latitude: 12.9352,
    longitude: 77.6245,
  });

  const v1Nodes = [
    { id: "N-R305", venueId: "V-1", code: "R305", name: "Room 305", floor: 3, nodeType: "ROOM" as const, isExit: false, blocked: false, x: 10, y: 20 },
    { id: "N-C3", venueId: "V-1", code: "C3", name: "Floor 3 Corridor", floor: 3, nodeType: "CORRIDOR" as const, isExit: false, blocked: false, x: 35, y: 20 },
    { id: "N-STAIR-A", venueId: "V-1", code: "STAIR-A", name: "Stairwell A", floor: 2, nodeType: "STAIRS" as const, isExit: false, blocked: false, x: 55, y: 15 },
    { id: "N-STAIR-B", venueId: "V-1", code: "STAIR-B", name: "Stairwell B", floor: 2, nodeType: "STAIRS" as const, isExit: false, blocked: false, x: 55, y: 35 },
    { id: "N-ELEV-1", venueId: "V-1", code: "ELEV-1", name: "Main Elevator", floor: 2, nodeType: "ELEVATOR" as const, isExit: false, blocked: false, x: 45, y: 45 },
    { id: "N-LOBBY", venueId: "V-1", code: "LOBBY", name: "Ground Lobby", floor: 1, nodeType: "CORRIDOR" as const, isExit: false, blocked: false, x: 75, y: 25 },
    { id: "N-EXIT-N", venueId: "V-1", code: "EXIT-N", name: "North Exit", floor: 1, nodeType: "EXIT" as const, isExit: true, blocked: false, x: 95, y: 15 },
    { id: "N-EXIT-S", venueId: "V-1", code: "EXIT-S", name: "South Exit", floor: 1, nodeType: "EXIT" as const, isExit: true, blocked: false, x: 95, y: 40 },
    { id: "N-R105", venueId: "V-1", code: "R105", name: "Room 105 (Accessible)", floor: 1, nodeType: "ROOM" as const, isExit: false, blocked: false, x: 65, y: 45 },
  ];
  for (const n of v1Nodes) {
    store.nodes.set(n.id, n);
  }

  const v1Edges = [
    { id: "E1", venueId: "V-1", fromNodeId: "N-R305", toNodeId: "N-C3", edgeType: "DOOR" as const, costMeters: 5, bidirectional: true, blocked: false },
    { id: "E2-A", venueId: "V-1", fromNodeId: "N-C3", toNodeId: "N-STAIR-A", edgeType: "STAIRS" as const, costMeters: 12.5, bidirectional: true, blocked: false },
    { id: "E2-B", venueId: "V-1", fromNodeId: "N-STAIR-A", toNodeId: "N-LOBBY", edgeType: "STAIRS" as const, costMeters: 12.5, bidirectional: true, blocked: false },
    { id: "E3-A", venueId: "V-1", fromNodeId: "N-C3", toNodeId: "N-STAIR-B", edgeType: "STAIRS" as const, costMeters: 20, bidirectional: true, blocked: false },
    { id: "E3-B", venueId: "V-1", fromNodeId: "N-STAIR-B", toNodeId: "N-LOBBY", edgeType: "STAIRS" as const, costMeters: 20, bidirectional: true, blocked: false },
    { id: "E4-A", venueId: "V-1", fromNodeId: "N-C3", toNodeId: "N-ELEV-1", edgeType: "ELEVATOR" as const, costMeters: 7.5, bidirectional: true, blocked: false },
    { id: "E4-B", venueId: "V-1", fromNodeId: "N-ELEV-1", toNodeId: "N-LOBBY", edgeType: "ELEVATOR" as const, costMeters: 7.5, bidirectional: true, blocked: false },
    { id: "E5", venueId: "V-1", fromNodeId: "N-LOBBY", toNodeId: "N-EXIT-N", edgeType: "CORRIDOR" as const, costMeters: 5, bidirectional: true, blocked: false },
    { id: "E6", venueId: "V-1", fromNodeId: "N-LOBBY", toNodeId: "N-EXIT-S", edgeType: "CORRIDOR" as const, costMeters: 20, bidirectional: true, blocked: false },
    { id: "E7", venueId: "V-1", fromNodeId: "N-R105", toNodeId: "N-LOBBY", edgeType: "CORRIDOR" as const, costMeters: 10, bidirectional: true, blocked: false },
  ];
  for (const e of v1Edges) {
    store.edges.set(e.id, e);
  }

  store.nodes.set("N-V2-R1", {
    id: "N-V2-R1",
    venueId: "V-2",
    code: "R-V2-1",
    name: "Hall A",
    floor: 1,
    nodeType: "ROOM",
    isExit: false,
    blocked: false,
  });
  store.nodes.set("N-V2-EXIT", {
    id: "N-V2-EXIT",
    venueId: "V-2",
    code: "V2-EXIT",
    name: "Main Gate",
    floor: 1,
    nodeType: "EXIT",
    isExit: true,
    blocked: false,
  });
  store.edges.set("E-V2-1", {
    id: "E-V2-1",
    venueId: "V-2",
    fromNodeId: "N-V2-R1",
    toNodeId: "N-V2-EXIT",
    edgeType: "CORRIDOR",
    costMeters: 15,
    bidirectional: true,
    blocked: false,
  });

  store.policies.set("V-1:FIRE", {
    id: "POL-V1-FIRE",
    venueId: "V-1",
    category: "FIRE",
    dispatchThreshold: 4,
    responderTypes: ["fire"],
    responderContacts: {
      fire: process.env.V1_FIRE_CONTACT ?? "+919000000001",
      medical: process.env.V1_MEDICAL_CONTACT ?? "+919000000002",
      police: process.env.V1_POLICE_CONTACT ?? "+919000000003",
    },
    channels: ["SMS"],
  });
  store.policies.set("V-1:MEDICAL", {
    id: "POL-V1-MED",
    venueId: "V-1",
    category: "MEDICAL",
    dispatchThreshold: 4,
    responderTypes: ["medical"],
    responderContacts: {
      medical: process.env.V1_MEDICAL_CONTACT ?? "+919000000002",
    },
    channels: ["SMS"],
  });
  store.policies.set("V-1:SECURITY", {
    id: "POL-V1-SEC",
    venueId: "V-1",
    category: "SECURITY",
    dispatchThreshold: 4,
    responderTypes: ["police"],
    responderContacts: {
      police: process.env.V1_POLICE_CONTACT ?? "+919000000003",
    },
    channels: ["SMS"],
  });
}

const globalForContainer = globalThis as unknown as {
  resqrouteContainer?: AppContainer;
};

export function getContainer(): AppContainer {
  if (globalForContainer.resqrouteContainer) {
    return globalForContainer.resqrouteContainer;
  }

  const usePrisma = Boolean(process.env.DATABASE_URL);
  let repos: Repositories;
  if (usePrisma) {
    repos = createPrismaRepositories(prisma);
  } else {
    const store = createMemoryStore();
    seedDemoStore(store);
    repos = createMemoryRepositories(store);
  }

  const triageProvider = process.env.OPENROUTER_API_KEY
    ? new OpenRouterTriageAdapter()
    : null;
  const transcriptionProvider = process.env.ASSEMBLYAI_API_KEY
    ? new AssemblyAITranscriptionAdapter()
    : null;
  const notificationProvider =
    process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN
      ? new TwilioNotificationAdapter()
      : null;
  const helplineLocator = new OverpassHelplineAdapter();

  const guestService = new GuestService(repos);
  const incidentService = new IncidentService(repos);
  const triageService = new TriageService(
    repos,
    triageProvider,
    transcriptionProvider
  );
  const dispatchService = new DispatchService(repos, notificationProvider);
  const routingService = new RoutingService(repos);
  const proposalService = new ProposalService(
    repos,
    routingService,
    dispatchService
  );
  const toolkit = new AgentToolkit(guestService, proposalService);
  const checkpointer = usePrisma
    ? new PrismaCheckpointSaver(prisma)
    : undefined;
  const agents = new ResQRouteAgents(
    repos,
    toolkit,
    triageProvider,
    checkpointer
  );

  const container: AppContainer = {
    repos,
    guestService,
    incidentService,
    triageService,
    dispatchService,
    routingService,
    proposalService,
    agents,
    helplineLocator,
  };

  globalForContainer.resqrouteContainer = container;
  return container;
}
