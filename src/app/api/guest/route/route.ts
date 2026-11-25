import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { resolveAndAuthorize } from "@/guards/scopeGuard";
import { mapDomainErrorToResponse } from "@/transport/errorMapper";
import { extractBearerToken } from "@/transport/requestAuth";

const STATIC_FALLBACK_HELPLINES = [
  { name: "National Emergency", type: "EMERGENCY", phone: "112" },
  { name: "Fire & Rescue", type: "FIRE_STATION", phone: "101" },
  { name: "Ambulance", type: "HOSPITAL", phone: "108" },
  { name: "Police", type: "POLICE", phone: "100" },
];

export async function GET(req: NextRequest) {
  try {
    const venueId = req.nextUrl.searchParams.get("venueId") ?? "";
    const guestId = req.nextUrl.searchParams.get("guestId") ?? "";
    const incidentId = req.nextUrl.searchParams.get("incidentId") ?? "";
    const token = extractBearerToken(req);
    const { repos, routingService, helplineLocator } = getContainer();

    const actor = await resolveAndAuthorize(
      token,
      {
        allowedRoles: ["GUEST", "STAFF"],
        venueId,
        guestId,
      },
      repos
    );

    let resolvedIncidentId = incidentId;
    if (!resolvedIncidentId) {
      const active = await repos.incidents.findActiveByVenue(venueId);
      resolvedIncidentId = active?.id ?? "";
    }

    const venue = await repos.venues.findById(venueId);
    let helplines = STATIC_FALLBACK_HELPLINES;
    let helplineDegraded = false;
    if (venue?.latitude && venue?.longitude) {
      try {
        const live = await helplineLocator.findNearby({
          latitude: venue.latitude,
          longitude: venue.longitude,
        });
        if (live.length > 0) {
          helplines = live.map((h) => ({
            name: h.name,
            type: h.type,
            phone: h.phone ?? "112",
          }));
        }
      } catch {
        helplineDegraded = true;
      }
    }

    if (!resolvedIncidentId) {
      return NextResponse.json({
        routePlan: null,
        message: "No active incident at this venue",
        helplines,
        helplineDegraded,
      });
    }

    const routePlan = await routingService.getRouteForGuest(actor, {
      venueId,
      incidentId: resolvedIncidentId,
      guestId,
    });

    return NextResponse.json({
      routePlan,
      helplines,
      helplineDegraded,
    });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}
