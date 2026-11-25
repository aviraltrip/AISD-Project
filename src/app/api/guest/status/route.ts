import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { resolveAndAuthorize } from "@/guards/scopeGuard";
import { mapDomainErrorToResponse } from "@/transport/errorMapper";
import { extractBearerToken } from "@/transport/requestAuth";

export async function GET(req: NextRequest) {
  try {
    const venueId = req.nextUrl.searchParams.get("venueId") ?? "";
    const guestId = req.nextUrl.searchParams.get("guestId") ?? "";
    const token = extractBearerToken(req);
    const { repos, guestService } = getContainer();

    const actor = await resolveAndAuthorize(
      token,
      {
        allowedRoles: ["GUEST", "STAFF"],
        venueId,
        guestId,
      },
      repos
    );

    const state = await guestService.getGuestState(actor, venueId, guestId);
    const activeIncident = await repos.incidents.findActiveByVenue(venueId);

    return NextResponse.json({
      ...state,
      activeIncident,
    });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}
