import { NextResponse } from "next/server";
import { getContainer } from "@/container";

export async function GET() {
  const { repos } = getContainer();
  let dbHealthy = true;
  let dbError: string | null = null;
  try {
    await repos.venues.listAll();
  } catch (error) {
    dbHealthy = false;
    dbError = error instanceof Error ? error.message : "Database unavailable";
  }

  const providers = {
    openrouter: Boolean(process.env.OPENROUTER_API_KEY),
    assemblyai: Boolean(process.env.ASSEMBLYAI_API_KEY),
    twilio: Boolean(
      process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN
    ),
    overpass: true,
    database: dbHealthy,
  };

  const degradedMode = !dbHealthy || !providers.openrouter || !providers.twilio;

  return NextResponse.json({
    status: dbHealthy ? "ok" : "degraded",
    degradedMode,
    dbError,
    providers,
    timestamp: new Date().toISOString(),
  });
}
