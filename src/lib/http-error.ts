import { NextRequest, NextResponse } from "next/server";
import {
  ApprovalTimeoutError,
  DispatchDeliveryError,
  DomainError,
  GuestNotFoundError,
  IncidentNotActiveError,
  IncidentNotFoundError,
  InvalidHazardError,
  InvalidSignalError,
  InvalidStatusTransitionError,
  NoSafeRouteError,
  ProposalRejectedError,
  ScopeViolationError,
  ValidationError,
  VenueNotFoundError,
} from "@/domain/errors";

export function extractToken(req: NextRequest): string | null {
  const auth = req.headers.get("authorization");
  if (auth && auth.startsWith("Bearer ")) {
    return auth.slice(7).trim();
  }
  const custom = req.headers.get("x-resqroute-token");
  return custom ? custom.trim() : null;
}

/**
 * FR-12 / AFM-4: Map typed domain errors to HTTP outcomes strictly in the transport layer.
 */
export function mapDomainErrorToResponse(err: unknown): NextResponse {
  if (err instanceof ScopeViolationError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 403 });
  }
  if (
    err instanceof GuestNotFoundError ||
    err instanceof IncidentNotFoundError ||
    err instanceof VenueNotFoundError
  ) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 404 });
  }
  if (err instanceof IncidentNotActiveError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 409 });
  }
  if (
    err instanceof InvalidSignalError ||
    err instanceof InvalidHazardError ||
    err instanceof InvalidStatusTransitionError ||
    err instanceof ValidationError ||
    err instanceof ProposalRejectedError
  ) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 400 });
  }
  if (err instanceof ApprovalTimeoutError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 408 });
  }
  if (err instanceof NoSafeRouteError) {
    return NextResponse.json(
      { error: err.message, code: err.code, status: "NO_SAFE_ROUTE" },
      { status: 422 },
    );
  }
  if (err instanceof DispatchDeliveryError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 502 });
  }
  if (err instanceof DomainError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 400 });
  }
  const message = err instanceof Error ? err.message : "Internal server error";
  return NextResponse.json({ error: message, code: "INTERNAL_ERROR" }, { status: 500 });
}
