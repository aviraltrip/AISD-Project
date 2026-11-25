from __future__ import annotations

from alembic import op

revision = "0001_init"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS one_active_incident_per_venue
          ON incidents (venue_id)
          WHERE status = 'ACTIVE';
        """
    )
    op.execute(
        """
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
        """
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS trg_prevent_incident_events_update ON incident_events;")
    op.execute("DROP FUNCTION IF EXISTS prevent_incident_events_mutation();")
    op.execute("DROP INDEX IF EXISTS one_active_incident_per_venue;")
