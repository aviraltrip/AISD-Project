from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class VenueModel(Base):
    __tablename__ = "venues"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    venue_type: Mapped[str] = mapped_column(String, default="HOTEL")
    auto_approve_proposals: Mapped[bool] = mapped_column(Boolean, default=False)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class GraphNodeModel(Base):
    __tablename__ = "graph_nodes"
    __table_args__ = (
        UniqueConstraint("venue_id", "code", name="uq_graph_nodes_venue_code"),
        Index("ix_graph_nodes_venue", "venue_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str] = mapped_column(String, ForeignKey("venues.id"), nullable=False)
    code: Mapped[str] = mapped_column(String, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    floor: Mapped[int] = mapped_column(Integer, default=1)
    node_type: Mapped[str] = mapped_column(String, nullable=False)
    is_exit: Mapped[bool] = mapped_column(Boolean, default=False)
    blocked: Mapped[bool] = mapped_column(Boolean, default=False)
    x: Mapped[float] = mapped_column(Float, default=0.0)
    y: Mapped[float] = mapped_column(Float, default=0.0)


class GraphEdgeModel(Base):
    __tablename__ = "graph_edges"
    __table_args__ = (Index("ix_graph_edges_venue", "venue_id"),)

    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str] = mapped_column(String, ForeignKey("venues.id"), nullable=False)
    from_node_id: Mapped[str] = mapped_column(
        String, ForeignKey("graph_nodes.id"), nullable=False
    )
    to_node_id: Mapped[str] = mapped_column(String, ForeignKey("graph_nodes.id"), nullable=False)
    edge_type: Mapped[str] = mapped_column(String, nullable=False)
    cost_meters: Mapped[float] = mapped_column(Float, nullable=False)
    bidirectional: Mapped[bool] = mapped_column(Boolean, default=True)
    blocked: Mapped[bool] = mapped_column(Boolean, default=False)


class VenuePolicyModel(Base):
    __tablename__ = "venue_policies"
    __table_args__ = (
        UniqueConstraint("venue_id", "category", name="uq_venue_policies_venue_cat"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str] = mapped_column(String, ForeignKey("venues.id"), nullable=False)
    category: Mapped[str] = mapped_column(String, nullable=False)
    dispatch_threshold: Mapped[int] = mapped_column(Integer, default=4)
    responder_types: Mapped[list[str]] = mapped_column(JSON, default=list)
    responder_contacts: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)
    channels: Mapped[list[str]] = mapped_column(JSON, default=lambda: ["SMS"])


class GuestModel(Base):
    __tablename__ = "guests"
    __table_args__ = (
        UniqueConstraint("venue_id", "qr_code", name="uq_guests_venue_qr"),
        Index("ix_guests_venue", "venue_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str] = mapped_column(String, ForeignKey("venues.id"), nullable=False)
    qr_code: Mapped[str | None] = mapped_column(String, nullable=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    room_code: Mapped[str] = mapped_column(String, nullable=False)
    floor: Mapped[int] = mapped_column(Integer, default=1)
    mobility_flag: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String, default="CHECKED_IN")
    checked_in_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )


class IncidentModel(Base):
    __tablename__ = "incidents"
    __table_args__ = (Index("ix_incidents_venue_status", "venue_id", "status"),)

    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str] = mapped_column(String, ForeignKey("venues.id"), nullable=False)
    type: Mapped[str] = mapped_column(String, nullable=False)
    status: Mapped[str] = mapped_column(String, default="ACTIVE")
    severity: Mapped[int] = mapped_column(Integer, nullable=False)
    raised_by: Mapped[str] = mapped_column(String, nullable=False)
    route_version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class DistressSignalModel(Base):
    __tablename__ = "distress_signals"
    __table_args__ = (
        UniqueConstraint("venue_id", "idempotency_key", name="uq_signals_venue_idemp"),
        Index("ix_signals_venue_triage_created", "venue_id", "triage_status", "created_at"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str] = mapped_column(String, ForeignKey("venues.id"), nullable=False)
    incident_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("incidents.id"), nullable=True
    )
    guest_id: Mapped[str] = mapped_column(String, ForeignKey("guests.id"), nullable=False)
    type: Mapped[str] = mapped_column(String, nullable=False)
    raw_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    audio_ref: Mapped[str | None] = mapped_column(String, nullable=True)
    audio_duration_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    transcript: Mapped[str | None] = mapped_column(Text, nullable=True)
    language: Mapped[str] = mapped_column(String, default="EN")
    triage_status: Mapped[str] = mapped_column(String, default="PENDING")
    severity: Mapped[int] = mapped_column(Integer, nullable=False)
    provisional_severity: Mapped[int] = mapped_column(Integer, nullable=False)
    category: Mapped[str] = mapped_column(String, nullable=False)
    provisional_category: Mapped[str] = mapped_column(String, nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    triaged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class HazardModel(Base):
    __tablename__ = "hazards"
    __table_args__ = (Index("ix_hazards_venue_incident", "venue_id", "incident_id"),)

    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str] = mapped_column(String, ForeignKey("venues.id"), nullable=False)
    incident_id: Mapped[str] = mapped_column(String, ForeignKey("incidents.id"), nullable=False)
    target_type: Mapped[str] = mapped_column(String, nullable=False)
    target_id: Mapped[str] = mapped_column(String, nullable=False)
    hazard_type: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cleared_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class RoutePlanModel(Base):
    __tablename__ = "route_plans"
    __table_args__ = (
        UniqueConstraint("incident_id", "guest_id", "version", name="uq_route_inc_guest_ver"),
        Index("ix_route_venue_inc_guest", "venue_id", "incident_id", "guest_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str] = mapped_column(String, ForeignKey("venues.id"), nullable=False)
    incident_id: Mapped[str] = mapped_column(String, ForeignKey("incidents.id"), nullable=False)
    guest_id: Mapped[str] = mapped_column(String, ForeignKey("guests.id"), nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    path_json: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    total_cost: Mapped[float | None] = mapped_column(Float, nullable=True)
    status: Mapped[str] = mapped_column(String, nullable=False)
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class DispatchOrderModel(Base):
    __tablename__ = "dispatch_orders"
    __table_args__ = (Index("ix_dispatch_venue_incident", "venue_id", "incident_id"),)

    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str] = mapped_column(String, ForeignKey("venues.id"), nullable=False)
    incident_id: Mapped[str] = mapped_column(String, ForeignKey("incidents.id"), nullable=False)
    responder_type: Mapped[str] = mapped_column(String, nullable=False)
    channel: Mapped[str] = mapped_column(String, default="SMS")
    contact: Mapped[str] = mapped_column(String, nullable=False)
    dispatch_key: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    status: Mapped[str] = mapped_column(String, default="QUEUED")
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    acked_by: Mapped[str | None] = mapped_column(String, nullable=True)
    acked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )


class AgentRunModel(Base):
    __tablename__ = "agent_runs"
    __table_args__ = (Index("ix_agent_runs_venue_inc", "venue_id", "incident_id"),)

    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str] = mapped_column(String, ForeignKey("venues.id"), nullable=False)
    incident_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("incidents.id"), nullable=True
    )
    graph_name: Mapped[str] = mapped_column(String, nullable=False)
    model: Mapped[str] = mapped_column(String, nullable=False)
    prompt_version: Mapped[str] = mapped_column(String, nullable=False)
    inputs_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    outputs_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    approval_outcome: Mapped[str | None] = mapped_column(String, nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ProposalModel(Base):
    __tablename__ = "proposals"
    __table_args__ = (Index("ix_proposals_venue_inc_status", "venue_id", "incident_id", "status"),)

    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str] = mapped_column(String, ForeignKey("venues.id"), nullable=False)
    incident_id: Mapped[str] = mapped_column(String, ForeignKey("incidents.id"), nullable=False)
    agent_run_id: Mapped[str] = mapped_column(
        String, ForeignKey("agent_runs.id"), nullable=False
    )
    proposal_type: Mapped[str] = mapped_column(String, nullable=False)
    payload_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    status: Mapped[str] = mapped_column(String, default="PENDING")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    decided_by: Mapped[str | None] = mapped_column(String, nullable=True)
    decision_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class IncidentEventModel(Base):
    __tablename__ = "incident_events"
    __table_args__ = (Index("ix_events_venue_inc_created", "venue_id", "incident_id", "created_at"),)

    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str] = mapped_column(String, ForeignKey("venues.id"), nullable=False)
    incident_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("incidents.id"), nullable=True
    )
    seq: Mapped[int] = mapped_column(BigInteger, autoincrement=True, nullable=False, default=0)
    event_type: Mapped[str] = mapped_column(String, nullable=False)
    actor_type: Mapped[str] = mapped_column(String, nullable=False)
    actor_id: Mapped[str] = mapped_column(String, nullable=False)
    payload_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
