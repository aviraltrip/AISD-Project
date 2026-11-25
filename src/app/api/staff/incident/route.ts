import { NextRequest, NextResponse } from "next/server";
import { IncidentType } from "@/domain/types";
import { getContainer } from "@/container";
import { resolveAndAuthorize } from "@/guards/scopeGuard";
import { mapDomainErrorToResponse } from "@/transport/errorMapper";
import { extractBearerToken } from "@/transport/requestAuth";

export async function GET(req: NextRequest) {
  try {
    const venueId = req.nextUrl.searchParams.get("venueId") ?? "";
    const token = extractBearerToken(req);
    const { repos } = getContainer();

    await resolveAndAuthorize(
      token,
      { allowedRoles: ["STAFF"], venueId },
      repos
    );

    const activeIncident = await repos.incidents.findActiveByVenue(venueId);
    const signals = await repos.signals.listByVenue(venueId);
    const events = activeIncident
      ? await repos.audit.listByIncident(venueId, activeIncident.id)
      : await repos.audit.listByVenue(venueId);
    const hazards = activeIncident
      ? await repos.hazards.listByIncident(venueId, activeIncident.id)
      : [];

    return NextResponse.json({
      activeIncident,
      signals,
      hazards,
      events,
    });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId?: string;
      action?: "RAISE" | "ESCALATE" | "CLOSE";
      incidentId?: string;
      type?: IncidentType;
      severity?: number;
    };

    const venueId = body.venueId ?? "";
    const token = extractBearerToken(req);
    const { repos, incidentService } = getContainer();

    const actor = await resolveAndAuthorize(
      token,
      { allowedRoles: ["STAFF"], venueId, incidentId: body.incidentId },
      repos
    );

    if (body.action === "ESCALATE") {
      const incident = await incidentService.escalateIncident(actor, {
        venueId,
        incidentId: body.incidentId ?? "",
        severity: Number(body.severity),
      });
      return NextResponse.json({ incident });
    }

    if (body.action === "CLOSE") {
      const incident = await incidentService.closeIncident(actor, {
        venueId,
        incidentId: body.incidentId ?? "",
      });
      return NextResponse.json({ incident });
    }

    const result = await incidentService.raiseAlarm(actor, {
      venueId,
      type: body.type ?? "FIRE",
      severity: Number(body.severity ?? 4),
    });

    return NextResponse.json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}
