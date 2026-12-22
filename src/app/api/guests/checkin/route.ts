import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { mapDomainErrorToResponse } from "@/lib/http-error";
import { publishVenueEvent } from "@/lib/realtime";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId: string;
      name: string;
      roomCode: string;
      mobilityFlag?: boolean;
      qrCode?: string | null;
    };
    const c = getContainer();
    const res = await c.guestService.checkIn({
      venueId: body.venueId,
      name: body.name,
      roomCode: body.roomCode,
      mobilityFlag: body.mobilityFlag,
      qrCode: body.qrCode,
    });
    publishVenueEvent(body.venueId, "guest_checked_in", { guestId: res.guest.id });
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
