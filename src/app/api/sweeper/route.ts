import { NextResponse } from "next/server";
import { getContainer } from "@/container";
import { mapDomainErrorToResponse } from "@/lib/http-error";

export async function POST() {
  try {
    const c = getContainer();
    const processed = await c.triageService.sweepStalePending();
    return NextResponse.json({ processed, timestamp: new Date().toISOString() });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}
