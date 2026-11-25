export type IncidentType = "FIRE" | "MEDICAL" | "SECURITY" | "GENERAL";
export type GuestStatus = "CHECKED_IN" | "NEEDS_HELP" | "EVACUATING" | "SAFE" | "REMOVED";

export interface Venue {
  id: string;
  name: string;
  venue_type: string;
  auto_approve_proposals: boolean;
}

export interface GraphNode {
  id: string;
  venue_id: string;
  code: string;
  name: string;
  floor: number;
  node_type: "ROOM" | "CORRIDOR" | "STAIRS" | "ELEVATOR" | "EXIT";
  is_exit: boolean;
  blocked: boolean;
  x?: number;
  y?: number;
}

export interface GraphEdge {
  id: string;
  venue_id: string;
  from_node_id: string;
  to_node_id: string;
  edge_type: "DOOR" | "CORRIDOR" | "STAIRS" | "ELEVATOR";
  cost_meters: number;
  bidirectional: boolean;
  blocked: boolean;
}

export interface Guest {
  id: string;
  venue_id: string;
  name: string;
  room_code: string;
  floor: number;
  mobility_flag: boolean;
  status: GuestStatus;
}

export interface Incident {
  id: string;
  venue_id: string;
  type: IncidentType;
  status: "ACTIVE" | "CLOSED";
  severity: number;
  route_version: number;
}

export interface DistressSignal {
  id: string;
  venue_id: string;
  guest_id: string;
  type: "SOS" | "TEXT" | "VOICE";
  raw_text?: string | null;
  audio_ref?: string | null;
  triage_status: "PENDING" | "ENRICHED" | "FALLBACK";
  severity: number;
  provisional_severity: number;
  category: IncidentType;
}

export interface Hazard {
  id: string;
  venue_id: string;
  incident_id: string;
  target_type: "NODE" | "EDGE";
  target_id: string;
  hazard_type: IncidentType;
  cleared_at?: string | null;
}

export interface RoutePlan {
  id: string;
  version: number;
  path: string[];
  total_cost: number | null;
  status: "SAFE" | "NO_SAFE_ROUTE";
}

export interface DispatchOrder {
  id: string;
  responder_type: string;
  channel: string;
  dispatch_key: string;
  status: "QUEUED" | "SENT" | "ACKED" | "FAILED";
  attempts: number;
}

export interface Proposal {
  id: string;
  incident_id: string;
  proposal_type: "HAZARD" | "DISPATCH";
  payload: Record<string, unknown>;
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED";
}

export interface IncidentEvent {
  id: string;
  event_type: string;
  actor_type: string;
  actor_id: string;
}
