import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import type { ActorRole } from "@/domain/types";
import { issueActorToken } from "@/guards";
import { mapDomainErrorToResponse } from "@/lib/http-error";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId: string;
      role: string;
      actorId: string;
      incidentId?: string | null;
    };
    const c = getContainer();
    const venue = await c.repos.venues.findById(body.venueId);
    if (!venue) {
      return NextResponse.json({ error: "Venue not found" }, { status: 404 });
    }
    const role = body.role.toUpperCase() as ActorRole;
    let incidentId = body.incidentId ?? null;
    if (role === "RESPONDER" && !incidentId) {
      const active = await c.repos.incidents.findActiveByVenue(body.venueId);
      incidentId = active?.id ?? null;
    }

    const token = issueActorToken({
      role,
      actorId: body.actorId,
      venueId: body.venueId,
      incidentId,
    });

    return NextResponse.json({
      token,
      role,
      actorId: body.actorId,
      venueId: body.venueId,
      incidentId,
    });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
