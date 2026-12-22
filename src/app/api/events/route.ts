import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { resolveAndAuthorize } from "@/guards";
import { extractToken, mapDomainErrorToResponse } from "@/lib/http-error";
import { subscribeVenueEvents } from "@/lib/realtime";

export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("mode");
  const venueId = req.nextUrl.searchParams.get("venueId") ?? "";

  if (mode === "stream") {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        const unsub = subscribeVenueEvents(venueId, (msg) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(msg)}\n\n`));
        });
        req.signal.addEventListener("abort", () => {
          unsub();
          controller.close();
        });
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  }

  try {
    const incidentId = req.nextUrl.searchParams.get("incidentId");
    const c = getContainer();
    await resolveAndAuthorize({
      token: extractToken(req),
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId,
      repos: c.repos,
      incidentId,
    });
    const events = await c.repos.audit.listByIncident(venueId, incidentId);
    return NextResponse.json({ events });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
