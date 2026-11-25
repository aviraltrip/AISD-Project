import crypto from "crypto";
import { ScopeViolationError } from "@/domain/errors";
import { Actor, ActorRole } from "@/domain/types";

export interface TokenPayload {
  role: ActorRole;
  id: string;
  venueId: string;
  guestId?: string;
  incidentId?: string;
  exp: number;
}

function getSecret(): string {
  return process.env.AUTH_SECRET ?? "resqroute-dev-secret-change-in-production";
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

function sign(data: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(data).digest("base64url");
}

export function issueActorToken(
  payload: Omit<TokenPayload, "exp">,
  ttlMs = 24 * 60 * 60 * 1000,
  nowMs = Date.now(),
  secret = getSecret()
): string {
  const fullPayload: TokenPayload = {
    ...payload,
    exp: nowMs + ttlMs,
  };
  const encoded = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = sign(encoded, secret);
  return `${encoded}.${signature}`;
}

export function verifyActorToken(
  token: string | null | undefined,
  nowMs = Date.now(),
  secret = getSecret()
): Actor {
  if (!token || typeof token !== "string" || token.trim().length === 0) {
    throw new ScopeViolationError("Missing authentication token");
  }

  const parts = token.trim().split(".");
  if (parts.length !== 2) {
    throw new ScopeViolationError("Malformed authentication token");
  }

  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) {
    throw new ScopeViolationError("Malformed authentication token");
  }

  const expectedSig = sign(encoded, secret);
  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    throw new ScopeViolationError("Invalid authentication token signature");
  }

  let parsed: TokenPayload;
  try {
    parsed = JSON.parse(base64UrlDecode(encoded)) as TokenPayload;
  } catch {
    throw new ScopeViolationError("Corrupted authentication token payload");
  }

  if (
    !parsed ||
    typeof parsed.role !== "string" ||
    typeof parsed.id !== "string" ||
    typeof parsed.venueId !== "string" ||
    typeof parsed.exp !== "number"
  ) {
    throw new ScopeViolationError("Incomplete authentication token payload");
  }

  if (nowMs >= parsed.exp) {
    throw new ScopeViolationError("Authentication token has expired");
  }

  return {
    role: parsed.role,
    id: parsed.id,
    venueId: parsed.venueId,
    guestId: parsed.guestId,
    incidentId: parsed.incidentId,
    expiresAt: new Date(parsed.exp),
  };
}
