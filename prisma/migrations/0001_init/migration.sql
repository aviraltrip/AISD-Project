-- ResQRoute v2.0 Initial PostgreSQL Migration (13-Table ER Schema + Constraints + Triggers)

CREATE TABLE IF NOT EXISTS "venues" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "venue_type" TEXT NOT NULL DEFAULT 'HOTEL',
  "auto_approve_proposals" BOOLEAN NOT NULL DEFAULT false,
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "graph_nodes" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "venue_id" TEXT NOT NULL REFERENCES "venues"("id"),
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "floor" INTEGER NOT NULL DEFAULT 1,
  "node_type" TEXT NOT NULL CHECK ("node_type" IN ('ROOM', 'CORRIDOR', 'STAIRS', 'ELEVATOR', 'EXIT')),
  "is_exit" BOOLEAN NOT NULL DEFAULT false,
  "blocked" BOOLEAN NOT NULL DEFAULT false,
  "x" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
  "y" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
  CONSTRAINT "uq_graph_nodes_venue_code" UNIQUE ("venue_id", "code")
);
CREATE INDEX IF NOT EXISTS "ix_graph_nodes_venue" ON "graph_nodes"("venue_id");

CREATE TABLE IF NOT EXISTS "graph_edges" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "venue_id" TEXT NOT NULL REFERENCES "venues"("id"),
  "from_node_id" TEXT NOT NULL REFERENCES "graph_nodes"("id"),
  "to_node_id" TEXT NOT NULL REFERENCES "graph_nodes"("id"),
  "edge_type" TEXT NOT NULL CHECK ("edge_type" IN ('DOOR', 'CORRIDOR', 'STAIRS', 'ELEVATOR')),
  "cost_meters" DOUBLE PRECISION NOT NULL CHECK ("cost_meters" >= 0),
  "bidirectional" BOOLEAN NOT NULL DEFAULT true,
  "blocked" BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS "ix_graph_edges_venue" ON "graph_edges"("venue_id");

CREATE TABLE IF NOT EXISTS "venue_policies" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "venue_id" TEXT NOT NULL REFERENCES "venues"("id"),
  "category" TEXT NOT NULL,
  "dispatch_threshold" INTEGER NOT NULL DEFAULT 4,
  "responder_types" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "responder_contacts" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "channels" JSONB NOT NULL DEFAULT '["SMS"]'::jsonb,
  CONSTRAINT "uq_venue_policies_venue_cat" UNIQUE ("venue_id", "category")
);

CREATE TABLE IF NOT EXISTS "guests" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "venue_id" TEXT NOT NULL REFERENCES "venues"("id"),
  "qr_code" TEXT,
  "name" TEXT NOT NULL,
  "room_code" TEXT NOT NULL,
  "floor" INTEGER NOT NULL DEFAULT 1,
  "mobility_flag" BOOLEAN NOT NULL DEFAULT false,
  "status" TEXT NOT NULL DEFAULT 'CHECKED_IN' CHECK ("status" IN ('CHECKED_IN', 'NEEDS_HELP', 'EVACUATING', 'SAFE', 'REMOVED')),
  "checked_in_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "uq_guests_venue_qr" UNIQUE ("venue_id", "qr_code")
);
CREATE INDEX IF NOT EXISTS "ix_guests_venue" ON "guests"("venue_id");

CREATE TABLE IF NOT EXISTS "incidents" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "venue_id" TEXT NOT NULL REFERENCES "venues"("id"),
  "type" TEXT NOT NULL CHECK ("type" IN ('FIRE', 'MEDICAL', 'SECURITY', 'GENERAL')),
  "status" TEXT NOT NULL DEFAULT 'ACTIVE' CHECK ("status" IN ('ACTIVE', 'CLOSED')),
  "severity" INTEGER NOT NULL CHECK ("severity" BETWEEN 1 AND 5),
  "raised_by" TEXT NOT NULL,
  "route_version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closed_at" TIMESTAMPTZ(6)
);
CREATE INDEX IF NOT EXISTS "ix_incidents_venue_status" ON "incidents"("venue_id", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "one_active_incident_per_venue" ON "incidents"("venue_id") WHERE "status" = 'ACTIVE';

CREATE TABLE IF NOT EXISTS "distress_signals" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "venue_id" TEXT NOT NULL REFERENCES "venues"("id"),
  "incident_id" TEXT REFERENCES "incidents"("id"),
  "guest_id" TEXT NOT NULL REFERENCES "guests"("id"),
  "type" TEXT NOT NULL CHECK ("type" IN ('SOS', 'TEXT', 'VOICE')),
  "raw_text" TEXT,
  "audio_ref" TEXT,
  "audio_duration_sec" DOUBLE PRECISION,
  "transcript" TEXT,
  "language" TEXT NOT NULL DEFAULT 'EN',
  "triage_status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("triage_status" IN ('PENDING', 'ENRICHED', 'FALLBACK')),
  "severity" INTEGER NOT NULL CHECK ("severity" BETWEEN 1 AND 5),
  "provisional_severity" INTEGER NOT NULL CHECK ("provisional_severity" BETWEEN 1 AND 5),
  "category" TEXT NOT NULL,
  "provisional_category" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "triaged_at" TIMESTAMPTZ(6),
  CONSTRAINT "uq_signals_venue_idemp" UNIQUE ("venue_id", "idempotency_key")
);
CREATE INDEX IF NOT EXISTS "ix_signals_venue_triage_created" ON "distress_signals"("venue_id", "triage_status", "created_at");

CREATE TABLE IF NOT EXISTS "hazards" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "venue_id" TEXT NOT NULL REFERENCES "venues"("id"),
  "incident_id" TEXT NOT NULL REFERENCES "incidents"("id"),
  "target_type" TEXT NOT NULL CHECK ("target_type" IN ('NODE', 'EDGE')),
  "target_id" TEXT NOT NULL,
  "hazard_type" TEXT NOT NULL,
  "description" TEXT,
  "starts_at" TIMESTAMPTZ(6) NOT NULL,
  "ends_at" TIMESTAMPTZ(6),
  "cleared_at" TIMESTAMPTZ(6),
  "created_by" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "ix_hazards_venue_incident" ON "hazards"("venue_id", "incident_id");

CREATE TABLE IF NOT EXISTS "route_plans" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "venue_id" TEXT NOT NULL REFERENCES "venues"("id"),
  "incident_id" TEXT NOT NULL REFERENCES "incidents"("id"),
  "guest_id" TEXT NOT NULL REFERENCES "guests"("id"),
  "version" INTEGER NOT NULL,
  "path_json" JSONB NOT NULL,
  "total_cost" DOUBLE PRECISION,
  "status" TEXT NOT NULL CHECK ("status" IN ('SAFE', 'NO_SAFE_ROUTE')),
  "computed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "uq_route_inc_guest_ver" UNIQUE ("incident_id", "guest_id", "version")
);
CREATE INDEX IF NOT EXISTS "ix_route_venue_inc_guest" ON "route_plans"("venue_id", "incident_id", "guest_id");

CREATE TABLE IF NOT EXISTS "dispatch_orders" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "venue_id" TEXT NOT NULL REFERENCES "venues"("id"),
  "incident_id" TEXT NOT NULL REFERENCES "incidents"("id"),
  "responder_type" TEXT NOT NULL,
  "channel" TEXT NOT NULL DEFAULT 'SMS',
  "contact" TEXT NOT NULL,
  "dispatch_key" TEXT NOT NULL UNIQUE,
  "status" TEXT NOT NULL DEFAULT 'QUEUED' CHECK ("status" IN ('QUEUED', 'SENT', 'ACKED', 'FAILED')),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "last_error" TEXT,
  "acked_by" TEXT,
  "acked_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "ix_dispatch_venue_incident" ON "dispatch_orders"("venue_id", "incident_id");

CREATE TABLE IF NOT EXISTS "agent_runs" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "venue_id" TEXT NOT NULL REFERENCES "venues"("id"),
  "incident_id" TEXT REFERENCES "incidents"("id"),
  "graph_name" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "prompt_version" TEXT NOT NULL,
  "inputs_json" JSONB NOT NULL,
  "outputs_json" JSONB,
  "approval_outcome" TEXT,
  "error" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completed_at" TIMESTAMPTZ(6)
);
CREATE INDEX IF NOT EXISTS "ix_agent_runs_venue_inc" ON "agent_runs"("venue_id", "incident_id");

CREATE TABLE IF NOT EXISTS "proposals" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "venue_id" TEXT NOT NULL REFERENCES "venues"("id"),
  "incident_id" TEXT NOT NULL REFERENCES "incidents"("id"),
  "agent_run_id" TEXT NOT NULL REFERENCES "agent_runs"("id"),
  "proposal_type" TEXT NOT NULL CHECK ("proposal_type" IN ('HAZARD', 'DISPATCH')),
  "payload_json" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED')),
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "decided_by" TEXT,
  "decision_reason" TEXT,
  "decided_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "ix_proposals_venue_inc_status" ON "proposals"("venue_id", "incident_id", "status");

CREATE TABLE IF NOT EXISTS "incident_events" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "venue_id" TEXT NOT NULL REFERENCES "venues"("id"),
  "incident_id" TEXT REFERENCES "incidents"("id"),
  "seq" BIGSERIAL NOT NULL,
  "event_type" TEXT NOT NULL,
  "actor_type" TEXT NOT NULL,
  "actor_id" TEXT NOT NULL,
  "payload_json" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "ix_events_venue_inc_created" ON "incident_events"("venue_id", "incident_id", "created_at");

CREATE OR REPLACE FUNCTION prevent_incident_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'incident_events is append-only; UPDATE and DELETE are forbidden';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_incident_events_update ON "incident_events";
CREATE TRIGGER trg_prevent_incident_events_update
  BEFORE UPDATE OR DELETE ON "incident_events"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_incident_events_mutation();
