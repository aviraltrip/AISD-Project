import { PrismaClient } from "@prisma/client";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import {
  AssemblyAITranscriptionProvider,
  DeterministicNotificationProvider,
  DeterministicTranscriptionProvider,
  DeterministicTriageProvider,
  OpenRouterTriageProvider,
  OverpassHelplineLocator,
  TwilioNotificationProvider,
} from "@/adapters/providers";
import { ResQRouteAgents } from "@/agents/graphs";
import { AgentToolkit } from "@/agents/tools";
import type {
  HelplineLocator,
  NotificationProvider,
  TranscriptionProvider,
  TriageProvider,
} from "@/ports/providers";
import type { Repositories } from "@/ports/repositories";
import { PrismaRepositories } from "@/repositories/prisma";
import { DispatchService } from "@/services/dispatch-service";
import { GuestService } from "@/services/guest-service";
import { IncidentService } from "@/services/incident-service";
import { ProposalService } from "@/services/proposal-service";
import { RoutingService } from "@/services/routing-service";
import { TriageService } from "@/services/triage-service";

export interface AppContainer {
  repos: Repositories;
  guestService: GuestService;
  triageService: TriageService;
  incidentService: IncidentService;
  dispatchService: DispatchService;
  routingService: RoutingService;
  proposalService: ProposalService;
  toolkit: AgentToolkit;
  agents: ResQRouteAgents;
  helplineLocator: HelplineLocator;
}

export function buildContainer(options: {
  repos: Repositories;
  triageProvider?: TriageProvider | null;
  transcriptionProvider?: TranscriptionProvider | null;
  notificationProvider?: NotificationProvider | null;
  helplineLocator?: HelplineLocator;
  checkpointer?: PostgresSaver;
}): AppContainer {
  const { repos } = options;
  const guestService = new GuestService(repos);
  const triageService = new TriageService(
    repos,
    options.triageProvider,
    options.transcriptionProvider,
  );
  const incidentService = new IncidentService(repos);
  const dispatchService = new DispatchService(repos, options.notificationProvider);
  const routingService = new RoutingService(repos);
  const proposalService = new ProposalService(repos, routingService, dispatchService);
  const toolkit = new AgentToolkit(repos, proposalService);
  const agents = new ResQRouteAgents(
    repos,
    toolkit,
    options.triageProvider,
    options.checkpointer,
  );
  const helplineLocator = options.helplineLocator ?? new OverpassHelplineLocator();

  return {
    repos,
    guestService,
    triageService,
    incidentService,
    dispatchService,
    routingService,
    proposalService,
    toolkit,
    agents,
    helplineLocator,
  };
}

const globalForResQ = globalThis as unknown as {
  prisma?: PrismaClient;
  container?: AppContainer;
};

export function getPrismaClient(): PrismaClient {
  if (!globalForResQ.prisma) {
    globalForResQ.prisma = new PrismaClient();
  }
  return globalForResQ.prisma;
}

export function getContainer(): AppContainer {
  if (!globalForResQ.container) {
    const prisma = getPrismaClient();
    const repos = new PrismaRepositories(prisma);

    const triageProvider = process.env.OPENROUTER_API_KEY
      ? new OpenRouterTriageProvider()
      : new DeterministicTriageProvider();
    const transcriptionProvider = process.env.ASSEMBLYAI_API_KEY
      ? new AssemblyAITranscriptionProvider()
      : new DeterministicTranscriptionProvider();
    const notificationProvider =
      process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN
        ? new TwilioNotificationProvider()
        : new DeterministicNotificationProvider();

    globalForResQ.container = buildContainer({
      repos,
      triageProvider,
      transcriptionProvider,
      notificationProvider,
    });
  }
  return globalForResQ.container;
}
