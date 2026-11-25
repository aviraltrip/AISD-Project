import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getContainer } from "@/container";
import { issueActorToken } from "@/guards/tokenAuth";
import { mapDomainErrorToResponse } from "@/transport/errorMapper";

const sessionSchema = z.object({
  role: z.enum(["STAFF", "RESPONDER"]),
  actorId: z.string().min(1),
  venueId: z.string().min(1),
  incidentId: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = sessionSchema.parse(body);
    const { repos } = getContainer();

    const venue = await repos.venues.findById(parsed.venueId);
    if (!venue) {
      return NextResponse.json({ error: "Venue not found" }, { status: 404 });
    }

    let incidentId = parsed.incidentId;
    if (parsed.role === "RESPONDER" && !incidentId) {
      const active = await repos.incidents.findActiveByVenue(parsed.venueId);
      incidentId = active?.id;
    }

    const token = issueActorToken({
      role: parsed.role,
      id: parsed.actorId,
      venueId: parsed.venueId,
      incidentId,
    });

    return NextResponse.json({
      token,
      role: parsed.role,
      actorId: parsed.actorId,
      venueId: parsed.venueId,
      incidentId: incidentId ?? null,
    });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}
