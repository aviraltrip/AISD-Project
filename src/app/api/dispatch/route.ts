import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { resolveAndAuthorize } from "@/guards";
import { extractToken, mapDomainErrorToResponse } from "@/lib/http-error";
import { publishVenueEvent } from "@/lib/realtime";

export async function GET(req: NextRequest) {
  try {
    const venueId = req.nextUrl.searchParams.get("venueId") ?? "";
    const incidentId = req.nextUrl.searchParams.get("incidentId") ?? "";
    const c = getContainer();
    const actor = await resolveAndAuthorize({
      token: extractToken(req),
      allowedRoles: ["STAFF", "RESPONDER", "SYSTEM"],
      venueId,
      repos: c.repos,
      incidentId,
    });
    const orders = await c.dispatchService.listOrders(actor, venueId, incidentId);
    return NextResponse.json({ orders });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId: string;
      incidentId: string;
      action?: "DISPATCH" | "ACK";
      orderId?: string;
      responderTypes?: string[];
      forceManual?: boolean;
    };
    const c = getContainer();

    if (body.action === "ACK") {
      const actor = await resolveAndAuthorize({
        token: extractToken(req),
        allowedRoles: ["RESPONDER", "SYSTEM"],
        venueId: body.venueId,
        repos: c.repos,
        incidentId: body.incidentId,
      });
      const order = await c.dispatchService.acknowledgeOrder({
        actor,
        venueId: body.venueId,
        incidentId: body.incidentId,
        orderId: body.orderId ?? "",
      });
      publishVenueEvent(body.venueId, "dispatch_acked", { orderId: order.id });
      return NextResponse.json({ order });
    }

    const actor = await resolveAndAuthorize({
      token: extractToken(req),
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId: body.venueId,
      repos: c.repos,
      incidentId: body.incidentId,
    });
    const orders = await c.dispatchService.dispatchForIncident({
      actor,
      venueId: body.venueId,
      incidentId: body.incidentId,
      responderTypesOverride: body.responderTypes,
      forceManual: body.forceManual,
    });
    publishVenueEvent(body.venueId, "dispatch_created", { count: orders.length });
    return NextResponse.json({ orders });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
