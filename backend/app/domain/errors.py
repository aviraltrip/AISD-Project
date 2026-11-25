from __future__ import annotations


class DomainError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class InvalidSignalError(DomainError):
    def __init__(self, message: str) -> None:
        super().__init__("INVALID_SIGNAL", message)


class IncidentNotActiveError(DomainError):
    def __init__(self, message: str = "Incident is not active") -> None:
        super().__init__("INCIDENT_NOT_ACTIVE", message)


class ScopeViolationError(DomainError):
    def __init__(self, message: str = "Access denied: scope violation") -> None:
        super().__init__("SCOPE_VIOLATION", message)


class NoSafeRouteError(DomainError):
    def __init__(self, message: str = "No safe evacuation route available") -> None:
        super().__init__("NO_SAFE_ROUTE", message)


class DispatchDeliveryError(DomainError):
    def __init__(self, message: str) -> None:
        super().__init__("DISPATCH_DELIVERY_FAILED", message)


class ProposalRejectedError(DomainError):
    def __init__(self, message: str) -> None:
        super().__init__("PROPOSAL_REJECTED", message)


class ApprovalTimeoutError(DomainError):
    def __init__(self, message: str = "Proposal approval timed out") -> None:
        super().__init__("APPROVAL_TIMEOUT", message)


class InvalidHazardError(DomainError):
    def __init__(self, message: str) -> None:
        super().__init__("INVALID_HAZARD", message)


class InvalidStatusTransitionError(DomainError):
    def __init__(self, message: str) -> None:
        super().__init__("INVALID_STATUS_TRANSITION", message)


class GuestNotFoundError(DomainError):
    def __init__(self, message: str = "Guest not found") -> None:
        super().__init__("GUEST_NOT_FOUND", message)


class IncidentNotFoundError(DomainError):
    def __init__(self, message: str = "Incident not found") -> None:
        super().__init__("INCIDENT_NOT_FOUND", message)


class VenueNotFoundError(DomainError):
    def __init__(self, message: str = "Venue not found") -> None:
        super().__init__("VENUE_NOT_FOUND", message)


class ValidationError(DomainError):
    def __init__(self, message: str) -> None:
        super().__init__("VALIDATION_ERROR", message)
