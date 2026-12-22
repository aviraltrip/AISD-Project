import crypto from "node:crypto";
import { ScopeViolationError } from "@/domain/errors";
import type { Actor, ActorRole } from "@/domain/types";

const DEFAULT_SECRET = process.env.AUTH_SECRET ?? "resqroute-dev-secret-change-in-production";

function b64UrlEncode(buf: Buffer): string {
  return buf.toString("base64url");
}

function b64UrlDecode(str: string): Buffer {
  return Buffer.from(str, "base64url");
}

function sign(encoded: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(encoded, "utf8").digest("base64url");
}

/**
 * FR-01 / FR-10 / ADR-004: Issue HMAC-SHA256 venue/incident-scoped actor token.
 */
export function issueActorToken(params: {
  role: ActorRole;
  actorId: string;
  venueId: string;
  guestId?: string | null;
  incidentId?: string | null;
  ttlMs?: number;
  nowMs?: number;
  secret?: string;
}): string {
  const nowMs = params.nowMs ?? Date.now();
  const ttlMs = params.ttlMs ?? 24 * 60 * 60 * 1000;
  const payload: Record<string, unknown> = {
    role: params.role,
    id: params.actorId,
    venueId: params.venueId,
    exp: nowMs + ttlMs,
  };
  if (params.guestId !== undefined && params.guestId !== null) {
    payload.guestId = params.guestId;
  }
  if (params.incidentId !== undefined && params.incidentId !== null) {
    payload.incidentId = params.incidentId;
  }
  const encoded = b64UrlEncode(Buffer.from(JSON.stringify(payload), "utf8"));
  const sig = sign(encoded, params.secret ?? DEFAULT_SECRET);
  return `${encoded}.${sig}`;
}

export function verifyActorToken(
  token: string | null | undefined,
  options?: { nowMs?: number; secret?: string },
): Actor {
  if (!token || typeof token !== "string" || token.trim().length === 0) {
    throw new ScopeViolationError("Missing authentication token");
  }
  const parts = token.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new ScopeViolationError("Malformed authentication token");
  }
  const [encoded, providedSig] = parts;
  const expectedSig = sign(encoded, options?.secret ?? DEFAULT_SECRET);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new ScopeViolationError("Invalid authentication token signature");
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(b64UrlDecode(encoded).toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new ScopeViolationError("Corrupted authentication token payload");
  }

  if (
    typeof parsed.role !== "string" ||
    typeof parsed.id !== "string" ||
    typeof parsed.venueId !== "string" ||
    typeof parsed.exp !== "number"
  ) {
    throw new ScopeViolationError("Incomplete authentication token payload");
  }

  const nowMs = options?.nowMs ?? Date.now();
  if (nowMs >= parsed.exp) {
    throw new ScopeViolationError("Authentication token has expired");
  }

  return {
    role: parsed.role as ActorRole,
    id: parsed.id,
    venueId: parsed.venueId,
    guestId: (parsed.guestId as string | undefined) ?? null,
    incidentId: (parsed.incidentId as string | undefined) ?? null,
    expiresAt: new Date(parsed.exp),
  };
}
