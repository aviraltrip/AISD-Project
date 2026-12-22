import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import type { IncidentType } from "@/domain/types";
import { resolveAndAuthorize } from "@/guards";
import { extractToken, mapDomainErrorToResponse } from "@/lib/http-error";
import { publishVenueEvent } from "@/lib/realtime";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId: string;
      action: "RAISE" | "ESCALATE" | "CLOSE";
      type?: IncidentType;
      severity?: number;
      incidentId?: string;
    };
    const c = getContainer();
    const actor = await resolveAndAuthorize({
      token: extractToken(req),
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId: body.venueId,
      repos: c.repos,
      incidentId: body.incidentId,
    });

    if (body.action === "RAISE") {
      const res = await c.incidentService.raiseIncident({
        actor,
        venueId: body.venueId,
        type: body.type ?? "FIRE",
        severity: body.severity ?? 4,
      });
      publishVenueEvent(body.venueId, "incident_raised", { incidentId: res.incident.id });
      return NextResponse.json(res, { status: res.created ? 201 : 200 });
    }
    if (body.action === "ESCALATE") {
      const incident = await c.incidentService.escalateIncident({
        actor,
        venueId: body.venueId,
        incidentId: body.incidentId ?? "",
        severity: body.severity ?? 5,
      });
      publishVenueEvent(body.venueId, "incident_escalated", { incidentId: incident.id });
      return NextResponse.json({ incident });
    }
    const incident = await c.incidentService.closeIncident({
      actor,
      venueId: body.venueId,
      incidentId: body.incidentId ?? "",
    });
    publishVenueEvent(body.venueId, "incident_closed", { incidentId: incident.id });
    return NextResponse.json({ incident });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
