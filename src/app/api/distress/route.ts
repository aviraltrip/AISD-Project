import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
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
    const signals = await c.triageService.listSignals(actor, venueId);
    return NextResponse.json({ signals });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      venueId: string;
      guestId: string;
      type: string;
      rawText?: string | null;
      audioRef?: string | null;
      audioDurationSec?: number | null;
    };
    const idempotencyKey = req.headers.get("idempotency-key");
    const c = getContainer();
    const actor = await resolveAndAuthorize({
      token: extractToken(req),
      allowedRoles: ["GUEST", "STAFF", "SYSTEM"],
      venueId: body.venueId,
      repos: c.repos,
      guestId: body.guestId,
    });

    const { signal, created } = await c.triageService.submitDistress({
      actor,
      venueId: body.venueId,
      guestId: body.guestId,
      type: body.type,
      rawText: body.rawText,
      audioRef: body.audioRef,
      audioDurationSec: body.audioDurationSec,
      idempotencyKey,
    });

    if (created) {
      publishVenueEvent(body.venueId, "signal_persisted", { signalId: signal.id });
      // Enrich after persist-first commit; if provider fails, signal remains safely stored
      void c.triageService.enrichSignal(body.venueId, signal.id).then((res) => {
        publishVenueEvent(body.venueId, "signal_triaged", {
          signalId: res.signal.id,
          triageStatus: res.signal.triageStatus,
        });
      });
    }

    return NextResponse.json({ signal, created }, { status: created ? 201 : 200 });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
