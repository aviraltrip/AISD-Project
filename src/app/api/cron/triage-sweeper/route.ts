import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/container";
import { mapDomainErrorToResponse } from "@/transport/errorMapper";

export async function POST(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret) {
      const provided = req.headers.get("authorization");
      if (provided !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    const { triageService } = getContainer();
    const outcomes = await triageService.sweepStalePending();
    return NextResponse.json({
      processed: outcomes.length,
      outcomes: outcomes.map((o) => ({
        signalId: o.signal.id,
        triageStatus: o.signal.triageStatus,
        degradedMode: o.degradedMode,
      })),
    });
  } catch (error) {
    return mapDomainErrorToResponse(error);
  }
}
