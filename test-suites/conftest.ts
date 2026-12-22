import { buildContainer, type AppContainer } from "@/container";
import type { Actor, GraphEdge, GraphNode, IncidentType, Venue, VenuePolicy } from "@/domain/types";
import { issueActorToken } from "@/guards";
import type { NotificationProvider, TranscriptionProvider, TriageOutput, TriageProvider } from "@/ports/providers";
import { InMemoryRepositories } from "@/repositories/memory";

export class MockTriageProvider implements TriageProvider {
  public calls = 0;
  public mode: "ok" | "timeout" | "http500" | "malformed" = "ok";
  public fixedOutput: TriageOutput = { severity: 4, category: "FIRE", language: "EN" };

  async triage(): Promise<TriageOutput> {
    this.calls += 1;
    if (this.mode === "timeout") throw new Error("Provider timeout (20s)");
    if (this.mode === "http500") throw new Error("OpenRouter HTTP 500");
    if (this.mode === "malformed") return { severity: 99 as number, category: "UNKNOWN" as IncidentType, language: "EN" };
    return this.fixedOutput;
  }
}

export class MockTranscriptionProvider implements TranscriptionProvider {
  public calls = 0;
  public shouldFail = false;
  public transcript = "Smoke in my room";
  public language = "EN";

  async transcribe(): Promise<{ transcript: string; language: string }> {
    this.calls += 1;
    if (this.shouldFail) throw new Error("AssemblyAI unavailable");
    return { transcript: this.transcript, language: this.language };
  }
}

export class MockNotificationProvider implements NotificationProvider {
  public sentMessages: Array<{ channel: string; contact: string; dispatchKey: string }> = [];
  public failUntilAttempt = 0;
  private attemptCount = 0;

  async send(input: { channel: string; contact: string; message: string; dispatchKey: string }): Promise<void> {
    this.attemptCount += 1;
    if (this.attemptCount <= this.failUntilAttempt) {
      throw new Error("Twilio transient error");
    }
    this.sentMessages.push({
      channel: input.channel,
      contact: input.contact,
      dispatchKey: input.dispatchKey,
    });
  }
}

export interface BaseFixture {
  repos: InMemoryRepositories;
  container: AppContainer;
  triageProvider: MockTriageProvider;
  transcriptionProvider: MockTranscriptionProvider;
  notificationProvider: MockNotificationProvider;
  staffV1: Actor;
  staffV2: Actor;
  guestG101Token: string;
  responderR1: Actor;
}

/**
 * TDR Section 4: Base scenario fixture (V-1, V-2, G-101..G-103, E1..E7, INC-1).
 */
export function createBaseFixture(options?: { withActiveIncident?: boolean; autoApprove?: boolean }): BaseFixture {
  const repos = new InMemoryRepositories();
  const now = new Date();

  const v1: Venue = {
    id: "V-1",
    name: "Grand Horizon Hotel",
    venueType: "HOTEL",
    autoApproveProposals: options?.autoApprove ?? false,
    latitude: 12.9716,
    longitude: 77.5946,
    createdAt: now,
  };
  const v2: Venue = {
    id: "V-2",
    name: "Metro Convention Center",
    venueType: "CONVENTION",
    autoApproveProposals: false,
    latitude: 12.9352,
    longitude: 77.6245,
    createdAt: now,
  };
  repos.store.venues.set(v1.id, v1);
  repos.store.venues.set(v2.id, v2);

  const nodes: GraphNode[] = [
    { id: "N-R305", venueId: "V-1", code: "R305", name: "Room 305", floor: 3, nodeType: "ROOM", isExit: false, blocked: false, x: 0, y: 0 },
    { id: "N-C3", venueId: "V-1", code: "C3", name: "Corridor 3", floor: 3, nodeType: "CORRIDOR", isExit: false, blocked: false, x: 10, y: 0 },
    { id: "N-STAIR-A", venueId: "V-1", code: "STAIR-A", name: "Stair A", floor: 2, nodeType: "STAIRS", isExit: false, blocked: false, x: 20, y: 0 },
    { id: "N-STAIR-B", venueId: "V-1", code: "STAIR-B", name: "Stair B", floor: 2, nodeType: "STAIRS", isExit: false, blocked: false, x: 20, y: 10 },
    { id: "N-ELEV-1", venueId: "V-1", code: "ELEV-1", name: "Elevator 1", floor: 2, nodeType: "ELEVATOR", isExit: false, blocked: false, x: 10, y: 10 },
    { id: "N-R105", venueId: "V-1", code: "R105", name: "Room 105", floor: 1, nodeType: "ROOM", isExit: false, blocked: false, x: 0, y: 20 },
    { id: "N-LOBBY", venueId: "V-1", code: "LOBBY", name: "Lobby", floor: 1, nodeType: "CORRIDOR", isExit: false, blocked: false, x: 30, y: 10 },
    { id: "N-EXIT-N", venueId: "V-1", code: "EXIT-N", name: "North Exit", floor: 1, nodeType: "EXIT", isExit: true, blocked: false, x: 40, y: 0 },
    { id: "N-EXIT-S", venueId: "V-1", code: "EXIT-S", name: "South Exit", floor: 1, nodeType: "EXIT", isExit: true, blocked: false, x: 40, y: 20 },
    { id: "N-V2-R1", venueId: "V-2", code: "R-V2-1", name: "V2 Room 1", floor: 1, nodeType: "ROOM", isExit: false, blocked: false, x: 0, y: 0 },
    { id: "N-V2-EXIT", venueId: "V-2", code: "V2-EXIT", name: "V2 Exit", floor: 1, nodeType: "EXIT", isExit: true, blocked: false, x: 10, y: 0 },
  ];
  for (const n of nodes) repos.store.nodes.set(n.id, n);

  const edges: GraphEdge[] = [
    { id: "E1", venueId: "V-1", fromNodeId: "N-R305", toNodeId: "N-C3", edgeType: "DOOR", costMeters: 5, bidirectional: true, blocked: false },
    { id: "E2a", venueId: "V-1", fromNodeId: "N-C3", toNodeId: "N-STAIR-A", edgeType: "STAIRS", costMeters: 15, bidirectional: true, blocked: false },
    { id: "E2b", venueId: "V-1", fromNodeId: "N-STAIR-A", toNodeId: "N-LOBBY", edgeType: "STAIRS", costMeters: 10, bidirectional: true, blocked: false },
    { id: "E3a", venueId: "V-1", fromNodeId: "N-C3", toNodeId: "N-STAIR-B", edgeType: "STAIRS", costMeters: 20, bidirectional: true, blocked: false },
    { id: "E3b", venueId: "V-1", fromNodeId: "N-STAIR-B", toNodeId: "N-LOBBY", edgeType: "STAIRS", costMeters: 20, bidirectional: true, blocked: false },
    { id: "E4a", venueId: "V-1", fromNodeId: "N-C3", toNodeId: "N-ELEV-1", edgeType: "ELEVATOR", costMeters: 10, bidirectional: true, blocked: false },
    { id: "E4b", venueId: "V-1", fromNodeId: "N-ELEV-1", toNodeId: "N-LOBBY", edgeType: "ELEVATOR", costMeters: 5, bidirectional: true, blocked: false },
    { id: "E5", venueId: "V-1", fromNodeId: "N-LOBBY", toNodeId: "N-EXIT-N", edgeType: "CORRIDOR", costMeters: 5, bidirectional: true, blocked: false },
    { id: "E6", venueId: "V-1", fromNodeId: "N-LOBBY", toNodeId: "N-EXIT-S", edgeType: "CORRIDOR", costMeters: 20, bidirectional: true, blocked: false },
    { id: "E7", venueId: "V-1", fromNodeId: "N-R105", toNodeId: "N-LOBBY", edgeType: "CORRIDOR", costMeters: 10, bidirectional: true, blocked: false },
    { id: "E-V2", venueId: "V-2", fromNodeId: "N-V2-R1", toNodeId: "N-V2-EXIT", edgeType: "CORRIDOR", costMeters: 10, bidirectional: true, blocked: false },
  ];
  for (const e of edges) repos.store.edges.set(e.id, e);

  const policies: VenuePolicy[] = [
    {
      id: "POL-V1-FIRE",
      venueId: "V-1",
      category: "FIRE",
      dispatchThreshold: 4,
      responderTypes: ["fire"],
      responderContacts: { fire: "+919000000000", medical: "+919000000002", security: "+919000000003" },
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
  for (const p of policies) repos.store.policies.set(`${p.venueId}:${p.category}`, p);

  repos.store.guests.set("G-101", {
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
  repos.store.guests.set("G-102", {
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
  repos.store.guests.set("G-103", {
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

  if (options?.withActiveIncident !== false) {
    repos.store.incidents.set("INC-1", {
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

  const triageProvider = new MockTriageProvider();
  const transcriptionProvider = new MockTranscriptionProvider();
  const notificationProvider = new MockNotificationProvider();

  const container = buildContainer({
    repos,
    triageProvider,
    transcriptionProvider,
    notificationProvider,
  });

  const staffV1: Actor = { role: "STAFF", id: "S-1", venueId: "V-1" };
  const staffV2: Actor = { role: "STAFF", id: "S-2", venueId: "V-2" };
  const guestG101Token = issueActorToken({
    role: "GUEST",
    actorId: "G-101",
    venueId: "V-1",
    guestId: "G-101",
  });
  const responderR1: Actor = { role: "RESPONDER", id: "R-1", venueId: "V-1", incidentId: "INC-1" };

  return {
    repos,
    container,
    triageProvider,
    transcriptionProvider,
    notificationProvider,
    staffV1,
    staffV2,
    guestG101Token,
    responderR1,
  };
}
