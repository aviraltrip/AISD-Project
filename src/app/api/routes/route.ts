import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { resolveAndAuthorize } from "@/guards";
import { extractToken, mapDomainErrorToResponse } from "@/lib/http-error";

export async function GET(req: NextRequest) {
  try {
    const venueId = req.nextUrl.searchParams.get("venueId") ?? "";
    const incidentId = req.nextUrl.searchParams.get("incidentId") ?? "";
    const guestId = req.nextUrl.searchParams.get("guestId") ?? "";
    const c = getContainer();
    const actor = await resolveAndAuthorize({
      token: extractToken(req),
      allowedRoles: ["GUEST", "STAFF", "SYSTEM"],
      venueId,
      repos: c.repos,
      incidentId,
      guestId,
    });
    const plan = await c.routingService.getOrComputeGuestRoute({
      actor,
      venueId,
      incidentId,
      guestId,
    });
    return NextResponse.json({ routePlan: plan });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
