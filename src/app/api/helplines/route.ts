import { NextRequest, NextResponse } from "next/server";
import { STATIC_FALLBACK_HELPLINES } from "@/adapters/providers";
import { getContainer } from "@/container";
import { mapDomainErrorToResponse } from "@/lib/http-error";

export async function GET(req: NextRequest) {
  try {
    const venueId = req.nextUrl.searchParams.get("venueId") ?? "V-1";
    const c = getContainer();
    const venue = await c.repos.venues.findById(venueId);
    if (!venue || venue.latitude === null || venue.longitude === null) {
      return NextResponse.json({ helplines: STATIC_FALLBACK_HELPLINES, source: "static" });
    }
    const helplines = await c.helplineLocator.findNearby({
      latitude: venue.latitude,
      longitude: venue.longitude,
    });
    return NextResponse.json({ helplines, source: "overpass_or_fallback" });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
