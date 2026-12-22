import { ScopeViolationError } from "@/domain/errors";
import type { Actor, Guest, HazardTargetType, Proposal } from "@/domain/types";
import { enforceScope } from "@/guards";
import type { Repositories } from "@/ports/repositories";
import type { ProposalService } from "@/services/proposal-service";

export const ALLOWED_AGENT_TOOLS = new Set([
  "read_roster",
  "propose_hazard",
  "propose_dispatch",
]);

/**
 * FR-09 / ADR-005 / RR-119:
 * Agent tools are strictly read-only or propose-only.
 * Zero direct repository writes, zero Twilio calls, zero guest status mutations.
 */
export class AgentToolkit {
  constructor(
    private readonly repos: Repositories,
    private readonly proposalService: ProposalService,
  ) {}

  async callTool(
    toolName: string,
    actor: Actor,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    if (!ALLOWED_AGENT_TOOLS.has(toolName)) {
      throw new ScopeViolationError(`Agent tool '${toolName}' is not allowlisted`);
    }

    if (toolName === "read_roster") {
      return this.readRoster(actor, String(args.venueId ?? ""));
    }
    if (toolName === "propose_hazard") {
      return this.proposeHazard(actor, {
        venueId: String(args.venueId ?? ""),
        incidentId: String(args.incidentId ?? ""),
        agentRunId: String(args.agentRunId ?? ""),
        targetType: String(args.targetType ?? "NODE").toUpperCase() as HazardTargetType,
        targetId: String(args.targetId ?? ""),
        hazardType: String(args.hazardType ?? "FIRE"),
        description: typeof args.description === "string" ? args.description : undefined,
      });
    }
    return this.proposeDispatch(actor, {
      venueId: String(args.venueId ?? ""),
      incidentId: String(args.incidentId ?? ""),
      agentRunId: String(args.agentRunId ?? ""),
      responderTypes: Array.isArray(args.responderTypes)
        ? args.responderTypes.map((r) => String(r))
        : [],
    });
  }

  async readRoster(actor: Actor, venueId: string): Promise<Guest[]> {
    await enforceScope({
      actor,
      allowedRoles: ["AGENT", "STAFF", "SYSTEM"],
      venueId,
      repos: this.repos,
    });
    return this.repos.guests.listByVenue(venueId);
  }

  async proposeHazard(
    actor: Actor,
    params: {
      venueId: string;
      incidentId: string;
      agentRunId: string;
      targetType: HazardTargetType;
      targetId: string;
      hazardType: string;
      description?: string;
    },
  ): Promise<Proposal> {
    return this.proposalService.createProposal({
      actor,
      venueId: params.venueId,
      incidentId: params.incidentId,
      agentRunId: params.agentRunId,
      proposalType: "HAZARD",
      payloadJson: {
        targetType: params.targetType,
        targetId: params.targetId,
        hazardType: params.hazardType,
        description: params.description ?? null,
      },
    });
  }

  async proposeDispatch(
    actor: Actor,
    params: {
      venueId: string;
      incidentId: string;
      agentRunId: string;
      responderTypes: string[];
    },
  ): Promise<Proposal> {
    return this.proposalService.createProposal({
      actor,
      venueId: params.venueId,
      incidentId: params.incidentId,
      agentRunId: params.agentRunId,
      proposalType: "DISPATCH",
      payloadJson: {
        responderTypes: params.responderTypes,
      },
    });
  }
}
