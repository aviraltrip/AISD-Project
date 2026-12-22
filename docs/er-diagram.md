# ResQRoute v2.0 — ER Diagram & PostgreSQL Schema Mapping

This ER diagram matches the approved 13-table schema in `prisma/schema.prisma` and `prisma/migrations/0001_init/migration.sql`.

```mermaid
erDiagram
    venues ||--o{ graph_nodes : "has"
    venues ||--o{ graph_edges : "has"
    venues ||--o{ venue_policies : "configures"
    venues ||--o{ guests : "hosts"
    venues ||--o{ incidents : "has"
    venues ||--o{ distress_signals : "receives"
    venues ||--o{ hazards : "tracks"
    venues ||--o{ route_plans : "computes"
    venues ||--o{ dispatch_orders : "issues"
    venues ||--o{ agent_runs : "logs"
    venues ||--o{ proposals : "stores"
    venues ||--o{ incident_events : "audits"

    graph_nodes ||--o{ graph_edges : "from_node_id"
    graph_nodes ||--o{ graph_edges : "to_node_id"

    guests ||--o{ distress_signals : "submits"
    guests ||--o{ route_plans : "assigned_to"

    incidents ||--o{ distress_signals : "associated_with"
    incidents ||--o{ hazards : "scopes"
    incidents ||--o{ route_plans : "versions"
    incidents ||--o{ dispatch_orders : "triggers"
    incidents ||--o{ agent_runs : "executes"
    incidents ||--o{ proposals : "receives"
    incidents ||--o{ incident_events : "audited_by"

    agent_runs ||--o{ proposals : "produces"
```

## Table-by-Table Mapping

| Entity | Table | Primary Key | Unique / Partial Constraints & Triggers |
|---|---|---|---|
| Venue | `venues` | `id` | — |
| VenuePolicy | `venue_policies` | `id` | `UNIQUE(venue_id, category)` |
| GraphNode | `graph_nodes` | `id` | `UNIQUE(venue_id, code)`, `CHECK(node_type IN (...))` |
| GraphEdge | `graph_edges` | `id` | `CHECK(edge_type IN (...))`, `CHECK(cost_meters >= 0)` |
| Guest | `guests` | `id` | `UNIQUE(venue_id, qr_code)`, `CHECK(status IN (...))` |
| Incident | `incidents` | `id` | Partial Unique Index `one_active_incident_per_venue` (`WHERE status = 'ACTIVE'`) |
| DistressSignal | `distress_signals` | `id` | `UNIQUE(venue_id, idempotency_key)`, `CHECK(triage_status IN (...))` |
| Hazard | `hazards` | `id` | `CHECK(target_type IN ('NODE','EDGE'))` |
| RoutePlan | `route_plans` | `id` | `UNIQUE(incident_id, guest_id, version)`, `CHECK(status IN ('SAFE','NO_SAFE_ROUTE'))` |
| DispatchOrder | `dispatch_orders` | `id` | `UNIQUE(dispatch_key)`, `CHECK(status IN ('QUEUED','SENT','ACKED','FAILED'))` |
| AgentRun | `agent_runs` | `id` | `FK venue_id`, `FK incident_id` (nullable) |
| Proposal | `proposals` | `id` | `FK agent_run_id`, `CHECK(proposal_type IN (...))`, `CHECK(status IN (...))` |
| IncidentEvent | `incident_events` | `id` | `seq BIGINT GENERATED ALWAYS AS IDENTITY`, Trigger `trg_prevent_incident_events_update` (forbids UPDATE/DELETE) |
