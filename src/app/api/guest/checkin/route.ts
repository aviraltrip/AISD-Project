import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { mapDomainErrorToResponse } from "@/transport/errorMapper";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId?: string;
      name?: string;
      roomCode?: string;
      mobilityFlag?: boolean;
      qrCode?: string;
    };

    const { guestService } = getContainer();
    const result = await guestService.checkIn({
      venueId: body.venueId ?? "",
      name: body.name ?? "",
      roomCode: body.roomCode ?? "",
      mobilityFlag: Boolean(body.mobilityFlag),
      qrCode: body.qrCode ?? null,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}
