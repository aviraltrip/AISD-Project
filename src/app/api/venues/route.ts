import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { mapDomainErrorToResponse } from "@/transport/errorMapper";

export async function GET(req: NextRequest) {
  try {
    const { repos } = getContainer();
    const venueId = req.nextUrl.searchParams.get("venueId");
    const venues = await repos.venues.listAll();

    if (venueId) {
      const graph = await repos.graph.getVenueGraph(venueId);
      const activeIncident = await repos.incidents.findActiveByVenue(venueId);
      return NextResponse.json({
        venues,
        selectedVenueId: venueId,
        graph,
        activeIncident,
      });
    }

    return NextResponse.json({ venues });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}
