import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { resolveAndAuthorize } from "@/guards/scopeGuard";
import { mapDomainErrorToResponse } from "@/transport/errorMapper";
import { extractBearerToken } from "@/transport/requestAuth";

export async function GET(req: NextRequest) {
  try {
    const venueId = req.nextUrl.searchParams.get("venueId") ?? "";
    const incidentId = req.nextUrl.searchParams.get("incidentId") ?? "";
    const token = extractBearerToken(req);
    const { repos, dispatchService } = getContainer();

    const actor = await resolveAndAuthorize(
      token,
      { allowedRoles: ["STAFF"], venueId, incidentId },
      repos
    );

    const orders = await dispatchService.listOrders(actor, venueId, incidentId);
    return NextResponse.json({ orders });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId?: string;
      incidentId?: string;
      responderTypes?: string[];
      forceManual?: boolean;
    };

    const venueId = body.venueId ?? "";
    const incidentId = body.incidentId ?? "";
    const token = extractBearerToken(req);
    const { repos, dispatchService } = getContainer();

    const actor = await resolveAndAuthorize(
      token,
      { allowedRoles: ["STAFF"], venueId, incidentId },
      repos
    );

    const orders = await dispatchService.dispatchForIncident(actor, {
      venueId,
      incidentId,
      responderTypes: body.responderTypes,
      forceManual: body.forceManual ?? true,
    });

    return NextResponse.json({ orders }, { status: 201 });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}
