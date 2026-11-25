import { NextRequest, NextResponse } from "next/server";
import { HazardTargetType, IncidentType } from "@/domain/types";
import { getContainer } from "@/container";
import { resolveAndAuthorize } from "@/guards/scopeGuard";
import { mapDomainErrorToResponse } from "@/transport/errorMapper";
import { extractBearerToken } from "@/transport/requestAuth";

export async function GET(req: NextRequest) {
  try {
    const venueId = req.nextUrl.searchParams.get("venueId") ?? "";
    const incidentId = req.nextUrl.searchParams.get("incidentId") ?? "";
    const token = extractBearerToken(req);
    const { repos, proposalService } = getContainer();

    const actor = await resolveAndAuthorize(
      token,
      { allowedRoles: ["STAFF"], venueId, incidentId },
      repos
    );

    const proposals = await proposalService.listProposals(
      actor,
      venueId,
      incidentId
    );
    const agentRuns = await repos.agentRuns.listByIncident(venueId, incidentId);
    return NextResponse.json({ proposals, agentRuns });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId?: string;
      incidentId?: string;
      action?: "RUN_HAZARD_AGENT" | "RUN_DISPATCH_AGENT" | "APPROVE" | "REJECT";
      proposalId?: string;
      reason?: string;
      targetType?: HazardTargetType;
      targetId?: string;
      hazardType?: IncidentType;
      description?: string;
      responderTypes?: string[];
    };

    const venueId = body.venueId ?? "";
    const incidentId = body.incidentId ?? "";
    const token = extractBearerToken(req);
    const { repos, proposalService, agents } = getContainer();

    const actor = await resolveAndAuthorize(
      token,
      { allowedRoles: ["STAFF"], venueId, incidentId },
      repos
    );

    if (body.action === "RUN_HAZARD_AGENT") {
      const result = await agents.runHazardExtractionGraph(actor, {
        venueId,
        incidentId,
        targetType: body.targetType ?? "NODE",
        targetId: body.targetId ?? "",
        hazardType: body.hazardType ?? "FIRE",
        description: body.description,
      });
      return NextResponse.json(result, { status: 201 });
    }

    if (body.action === "RUN_DISPATCH_AGENT") {
      const result = await agents.runDispatchPlannerGraph(actor, {
        venueId,
        incidentId,
        responderTypes: body.responderTypes ?? ["fire"],
      });
      return NextResponse.json(result, { status: 201 });
    }

    if (body.action === "APPROVE") {
      const proposal = await proposalService.approveProposal(actor, {
        venueId,
        proposalId: body.proposalId ?? "",
      });
      return NextResponse.json({ proposal });
    }

    if (body.action === "REJECT") {
      const proposal = await proposalService.rejectProposal(actor, {
        venueId,
        proposalId: body.proposalId ?? "",
        reason: body.reason ?? "Rejected by staff",
      });
      return NextResponse.json({ proposal });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}
