import { NextResponse } from "next/server";
import { getContainer } from "@/container";

export async function GET() {
  const c = getContainer();
  let dbHealthy = true;
  let dbError: string | null = null;
  try {
    await c.repos.venues.listAll();
  } catch (err) {
    dbHealthy = false;
    dbError = err instanceof Error ? err.message : "Database unavailable";
  }

  const providers = {
    openrouter: Boolean(process.env.OPENROUTER_API_KEY),
    assemblyai: Boolean(process.env.ASSEMBLYAI_API_KEY),
    twilio: Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN),
    overpass: true,
    database: dbHealthy,
  };
  const degradedMode = !dbHealthy || !providers.openrouter || !providers.twilio;

  return NextResponse.json({
    status: dbHealthy ? "ok" : "degraded",
    degradedMode,
    deterministicReady: dbHealthy,
    dbError,
    providers,
    timestamp: new Date().toISOString(),
  });
}
