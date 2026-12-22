import crypto from "node:crypto";
import {
  ApprovalTimeoutError,
  IncidentNotActiveError,
  IncidentNotFoundError,
  ProposalRejectedError,
} from "@/domain/errors";
import type { Actor, HazardTargetType, Proposal, ProposalType } from "@/domain/types";
import { enforceScope } from "@/guards";
import type { Repositories } from "@/ports/repositories";
import type { DispatchService } from "./dispatch-service";
import type { RoutingService } from "./routing-service";

export const APPROVAL_TIMEOUT_SECONDS = 120;

/**
 * FR-09 / ADR-005: Human-in-the-loop proposal validation, timeout enforcement (120s),
 * auto-approve venue policy support, and deterministic commit via domain services.
 */
export class ProposalService {
  constructor(
    private readonly repos: Repositories,
    private readonly routingService: RoutingService,
    private readonly dispatchService: DispatchService,
  ) {}

  async createProposal(params: {
    actor: Actor;
    venueId: string;
    incidentId: string;
    agentRunId: string;
    proposalType: ProposalType;
    payloadJson: Record<string, unknown>;
    now?: Date;
  }): Promise<Proposal> {
    await enforceScope({
      actor: params.actor,
      allowedRoles: ["AGENT", "STAFF", "SYSTEM"],
      venueId: params.venueId,
      repos: this.repos,
      incidentId: params.incidentId,
    });

    const incident = await this.repos.incidents.findById(params.venueId, params.incidentId);
    if (!incident) throw new IncidentNotFoundError(`Incident '${params.incidentId}' not found`);
    if (incident.status !== "ACTIVE") {
      throw new IncidentNotActiveError("Cannot propose actions for a CLOSED incident");
    }

    const now = params.now ?? new Date();
    const expiresAt = new Date(now.getTime() + APPROVAL_TIMEOUT_SECONDS * 1000);

    const proposal = await this.repos.withTransaction(async (tx) => {
      const created = await tx.proposals.create({
        id: `PROP-${crypto.randomUUID().slice(0, 8)}`,
        venueId: params.venueId,
        incidentId: params.incidentId,
        agentRunId: params.agentRunId,
        proposalType: params.proposalType,
        payloadJson: params.payloadJson,
        status: "PENDING",
        expiresAt,
        decidedBy: null,
        decisionReason: null,
        decidedAt: null,
        createdAt: now,
      });
      await tx.audit.append({
        id: `EVT-${crypto.randomUUID()}`,
        venueId: params.venueId,
        incidentId: params.incidentId,
        eventType: "PROPOSAL_CREATED",
        actorType: params.actor.role,
        actorId: params.actor.id,
        payloadJson: { proposalId: created.id, proposalType: created.proposalType },
        createdAt: now,
      });
      return created;
    });

    // ADR-005 / EP-9F: Explicit venue auto-approve policy commits after domain validation
    const venue = await this.repos.venues.findById(params.venueId);
    if (venue?.autoApproveProposals) {
      return this.approveProposal({
        actor: { role: "SYSTEM", id: "venue-auto-approve-policy", venueId: params.venueId },
        venueId: params.venueId,
        proposalId: proposal.id,
        now,
      });
    }

    return proposal;
  }

  async approveProposal(params: {
    actor: Actor;
    venueId: string;
    proposalId: string;
    now?: Date;
  }): Promise<Proposal> {
    await enforceScope({
      actor: params.actor,
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId: params.venueId,
      repos: this.repos,
    });

    const proposal = await this.repos.proposals.findById(params.venueId, params.proposalId);
    if (!proposal) {
      throw new ProposalRejectedError(`Proposal '${params.proposalId}' not found`);
    }

    // EP-9H / RR-116: Double approve returns existing outcome idempotently
    if (proposal.status === "APPROVED") return proposal;
    if (proposal.status === "REJECTED") {
      throw new ProposalRejectedError("Proposal was already rejected");
    }

    const incident = await this.repos.incidents.findById(params.venueId, proposal.incidentId);
    if (!incident || incident.status !== "ACTIVE") {
      throw new IncidentNotActiveError("Cannot approve proposal for a CLOSED incident");
    }

    const now = params.now ?? new Date();
    // BV-73..75 / RR-110: Expired at >= expiresAt
    if (now.getTime() >= proposal.expiresAt.getTime() || proposal.status === "EXPIRED") {
      await this.repos.proposals.decide({
        venueId: params.venueId,
        proposalId: proposal.id,
        status: "EXPIRED",
        decidedBy: params.actor.id,
        decisionReason: "Approval window expired",
        decidedAt: now,
      });
      throw new ApprovalTimeoutError("Proposal approval timed out");
    }

    // Validate & commit deterministically against domain rules
    await this.commitProposalPayload(params.actor, proposal);

    const decided = await this.repos.withTransaction(async (tx) => {
      const updated = await tx.proposals.decide({
        venueId: params.venueId,
        proposalId: proposal.id,
        status: "APPROVED",
        decidedBy: params.actor.id,
        decisionReason: "Approved",
        decidedAt: now,
      });
      await tx.audit.append({
        id: `EVT-${crypto.randomUUID()}`,
        venueId: params.venueId,
        incidentId: proposal.incidentId,
        eventType: "PROPOSAL_APPROVED",
        actorType: params.actor.role,
        actorId: params.actor.id,
        payloadJson: { proposalId: proposal.id, approver: params.actor.id },
        createdAt: now,
      });
      return updated!;
    });

    return decided;
  }

  async rejectProposal(params: {
    actor: Actor;
    venueId: string;
    proposalId: string;
    reason?: string;
    now?: Date;
  }): Promise<Proposal> {
    await enforceScope({
      actor: params.actor,
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId: params.venueId,
      repos: this.repos,
    });

    const proposal = await this.repos.proposals.findById(params.venueId, params.proposalId);
    if (!proposal) throw new ProposalRejectedError(`Proposal '${params.proposalId}' not found`);
    if (proposal.status === "REJECTED") return proposal;

    const now = params.now ?? new Date();
    return this.repos.withTransaction(async (tx) => {
      const updated = await tx.proposals.decide({
        venueId: params.venueId,
        proposalId: proposal.id,
        status: "REJECTED",
        decidedBy: params.actor.id,
        decisionReason: params.reason ?? "Rejected by staff",
        decidedAt: now,
      });
      await tx.audit.append({
        id: `EVT-${crypto.randomUUID()}`,
        venueId: params.venueId,
        incidentId: proposal.incidentId,
        eventType: "PROPOSAL_REJECTED",
        actorType: params.actor.role,
        actorId: params.actor.id,
        payloadJson: { proposalId: proposal.id, reason: params.reason ?? "Rejected by staff" },
        createdAt: now,
      });
      return updated!;
    });
  }

  private async commitProposalPayload(actor: Actor, proposal: Proposal): Promise<void> {
    const payload = proposal.payloadJson;

    if (proposal.proposalType === "HAZARD") {
      const targetType = String(payload.targetType ?? "").toUpperCase() as HazardTargetType;
      const targetId = String(payload.targetId ?? "");
      const hazardType = String(payload.hazardType ?? "FIRE");
      if ((targetType !== "NODE" && targetType !== "EDGE") || !targetId) {
        throw new ProposalRejectedError("Invalid hazard proposal target");
      }
      try {
        await this.routingService.addHazard({
          actor,
          venueId: proposal.venueId,
          incidentId: proposal.incidentId,
          targetType,
          targetId,
          hazardType,
          description: typeof payload.description === "string" ? payload.description : null,
        });
      } catch (err) {
        throw new ProposalRejectedError(
          err instanceof Error ? err.message : "Hazard proposal failed domain validation",
        );
      }
      return;
    }

    if (proposal.proposalType === "DISPATCH") {
      const rawTypes = payload.responderTypes;
      if (!Array.isArray(rawTypes) || rawTypes.length === 0) {
        throw new ProposalRejectedError("Dispatch proposal must specify at least one responderType");
      }
      const allowed = new Set(["fire", "medical", "security"]);
      const responderTypes = rawTypes.map((r) => String(r).trim().toLowerCase());
      if (responderTypes.some((r) => !allowed.has(r))) {
        throw new ProposalRejectedError("Dispatch proposal contains unknown responderType");
      }
      await this.dispatchService.dispatchForIncident({
        actor,
        venueId: proposal.venueId,
        incidentId: proposal.incidentId,
        responderTypesOverride: responderTypes,
        forceManual: true,
      });
    }
  }
}
