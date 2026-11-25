import { ResQRouteAgents } from "@/agents/graphs";
import { AgentToolkit } from "@/agents/tools";
import { Actor, IncidentType } from "@/domain/types";
import { issueActorToken } from "@/guards/tokenAuth";
import {
  HelplineLocator,
  NotificationProvider,
  TranscriptionProvider,
  TriageProvider,
} from "@/ports/providers";
import {
  createMemoryRepositories,
  createMemoryStore,
  MemoryStore,
} from "@/repositories/memory/memoryRepositories";
import { DispatchService } from "@/services/dispatchService";
import { GuestService } from "@/services/guestService";
import { IncidentService } from "@/services/incidentService";
import { ProposalService } from "@/services/proposalService";
import { RoutingService } from "@/services/routingService";
import { TriageService } from "@/services/triageService";

export interface TestHarness {
  store: MemoryStore;
  repos: ReturnType<typeof createMemoryRepositories>;
  guestService: GuestService;
  incidentService: IncidentService;
  triageService: TriageService;
  dispatchService: DispatchService;
  routingService: RoutingService;
  proposalService: ProposalService;
  toolkit: AgentToolkit;
  agents: ResQRouteAgents;
  staffV1: Actor;
  staffV2: Actor;
  callOrder: string[];
  setTriageMock: (mock: TriageProvider | null) => void;
  setSttMock: (mock: TranscriptionProvider | null) => void;
  setNotifyMock: (mock: NotificationProvider | null) => void;
}

export function createTestHarness(options?: {
  autoApproveV1?: boolean;
  seedActiveIncident?: boolean;
}): TestHarness {
  const store = createMemoryStore();
  const callOrder: string[] = [];

  store.venues.set("V-1", {
    id: "V-1",
    name: "Grand Horizon Hotel",
    venueType: "HOTEL",
    autoApproveProposals: options?.autoApproveV1 ?? false,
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
    { id: "N-R305", venueId: "V-1", code: "R305", name: "Room 305", floor: 3, nodeType: "ROOM" as const, isExit: false, blocked: false },
    { id: "N-C3", venueId: "V-1", code: "C3", name: "Floor 3 Corridor", floor: 3, nodeType: "CORRIDOR" as const, isExit: false, blocked: false },
    { id: "N-STAIR-A", venueId: "V-1", code: "STAIR-A", name: "Stairwell A", floor: 2, nodeType: "STAIRS" as const, isExit: false, blocked: false },
    { id: "N-STAIR-B", venueId: "V-1", code: "STAIR-B", name: "Stairwell B", floor: 2, nodeType: "STAIRS" as const, isExit: false, blocked: false },
    { id: "N-ELEV-1", venueId: "V-1", code: "ELEV-1", name: "Main Elevator", floor: 2, nodeType: "ELEVATOR" as const, isExit: false, blocked: false },
    { id: "N-LOBBY", venueId: "V-1", code: "LOBBY", name: "Ground Lobby", floor: 1, nodeType: "CORRIDOR" as const, isExit: false, blocked: false },
    { id: "N-EXIT-N", venueId: "V-1", code: "EXIT-N", name: "North Exit", floor: 1, nodeType: "EXIT" as const, isExit: true, blocked: false },
    { id: "N-EXIT-S", venueId: "V-1", code: "EXIT-S", name: "South Exit", floor: 1, nodeType: "EXIT" as const, isExit: true, blocked: false },
    { id: "N-R105", venueId: "V-1", code: "R105", name: "Room 105", floor: 1, nodeType: "ROOM" as const, isExit: false, blocked: false },
  ];
  for (const n of v1Nodes) store.nodes.set(n.id, n);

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
  for (const e of v1Edges) store.edges.set(e.id, e);

  store.nodes.set("N-V2-R1", {
    id: "N-V2-R1",
    venueId: "V-2",
    code: "R-V2-1",
    name: "V2 Room 1",
    floor: 1,
    nodeType: "ROOM",
    isExit: false,
    blocked: false,
  });
  store.nodes.set("N-V2-EXIT", {
    id: "N-V2-EXIT",
    venueId: "V-2",
    code: "V2-EXIT",
    name: "V2 Exit",
    floor: 1,
    nodeType: "EXIT",
    isExit: true,
    blocked: false,
  });

  store.policies.set("V-1:FIRE", {
    id: "POL-V1-FIRE",
    venueId: "V-1",
    category: "FIRE",
    dispatchThreshold: 4,
    responderTypes: ["fire"],
    responderContacts: {
      fire: "+919000000001",
      medical: "+919000000002",
      police: "+919000000003",
    },
    channels: ["SMS"],
  });
  store.policies.set("V-2:FIRE", {
    id: "POL-V2-FIRE",
    venueId: "V-2",
    category: "FIRE",
    dispatchThreshold: 4,
    responderTypes: ["fire"],
    responderContacts: {
      fire: "+919111111111",
    },
    channels: ["SMS"],
  });

  const now = new Date();
  store.guests.set("G-101", {
    id: "G-101",
    venueId: "V-1",
    qrCode: "QR-101",
    name: "Guest 101",
    roomCode: "R305",
    floor: 3,
    mobilityFlag: false,
    status: "CHECKED_IN",
    checkedInAt: now,
    updatedAt: now,
  });
  store.guests.set("G-102", {
    id: "G-102",
    venueId: "V-1",
    qrCode: "QR-102",
    name: "Guest 102",
    roomCode: "R105",
    floor: 1,
    mobilityFlag: true,
    status: "CHECKED_IN",
    checkedInAt: now,
    updatedAt: now,
  });
  store.guests.set("G-103", {
    id: "G-103",
    venueId: "V-1",
    qrCode: "QR-103",
    name: "Guest 103",
    roomCode: "R305",
    floor: 3,
    mobilityFlag: true,
    status: "CHECKED_IN",
    checkedInAt: now,
    updatedAt: now,
  });

  if (options?.seedActiveIncident !== false) {
    store.incidents.set("INC-1", {
      id: "INC-1",
      venueId: "V-1",
      type: "FIRE",
      status: "ACTIVE",
      severity: 4,
      raisedBy: "S-1",
      routeVersion: 1,
      createdAt: now,
      closedAt: null,
    });
  }

  const repos = createMemoryRepositories(store);
  const origSignalCreate = repos.signals.create.bind(repos.signals);
  repos.signals.create = async (signal, ctx) => {
    callOrder.push("DB_INSERT_SIGNAL");
    return origSignalCreate(signal, ctx);
  };

  let triageMock: TriageProvider | null = {
    name: "mock-openrouter",
    async triage() {
      callOrder.push("TRIAGE_PROVIDER");
      return { severity: 4, category: "FIRE" as IncidentType, language: "EN" };
    },
  };

  let sttMock: TranscriptionProvider | null = {
    name: "mock-assemblyai",
    async transcribe() {
      callOrder.push("STT_PROVIDER");
      return { transcript: "Smoke in my room", language: "EN" };
    },
  };

  let notifyMock: NotificationProvider | null = {
    name: "mock-twilio",
    async send({ dispatchKey }) {
      callOrder.push("NOTIFY_PROVIDER");
      return { externalId: `ext-${dispatchKey}` };
    },
  };

  const triageProxy: TriageProvider = {
    name: "proxy-triage",
    triage: (input) => {
      if (!triageMock) throw new Error("Triage provider down");
      return triageMock.triage(input);
    },
  };
  const sttProxy: TranscriptionProvider = {
    name: "proxy-stt",
    transcribe: (input) => {
      if (!sttMock) throw new Error("STT provider down");
      return sttMock.transcribe(input);
    },
  };
  const notifyProxy: NotificationProvider = {
    name: "proxy-notify",
    send: (input) => {
      if (!notifyMock) throw new Error("Notify provider down");
      return notifyMock.send(input);
    },
  };

  const guestService = new GuestService(repos);
  const incidentService = new IncidentService(repos);
  const triageService = new TriageService(repos, triageProxy, sttProxy);
  const dispatchService = new DispatchService(repos, notifyProxy);
  const routingService = new RoutingService(repos);
  const proposalService = new ProposalService(
    repos,
    routingService,
    dispatchService
  );
  const toolkit = new AgentToolkit(guestService, proposalService);
  const agents = new ResQRouteAgents(repos, toolkit, triageProxy);

  return {
    store,
    repos,
    guestService,
    incidentService,
    triageService,
    dispatchService,
    routingService,
    proposalService,
    toolkit,
    agents,
    staffV1: { role: "STAFF", id: "S-1", venueId: "V-1" },
    staffV2: { role: "STAFF", id: "S-2", venueId: "V-2" },
    callOrder,
    setTriageMock: (m) => {
      triageMock = m;
    },
    setSttMock: (m) => {
      sttMock = m;
    },
    setNotifyMock: (m) => {
      notifyMock = m;
    },
  };
}

export function createGuestToken(guestId: string, venueId = "V-1", ttlMs = 60_000) {
  return issueActorToken(
    { role: "GUEST", id: guestId, venueId, guestId },
    ttlMs
  );
}

export function createResponderToken(
  responderId: string,
  venueId: string,
  incidentId: string,
  ttlMs = 60_000
) {
  return issueActorToken(
    { role: "RESPONDER", id: responderId, venueId, incidentId },
    ttlMs
  );
}

export const unusedHelplineType: HelplineLocator | null = null;
