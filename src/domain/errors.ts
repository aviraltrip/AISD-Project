/**
 * FR-12 / ADR-003: Canonical typed domain errors.
 * Services throw these typed errors; only the Transport layer maps them to HTTP codes.
 */
export class DomainError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

export class InvalidSignalError extends DomainError {
  constructor(message: string) {
    super("INVALID_SIGNAL", message);
  }
}

export class IncidentNotActiveError extends DomainError {
  constructor(message = "Incident is not active") {
    super("INCIDENT_NOT_ACTIVE", message);
  }
}

export class ScopeViolationError extends DomainError {
  constructor(message = "Access denied: scope violation") {
    super("SCOPE_VIOLATION", message);
  }
}

export class NoSafeRouteError extends DomainError {
  constructor(message = "No safe evacuation route available") {
    super("NO_SAFE_ROUTE", message);
  }
}

export class DispatchDeliveryError extends DomainError {
  constructor(message: string) {
    super("DISPATCH_DELIVERY_FAILED", message);
  }
}

export class ProposalRejectedError extends DomainError {
  constructor(message: string) {
    super("PROPOSAL_REJECTED", message);
  }
}

export class ApprovalTimeoutError extends DomainError {
  constructor(message = "Proposal approval timed out") {
    super("APPROVAL_TIMEOUT", message);
  }
}

export class InvalidHazardError extends DomainError {
  constructor(message: string) {
    super("INVALID_HAZARD", message);
  }
}

export class InvalidStatusTransitionError extends DomainError {
  constructor(message: string) {
    super("INVALID_STATUS_TRANSITION", message);
  }
}

export class GuestNotFoundError extends DomainError {
  constructor(message = "Guest not found") {
    super("GUEST_NOT_FOUND", message);
  }
}

export class IncidentNotFoundError extends DomainError {
  constructor(message = "Incident not found") {
    super("INCIDENT_NOT_FOUND", message);
  }
}

export class VenueNotFoundError extends DomainError {
  constructor(message = "Venue not found") {
    super("VENUE_NOT_FOUND", message);
  }
}

export class ValidationError extends DomainError {
  constructor(message: string) {
    super("VALIDATION_ERROR", message);
  }
}
