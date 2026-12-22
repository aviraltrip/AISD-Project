import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import type { GuestStatus } from "@/domain/types";
import { resolveAndAuthorize } from "@/guards";
import { extractToken, mapDomainErrorToResponse } from "@/lib/http-error";
import { publishVenueEvent } from "@/lib/realtime";

export async function GET(req: NextRequest) {
  try {
    const venueId = req.nextUrl.searchParams.get("venueId") ?? "";
    const c = getContainer();
    const actor = await resolveAndAuthorize({
      token: extractToken(req),
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId,
      repos: c.repos,
    });
    const guests = await c.guestService.listRoster(actor, venueId);
    return NextResponse.json({ guests });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId: string;
      guestId: string;
      status: GuestStatus;
    };
    const c = getContainer();
    const actor = await resolveAndAuthorize({
      token: extractToken(req),
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId: body.venueId,
      repos: c.repos,
    });
    const guest = await c.guestService.updateStatus(actor, body.venueId, body.guestId, body.status);
    publishVenueEvent(body.venueId, "guest_updated", { guestId: guest.id, status: guest.status });
    return NextResponse.json({ guest });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
