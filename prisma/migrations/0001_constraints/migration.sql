-- Partial unique index: strictly one ACTIVE incident per venue (ADR-004, FR-04)
CREATE UNIQUE INDEX IF NOT EXISTS one_active_incident_per_venue
  ON incidents (venue_id)
  WHERE status = 'ACTIVE';

-- Append-only enforcement on incident_events (ADR-004, FR-11, RR-141)
CREATE OR REPLACE FUNCTION prevent_incident_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'incident_events is append-only; UPDATE and DELETE are forbidden';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_incident_events_update ON incident_events;
CREATE TRIGGER trg_prevent_incident_events_update
  BEFORE UPDATE OR DELETE ON incident_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_incident_events_mutation();
