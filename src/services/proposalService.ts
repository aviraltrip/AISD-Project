import crypto from "crypto";
import {
  ApprovalTimeoutError,
  IncidentNotActiveError,
  IncidentNotFoundError,
  ProposalRejectedError,
  ValidationError,
} from "@/domain/errors";
import { validateHazardPeriod } from "@/domain/hazardRules";
import {
  Actor,
  HazardTargetType,
  IncidentType,
  LIMITS,
  Proposal,
  ProposalType,
} from "@/domain/types";
import { enforceScope } from "@/guards/scopeGuard";
import { Repositories } from "@/ports/repositories";
import { DispatchService } from "./dispatchService";
import { RoutingService } from "./routingService";

export class ProposalService {
  constructor(
    private readonly repos: Repositories,
    private readonly routingService: RoutingService,
    private readonly dispatchService: DispatchService
  ) {}

  async createProposal(input: {
    venueId: string;
    incidentId: string;
    agentRunId: string;
    proposalType: ProposalType;
    payload: Record<string, unknown>;
    timeoutMs?: number;
  }): Promise<Proposal> {
    const incident = await this.repos.incidents.findById(
      input.venueId,
      input.incidentId
    );
    if (!incident) {
      throw new IncidentNotFoundError(`Incident '${input.incidentId}' not found`);
    }
    if (incident.status !== "ACTIVE") {
      throw new IncidentNotActiveError("Cannot propose for a closed incident");
    }

    const expiresAt = new Date(
      Date.now() + (input.timeoutMs ?? LIMITS.APPROVAL_TIMEOUT_MS)
    );

    const proposal = await this.repos.uow.runInTransaction(async (ctx) => {
      const created = await this.repos.proposals.create(
        {
          id: `prop-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: input.incidentId,
          agentRunId: input.agentRunId,
          proposalType: input.proposalType,
          payload: input.payload,
          expiresAt,
        },
        ctx
      );

      await this.repos.audit.appendEvent(
        {
          id: `evt-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: input.incidentId,
          eventType: "PROPOSAL_CREATED",
          actorType: "SYSTEM",
          actorId: input.agentRunId,
          payload: {
            proposalId: created.id,
            proposalType: created.proposalType,
          },
        },
        ctx
      );

      return created;
    });

    const venue = await this.repos.venues.findById(input.venueId);
    if (venue?.autoApproveProposals) {
      return this.approveProposal(
        {
          role: "POLICY",
          id: "venue-auto-approve-policy",
          venueId: input.venueId,
        },
        {
          venueId: input.venueId,
          proposalId: proposal.id,
        }
      );
    }

    return proposal;
  }

  async approveProposal(
    actor: Actor,
    input: {
      venueId: string;
      proposalId: string;
      now?: Date;
    }
  ): Promise<Proposal> {
    await enforceScope(
      actor,
      { allowedRoles: ["STAFF", "POLICY"], venueId: input.venueId },
      this.repos
    );

    const now = input.now ?? new Date();
    const proposal = await this.repos.proposals.findById(
      input.venueId,
      input.proposalId
    );
    if (!proposal) {
      throw new ValidationError(`Proposal '${input.proposalId}' not found`);
    }

    const incident = await this.repos.incidents.findById(
      input.venueId,
      proposal.incidentId
    );
    if (!incident || incident.status !== "ACTIVE") {
      throw new IncidentNotActiveError(
        "Cannot approve proposal for a closed incident"
      );
    }

    if (proposal.status === "APPROVED" || proposal.status === "REJECTED") {
      return proposal;
    }

    if (proposal.status === "EXPIRED" || now.getTime() >= proposal.expiresAt.getTime()) {
      await this.repos.uow.runInTransaction(async (ctx) => {
        if (proposal.status === "PENDING") {
          await this.repos.proposals.decide(
            input.venueId,
            proposal.id,
            {
              status: "EXPIRED",
              decidedBy: actor.id,
              decisionReason: "Approval timeout exceeded",
              decidedAt: now,
            },
            ctx
          );
          await this.repos.agentRuns.complete(
            input.venueId,
            proposal.agentRunId,
            {
              approvalOutcome: "EXPIRED",
              completedAt: now,
            },
            ctx
          );
          await this.repos.audit.appendEvent(
            {
              id: `evt-${crypto.randomUUID()}`,
              venueId: input.venueId,
              incidentId: proposal.incidentId,
              eventType: "PROPOSAL_EXPIRED",
              actorType: actor.role,
              actorId: actor.id,
              payload: { proposalId: proposal.id },
            },
            ctx
          );
        }
      });
      throw new ApprovalTimeoutError("Proposal approval window has expired");
    }

    try {
      await this.validateAndCommitPayload(actor, proposal);
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "Proposal failed validation";
      await this.repos.uow.runInTransaction(async (ctx) => {
        await this.repos.proposals.decide(
          input.venueId,
          proposal.id,
          {
            status: "REJECTED",
            decidedBy: actor.id,
            decisionReason: reason,
            decidedAt: now,
          },
          ctx
        );
        await this.repos.agentRuns.complete(
          input.venueId,
          proposal.agentRunId,
          {
            approvalOutcome: "REJECTED",
            error: reason,
            completedAt: now,
          },
          ctx
        );
      });
      throw new ProposalRejectedError(reason);
    }

    return this.repos.uow.runInTransaction(async (ctx) => {
      const decided = await this.repos.proposals.decide(
        input.venueId,
        proposal.id,
        {
          status: "APPROVED",
          decidedBy: actor.id,
          decidedAt: now,
        },
        ctx
      );

      await this.repos.agentRuns.complete(
        input.venueId,
        proposal.agentRunId,
        {
          approvalOutcome: "APPROVED",
          completedAt: now,
        },
        ctx
      );

      await this.repos.audit.appendEvent(
        {
          id: `evt-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: proposal.incidentId,
          eventType: "PROPOSAL_APPROVED",
          actorType: actor.role,
          actorId: actor.id,
          payload: {
            proposalId: proposal.id,
            proposalType: proposal.proposalType,
            approver: actor.id,
          },
        },
        ctx
      );

      return decided;
    });
  }

  private async validateAndCommitPayload(
    actor: Actor,
    proposal: Proposal
  ): Promise<void> {
    if (proposal.proposalType === "HAZARD") {
      const targetType = proposal.payload.targetType as HazardTargetType;
      const targetId = proposal.payload.targetId as string;
      const hazardType = (proposal.payload.hazardType as IncidentType) ?? "FIRE";
      const startsAt = proposal.payload.startsAt
        ? new Date(String(proposal.payload.startsAt))
        : new Date();
      const endsAt = proposal.payload.endsAt
        ? new Date(String(proposal.payload.endsAt))
        : null;

      if (!targetId || (targetType !== "NODE" && targetType !== "EDGE")) {
        throw new ProposalRejectedError("Invalid hazard proposal target");
      }

      validateHazardPeriod(startsAt, endsAt);

      await this.routingService.createHazard(actor, {
        venueId: proposal.venueId,
        incidentId: proposal.incidentId,
        targetType,
        targetId,
        hazardType,
        description:
          typeof proposal.payload.description === "string"
            ? proposal.payload.description
            : null,
        startsAt,
        endsAt,
      });
      return;
    }

    if (proposal.proposalType === "DISPATCH") {
      const responderTypes = proposal.payload.responderTypes;
      if (
        !Array.isArray(responderTypes) ||
        responderTypes.length === 0 ||
        responderTypes.some((r) => typeof r !== "string" || r.trim().length === 0)
      ) {
        throw new ProposalRejectedError(
          "Dispatch proposal requires at least one valid responder type"
        );
      }

      const validTypes = new Set(["fire", "medical", "police"]);
      for (const rt of responderTypes) {
        if (!validTypes.has(rt.toLowerCase())) {
          throw new ProposalRejectedError(`Unknown responder type: ${rt}`);
        }
      }

      await this.dispatchService.dispatchForIncident(actor, {
        venueId: proposal.venueId,
        incidentId: proposal.incidentId,
        responderTypes: responderTypes.map((r) => r.toLowerCase()),
        forceManual: true,
      });
      return;
    }

    throw new ProposalRejectedError(
      `Unsupported proposal type: ${proposal.proposalType}`
    );
  }

  async rejectProposal(
    actor: Actor,
    input: { venueId: string; proposalId: string; reason: string }
  ): Promise<Proposal> {
    await enforceScope(
      actor,
      { allowedRoles: ["STAFF"], venueId: input.venueId },
      this.repos
    );

    const proposal = await this.repos.proposals.findById(
      input.venueId,
      input.proposalId
    );
    if (!proposal) {
      throw new ValidationError(`Proposal '${input.proposalId}' not found`);
    }

    const now = new Date();
    return this.repos.uow.runInTransaction(async (ctx) => {
      const rejected = await this.repos.proposals.decide(
        input.venueId,
        proposal.id,
        {
          status: "REJECTED",
          decidedBy: actor.id,
          decisionReason: input.reason,
          decidedAt: now,
        },
        ctx
      );

      await this.repos.agentRuns.complete(
        input.venueId,
        proposal.agentRunId,
        {
          approvalOutcome: "REJECTED",
          completedAt: now,
        },
        ctx
      );

      await this.repos.audit.appendEvent(
        {
          id: `evt-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: proposal.incidentId,
          eventType: "PROPOSAL_REJECTED",
          actorType: actor.role,
          actorId: actor.id,
          payload: {
            proposalId: proposal.id,
            reason: input.reason,
          },
        },
        ctx
      );

      return rejected;
    });
  }

  async listProposals(
    actor: Actor,
    venueId: string,
    incidentId: string
  ): Promise<Proposal[]> {
    await enforceScope(
      actor,
      { allowedRoles: ["STAFF", "SYSTEM"], venueId, incidentId },
      this.repos
    );
    return this.repos.proposals.listByIncident(venueId, incidentId);
  }
}
