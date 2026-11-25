import { NextRequest, NextResponse } from "next/server";
import { GuestStatus } from "@/domain/types";
import { getContainer } from "@/container";
import { resolveAndAuthorize } from "@/guards/scopeGuard";
import { mapDomainErrorToResponse } from "@/transport/errorMapper";
import { extractBearerToken } from "@/transport/requestAuth";

export async function GET(req: NextRequest) {
  try {
    const venueId = req.nextUrl.searchParams.get("venueId") ?? "";
    const token = extractBearerToken(req);
    const { repos, guestService } = getContainer();

    const actor = await resolveAndAuthorize(
      token,
      { allowedRoles: ["STAFF"], venueId },
      repos
    );

    const roster = await guestService.listRoster(actor, venueId);
    return NextResponse.json({ roster });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId?: string;
      guestId?: string;
      status?: GuestStatus;
    };

    const venueId = body.venueId ?? "";
    const token = extractBearerToken(req);
    const { repos, guestService } = getContainer();

    const actor = await resolveAndAuthorize(
      token,
      { allowedRoles: ["STAFF"], venueId },
      repos
    );

    const guest = await guestService.updateStatus(actor, {
      venueId,
      guestId: body.guestId ?? "",
      status: body.status ?? "SAFE",
    });

    return NextResponse.json({ guest });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}
