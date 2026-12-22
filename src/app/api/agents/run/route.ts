import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { resolveAndAuthorize } from "@/guards";
import { extractToken, mapDomainErrorToResponse } from "@/lib/http-error";
import { publishVenueEvent } from "@/lib/realtime";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId: string;
      incidentId: string;
      graphType: "HAZARD" | "DISPATCH";
      targetType?: "NODE" | "EDGE";
      targetId?: string;
      hazardType?: string;
      responderTypes?: string[];
    };
    const c = getContainer();
    const actor = await resolveAndAuthorize({
      token: extractToken(req),
      allowedRoles: ["STAFF", "AGENT", "SYSTEM"],
      venueId: body.venueId,
      repos: c.repos,
      incidentId: body.incidentId,
    });
    const res = await c.agents.startProposalGraph({
      actor: { ...actor, role: "AGENT" },
      venueId: body.venueId,
      incidentId: body.incidentId,
      graphType: body.graphType,
      targetType: body.targetType,
      targetId: body.targetId,
      hazardType: body.hazardType,
      responderTypes: body.responderTypes,
    });
    publishVenueEvent(body.venueId, "proposal_created", { proposalId: res.proposal.id });
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
