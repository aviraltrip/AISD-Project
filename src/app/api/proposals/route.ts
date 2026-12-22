import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { resolveAndAuthorize } from "@/guards";
import { extractToken, mapDomainErrorToResponse } from "@/lib/http-error";
import { publishVenueEvent } from "@/lib/realtime";

export async function GET(req: NextRequest) {
  try {
    const venueId = req.nextUrl.searchParams.get("venueId") ?? "";
    const incidentId = req.nextUrl.searchParams.get("incidentId") ?? "";
    const c = getContainer();
    await resolveAndAuthorize({
      token: extractToken(req),
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId,
      repos: c.repos,
      incidentId,
    });
    const proposals = await c.repos.proposals.listByIncident(venueId, incidentId);
    return NextResponse.json({ proposals });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId: string;
      proposalId: string;
      decision: "APPROVE" | "REJECT";
      reason?: string;
    };
    const c = getContainer();
    const actor = await resolveAndAuthorize({
      token: extractToken(req),
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId: body.venueId,
      repos: c.repos,
    });

    const proposal =
      body.decision === "APPROVE"
        ? await c.proposalService.approveProposal({
            actor,
            venueId: body.venueId,
            proposalId: body.proposalId,
          })
        : await c.proposalService.rejectProposal({
            actor,
            venueId: body.venueId,
            proposalId: body.proposalId,
            reason: body.reason,
          });

    publishVenueEvent(body.venueId, "proposal_decided", {
      proposalId: proposal.id,
      status: proposal.status,
    });
    return NextResponse.json({ proposal });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
