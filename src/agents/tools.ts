import { ScopeViolationError, ValidationError } from "@/domain/errors";
import { Actor, Guest, HazardTargetType, IncidentType, Proposal } from "@/domain/types";
import { GuestService } from "@/services/guestService";
import { ProposalService } from "@/services/proposalService";

export const ALLOWED_AGENT_TOOLS = [
  "read_roster",
  "propose_hazard",
  "propose_dispatch",
] as const;

export type AllowedAgentToolName = (typeof ALLOWED_AGENT_TOOLS)[number];

export interface AgentToolContext {
  actor: Actor;
  venueId: string;
  incidentId: string;
  agentRunId: string;
}

export class AgentToolkit {
  constructor(
    private readonly guestService: GuestService,
    private readonly proposalService: ProposalService
  ) {}

  async invokeTool(
    toolName: string,
    ctx: AgentToolContext,
    args: Record<string, unknown>
  ): Promise<unknown> {
    if (!ALLOWED_AGENT_TOOLS.includes(toolName as AllowedAgentToolName)) {
      throw new ScopeViolationError(
        `Agent tool '${toolName}' is not permitted; allowed tools: ${ALLOWED_AGENT_TOOLS.join(", ")}`
      );
    }

    if (toolName === "read_roster") {
      const targetVenueId =
        typeof args.venueId === "string" ? args.venueId : ctx.venueId;
      if (targetVenueId !== ctx.venueId || ctx.actor.venueId !== targetVenueId) {
        throw new ScopeViolationError(
          `Agent cannot read roster for venue '${targetVenueId}'`
        );
      }
      return this.readRoster(ctx.actor, targetVenueId);
    }

    if (toolName === "propose_hazard") {
      return this.proposeHazard(ctx, {
        targetType: args.targetType as HazardTargetType,
        targetId: String(args.targetId ?? ""),
        hazardType: (args.hazardType as IncidentType) ?? "FIRE",
        description:
          typeof args.description === "string" ? args.description : null,
        startsAt: args.startsAt ? String(args.startsAt) : undefined,
        endsAt: args.endsAt ? String(args.endsAt) : null,
      });
    }

    return this.proposeDispatch(ctx, {
      responderTypes: Array.isArray(args.responderTypes)
        ? args.responderTypes.map(String)
        : [],
      rationale: typeof args.rationale === "string" ? args.rationale : undefined,
    });
  }

  async readRoster(actor: Actor, venueId: string): Promise<Guest[]> {
    if (actor.venueId !== venueId) {
      throw new ScopeViolationError("Cross-venue roster access denied");
    }
    return this.guestService.listRoster(actor, venueId);
  }

  async proposeHazard(
    ctx: AgentToolContext,
    input: {
      targetType: HazardTargetType;
      targetId: string;
      hazardType: IncidentType;
      description?: string | null;
      startsAt?: string;
      endsAt?: string | null;
    }
  ): Promise<Proposal> {
    if (ctx.actor.venueId !== ctx.venueId) {
      throw new ScopeViolationError("Cross-venue hazard proposal denied");
    }
    if (!input.targetId) {
      throw new ValidationError("Hazard proposal requires targetId");
    }
    return this.proposalService.createProposal({
      venueId: ctx.venueId,
      incidentId: ctx.incidentId,
      agentRunId: ctx.agentRunId,
      proposalType: "HAZARD",
      payload: {
        targetType: input.targetType,
        targetId: input.targetId,
        hazardType: input.hazardType,
        description: input.description ?? null,
        startsAt: input.startsAt ?? new Date().toISOString(),
        endsAt: input.endsAt ?? null,
      },
    });
  }

  async proposeDispatch(
    ctx: AgentToolContext,
    input: { responderTypes: string[]; rationale?: string }
  ): Promise<Proposal> {
    if (ctx.actor.venueId !== ctx.venueId) {
      throw new ScopeViolationError("Cross-venue dispatch proposal denied");
    }
    return this.proposalService.createProposal({
      venueId: ctx.venueId,
      incidentId: ctx.incidentId,
      agentRunId: ctx.agentRunId,
      proposalType: "DISPATCH",
      payload: {
        responderTypes: input.responderTypes,
        rationale: input.rationale ?? null,
      },
    });
  }
}
