import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import type { HazardTargetType } from "@/domain/types";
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
      allowedRoles: ["GUEST", "STAFF", "RESPONDER", "SYSTEM"],
      venueId,
      repos: c.repos,
      incidentId,
    });
    const hazards = await c.repos.hazards.listByIncident(venueId, incidentId);
    return NextResponse.json({ hazards });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId: string;
      incidentId: string;
      action?: "ADD" | "CLEAR";
      hazardId?: string;
      targetType?: HazardTargetType;
      targetId?: string;
      hazardType?: string;
      description?: string;
    };
    const c = getContainer();
    const actor = await resolveAndAuthorize({
      token: extractToken(req),
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId: body.venueId,
      repos: c.repos,
      incidentId: body.incidentId,
    });

    if (body.action === "CLEAR") {
      const res = await c.routingService.clearHazard({
        actor,
        venueId: body.venueId,
        incidentId: body.incidentId,
        hazardId: body.hazardId ?? "",
      });
      publishVenueEvent(body.venueId, "route_version_changed", { routeVersion: res.routeVersion });
      return NextResponse.json(res);
    }

    const res = await c.routingService.addHazard({
      actor,
      venueId: body.venueId,
      incidentId: body.incidentId,
      targetType: body.targetType ?? "NODE",
      targetId: body.targetId ?? "",
      hazardType: body.hazardType ?? "FIRE",
      description: body.description,
    });
    publishVenueEvent(body.venueId, "route_version_changed", { routeVersion: res.routeVersion });
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
