import { NextRequest } from "next/server";

export function extractBearerToken(req: NextRequest): string | null {
  const auth = req.headers.get("authorization");
  if (auth && auth.startsWith("Bearer ")) {
    return auth.slice(7).trim();
  }
  const custom = req.headers.get("x-resqroute-token");
  return custom ? custom.trim() : null;
}
