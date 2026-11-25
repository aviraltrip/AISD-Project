import { NextResponse } from "next/server";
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

export function mapDomainErrorToResponse(error: unknown): NextResponse {
  if (error instanceof ScopeViolationError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: 403 }
    );
  }
  if (
    error instanceof GuestNotFoundError ||
    error instanceof IncidentNotFoundError ||
    error instanceof VenueNotFoundError
  ) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: 404 }
    );
  }
  if (error instanceof IncidentNotActiveError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: 409 }
    );
  }
  if (
    error instanceof InvalidSignalError ||
    error instanceof InvalidHazardError ||
    error instanceof InvalidStatusTransitionError ||
    error instanceof ValidationError ||
    error instanceof ProposalRejectedError
  ) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: 400 }
    );
  }
  if (error instanceof ApprovalTimeoutError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: 408 }
    );
  }
  if (error instanceof NoSafeRouteError) {
    return NextResponse.json(
      { error: error.message, code: error.code, status: "NO_SAFE_ROUTE" },
      { status: 422 }
    );
  }
  if (error instanceof DispatchDeliveryError) {
    return NextResponse.json(
      { error: error.message, code: error.code, degradedMode: true },
      { status: 502 }
    );
  }
  if (error instanceof DomainError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: 400 }
    );
  }

  const message =
    error instanceof Error ? error.message : "Internal server error";
  return NextResponse.json(
    {
      error: message,
      code: "DATABASE_OR_INTERNAL_ERROR",
      degradedMode: true,
    },
    { status: 503 }
  );
}
