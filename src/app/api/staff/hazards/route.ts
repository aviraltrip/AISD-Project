import { NextRequest, NextResponse } from "next/server";
import { HazardTargetType, IncidentType } from "@/domain/types";
import { getContainer } from "@/container";
import { resolveAndAuthorize } from "@/guards/scopeGuard";
import { mapDomainErrorToResponse } from "@/transport/errorMapper";
import { extractBearerToken } from "@/transport/requestAuth";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId?: string;
      incidentId?: string;
      targetType?: HazardTargetType;
      targetId?: string;
      hazardType?: IncidentType;
      description?: string;
      startsAt?: string;
      endsAt?: string | null;
    };

    const venueId = body.venueId ?? "";
    const incidentId = body.incidentId ?? "";
    const token = extractBearerToken(req);
    const { repos, routingService } = getContainer();

    const actor = await resolveAndAuthorize(
      token,
      { allowedRoles: ["STAFF"], venueId, incidentId },
      repos
    );

    const result = await routingService.createHazard(actor, {
      venueId,
      incidentId,
      targetType: body.targetType ?? "NODE",
      targetId: body.targetId ?? "",
      hazardType: body.hazardType ?? "FIRE",
      description: body.description ?? null,
      startsAt: body.startsAt ? new Date(body.startsAt) : new Date(),
      endsAt: body.endsAt ? new Date(body.endsAt) : null,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId?: string;
      incidentId?: string;
      hazardId?: string;
    };

    const venueId = body.venueId ?? "";
    const incidentId = body.incidentId ?? "";
    const token = extractBearerToken(req);
    const { repos, routingService } = getContainer();

    const actor = await resolveAndAuthorize(
      token,
      { allowedRoles: ["STAFF"], venueId, incidentId },
      repos
    );

    const result = await routingService.clearHazard(actor, {
      venueId,
      incidentId,
      hazardId: body.hazardId ?? "",
    });

    return NextResponse.json(result);
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}
