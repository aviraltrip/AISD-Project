import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { resolveAndAuthorize } from "@/guards/scopeGuard";
import { mapDomainErrorToResponse } from "@/transport/errorMapper";
import { extractBearerToken } from "@/transport/requestAuth";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId?: string;
      guestId?: string;
      type?: string;
      rawText?: string;
      audioRef?: string;
      audioDurationSec?: number;
      audioByteLength?: number;
    };

    const venueId = body.venueId ?? "";
    const guestId = body.guestId ?? "";
    const token = extractBearerToken(req);
    const idempotencyKey = req.headers.get("idempotency-key");
    const { repos, incidentService, triageService } = getContainer();

    const actor = await resolveAndAuthorize(
      token,
      {
        allowedRoles: ["GUEST", "STAFF"],
        venueId,
        guestId,
      },
      repos
    );

    const result = await incidentService.submitDistressSignal(actor, {
      venueId,
      guestId,
      type: body.type ?? "",
      rawText: body.rawText ?? null,
      audioRef: body.audioRef ?? null,
      audioDurationSec: body.audioDurationSec ?? null,
      audioByteLength: body.audioByteLength ?? null,
      idempotencyKey,
    });

    if (result.created) {
      void triageService.enrichSignal(venueId, result.signal.id).catch(() => {});
    }

    return NextResponse.json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}
