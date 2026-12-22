import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { mapDomainErrorToResponse } from "@/lib/http-error";

export async function GET(req: NextRequest) {
  try {
    const c = getContainer();
    const venueId = req.nextUrl.searchParams.get("venueId");
    const venues = await c.repos.venues.listAll();
    if (venueId) {
      const [graph, activeIncident] = await Promise.all([
        c.repos.graph.getVenueGraph(venueId),
        c.repos.incidents.findActiveByVenue(venueId),
      ]);
      return NextResponse.json({
        venues,
        selectedVenueId: venueId,
        graph,
        activeIncident,
      });
    }
    return NextResponse.json({ venues });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
