import { useCallback, useEffect, useState } from "react";
import { FloorPlanSvg } from "../components/FloorPlanSvg";
import {
  DispatchOrder,
  DistressSignal,
  GraphEdge,
  GraphNode,
  Guest,
  GuestStatus,
  Hazard,
  Incident,
  IncidentEvent,
  IncidentType,
  Proposal,
  Venue,
} from "../types";

export function StaffCommandPage() {
  const [venues, setVenues] = useState<Venue[]>([
    { id: "V-1", name: "Grand Horizon Hotel", venue_type: "HOTEL", auto_approve_proposals: false },
    { id: "V-2", name: "Metro Convention Center", venue_type: "STADIUM", auto_approve_proposals: false },
  ]);
  const [venueId, setVenueId] = useState("V-1");
  const [staffToken, setStaffToken] = useState<string | null>(null);
  const [activeIncident, setActiveIncident] = useState<Incident | null>(null);
  const [signals, setSignals] = useState<DistressSignal[]>([]);
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [events, setEvents] = useState<IncidentEvent[]>([]);
  const [roster, setRoster] = useState<Guest[]>([]);
  const [orders, setOrders] = useState<DispatchOrder[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [graph, setGraph] = useState<{ nodes: GraphNode[]; edges: GraphEdge[] }>({
    nodes: [],
    edges: [],
  });
  const [alarmType, setAlarmType] = useState<IncidentType>("FIRE");
  const [alarmSeverity, setAlarmSeverity] = useState(4);
  const [hazardTargetId, setHazardTargetId] = useState("N-STAIR-A");
  const [confirmClose, setConfirmClose] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ensureStaffSession = useCallback(async (vId: string) => {
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "STAFF", actor_id: "S-1", venue_id: vId }),
    });
    if (res.ok) {
      const data = await res.json();
      setStaffToken(data.token);
      return data.token as string;
    }
    return null;
  }, []);

  const refreshAll = useCallback(async () => {
    const token = staffToken ?? (await ensureStaffSession(venueId));
    if (!token) return;

    try {
      const [venueRes, incRes, rosterRes] = await Promise.all([
        fetch(`/api/venues?venue_id=${encodeURIComponent(venueId)}`),
        fetch(`/api/staff/incident?venue_id=${encodeURIComponent(venueId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`/api/staff/roster?venue_id=${encodeURIComponent(venueId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      if (venueRes.ok) {
        const vData = await venueRes.json();
        if (Array.isArray(vData.venues) && vData.venues.length > 0) {
          setVenues(vData.venues);
        }
        setGraph(vData.graph ?? { nodes: [], edges: [] });
      }
      if (incRes.ok) {
        const iData = await incRes.json();
        setActiveIncident(iData.activeIncident ?? null);
        setSignals(iData.signals ?? []);
        setHazards(iData.hazards ?? []);
        setEvents(iData.events ?? []);

        if (iData.activeIncident?.id) {
          const [dispRes, propRes] = await Promise.all([
            fetch(
              `/api/staff/dispatch?venue_id=${encodeURIComponent(
                venueId
              )}&incident_id=${encodeURIComponent(iData.activeIncident.id)}`,
              { headers: { Authorization: `Bearer ${token}` } }
            ),
            fetch(
              `/api/staff/proposals?venue_id=${encodeURIComponent(
                venueId
              )}&incident_id=${encodeURIComponent(iData.activeIncident.id)}`,
              { headers: { Authorization: `Bearer ${token}` } }
            ),
          ]);
          if (dispRes.ok) setOrders((await dispRes.json()).orders ?? []);
          if (propRes.ok) setProposals((await propRes.json()).proposals ?? []);
        } else {
          setOrders([]);
          setProposals([]);
        }
      }
      if (rosterRes.ok) {
        setRoster((await rosterRes.json()).roster ?? []);
      }
    } catch {
      setError("Degraded: unable to fetch live command center data");
    }
  }, [venueId, staffToken, ensureStaffSession]);

  useEffect(() => {
    void ensureStaffSession(venueId);
  }, [venueId, ensureStaffSession]);

  useEffect(() => {
    if (!staffToken) return;
    void refreshAll();
    const sse = new EventSource(
      `/api/events/stream?venue_id=${encodeURIComponent(venueId)}`
    );
    sse.onmessage = () => void refreshAll();
    return () => sse.close();
  }, [staffToken, venueId, refreshAll]);

  async function callStaffApi(url: string, method: string, body: Record<string, unknown>) {
    if (!staffToken) return;
    setError(null);
    const res = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${staffToken}`,
      },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) setError(data.error ?? "Action failed");
    await refreshAll();
  }

  const activeHazardsCount = hazards.filter((h) => !h.cleared_at).length;
  const pendingProposalsCount = proposals.filter((p) => p.status === "PENDING").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border border-[#dfddd4] bg-white p-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#5c5b57]">
            03 · STAFF COMMAND CENTER
          </p>
          <h1 className="text-xl font-semibold text-[#141413]">Venue Operations Console</h1>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={venueId}
            onChange={(e) => {
              setStaffToken(null);
              setConfirmClose(false);
              setVenueId(e.target.value);
            }}
            className="border border-[#dfddd4] bg-[#faf9f5] px-3 py-1.5 text-sm text-[#141413]"
          >
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.id})
              </option>
            ))}
          </select>
          <button
            onClick={() => void refreshAll()}
            className="border border-[#dfddd4] bg-[#faf9f5] px-3 py-1.5 font-mono text-xs uppercase text-[#141413] hover:bg-[#efeee9]"
          >
            Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 border-l border-t border-[#dfddd4] bg-white sm:grid-cols-5">
        <div className="border-b border-r border-[#dfddd4] p-3.5">
          <span className="block font-mono text-[10px] uppercase text-[#5c5b57]">
            Incident State
          </span>
          <span
            className={`mt-1 block font-mono text-sm font-semibold ${
              activeIncident ? "text-[#c81e1e]" : "text-[#047857]"
            }`}
          >
            {activeIncident ? `ACTIVE (${activeIncident.type})` : "STANDBY"}
          </span>
        </div>
        <div className="border-b border-r border-[#dfddd4] p-3.5">
          <span className="block font-mono text-[10px] uppercase text-[#5c5b57]">
            Guests
          </span>
          <span className="mt-1 block font-mono text-lg font-semibold text-[#141413] tabular-nums">
            {roster.length}
          </span>
        </div>
        <div className="border-b border-r border-[#dfddd4] p-3.5">
          <span className="block font-mono text-[10px] uppercase text-[#5c5b57]">
            Signals
          </span>
          <span className="mt-1 block font-mono text-lg font-semibold text-[#141413] tabular-nums">
            {signals.length}
          </span>
        </div>
        <div className="border-b border-r border-[#dfddd4] p-3.5">
          <span className="block font-mono text-[10px] uppercase text-[#5c5b57]">
            Active Hazards
          </span>
          <span className="mt-1 block font-mono text-lg font-semibold text-[#141413] tabular-nums">
            {activeHazardsCount}
          </span>
        </div>
        <div className="border-b border-r border-[#dfddd4] p-3.5">
          <span className="block font-mono text-[10px] uppercase text-[#5c5b57]">
            Pending Proposals
          </span>
          <span className="mt-1 block font-mono text-lg font-semibold text-[#141413] tabular-nums">
            {pendingProposalsCount}
          </span>
        </div>
      </div>

      {error && (
        <div role="alert" className="border border-[#c81e1e] bg-[#fef2f2] p-3 text-sm text-[#991b1b]">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 border border-[#dfddd4] bg-white p-5">
          <div className="flex items-center justify-between border-b border-[#efeee9] pb-2.5">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#141413]">
              Incident Lifecycle
            </h2>
            <span className="font-mono text-[11px] text-[#5c5b57]">FR-04</span>
          </div>

          {activeIncident ? (
            <div className="space-y-4 border border-[#c81e1e] bg-[#fef2f2] p-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold uppercase text-[#991b1b]">
                  ACTIVE · {activeIncident.type}
                </span>
                <span className="bg-[#c81e1e] px-2 py-0.5 font-mono text-xs font-semibold text-white tabular-nums">
                  SEV {activeIncident.severity}/5
                </span>
              </div>
              <p className="font-mono text-xs text-[#7f1d1d] tabular-nums">
                {activeIncident.id} · ROUTE v{activeIncident.route_version}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() =>
                    void callStaffApi("/api/staff/incident", "POST", {
                      venue_id: venueId,
                      action: "ESCALATE",
                      incident_id: activeIncident.id,
                      severity: Math.min(5, activeIncident.severity + 1),
                    })
                  }
                  className="bg-[#b45309] px-3 py-1.5 font-mono text-xs font-semibold uppercase text-white hover:bg-[#92400e]"
                >
                  Escalate +1
                </button>
                <button
                  onClick={() =>
                    void callStaffApi("/api/staff/dispatch", "POST", {
                      venue_id: venueId,
                      incident_id: activeIncident.id,
                      force_manual: true,
                    })
                  }
                  className="bg-[#141413] px-3 py-1.5 font-mono text-xs font-semibold uppercase text-white hover:bg-[#2c2c2a]"
                >
                  Dispatch
                </button>
                {!confirmClose ? (
                  <button
                    onClick={() => setConfirmClose(true)}
                    className="border border-[#dfddd4] bg-white px-3 py-1.5 font-mono text-xs font-semibold uppercase text-[#141413] hover:bg-[#f7f6f2]"
                  >
                    Close
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setConfirmClose(false);
                      void callStaffApi("/api/staff/incident", "POST", {
                        venue_id: venueId,
                        action: "CLOSE",
                        incident_id: activeIncident.id,
                      });
                    }}
                    className="bg-[#c81e1e] px-3 py-1.5 font-mono text-xs font-semibold uppercase text-white hover:bg-[#991b1b]"
                  >
                    Confirm Close
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={alarmType}
                  onChange={(e) => setAlarmType(e.target.value as IncidentType)}
                  className="border border-[#dfddd4] bg-[#faf9f5] px-2.5 py-2 font-mono text-xs text-[#141413]"
                >
                  <option value="FIRE">FIRE</option>
                  <option value="MEDICAL">MEDICAL</option>
                  <option value="SECURITY">SECURITY</option>
                  <option value="GENERAL">GENERAL</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={alarmSeverity}
                  onChange={(e) => setAlarmSeverity(Number(e.target.value))}
                  className="border border-[#dfddd4] bg-[#faf9f5] px-2.5 py-2 font-mono text-xs text-[#141413] tabular-nums"
                />
              </div>
              <button
                onClick={() =>
                  void callStaffApi("/api/staff/incident", "POST", {
                    venue_id: venueId,
                    action: "RAISE",
                    type: alarmType,
                    severity: alarmSeverity,
                  })
                }
                className="w-full bg-[#c81e1e] px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#991b1b]"
              >
                Trigger Venue Alarm
              </button>
            </div>
          )}
        </div>

        <div className="space-y-4 border border-[#dfddd4] bg-white p-5">
          <div className="flex items-center justify-between border-b border-[#efeee9] pb-2.5">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#141413]">
              Hazard Management
            </h2>
            <span className="font-mono text-[11px] text-[#5c5b57]">FR-06</span>
          </div>
          <FloorPlanSvg
            nodes={graph.nodes}
            edges={graph.edges}
            hazards={hazards}
            selectedNodeId={hazardTargetId}
            onSelectNode={setHazardTargetId}
          />
          {activeIncident && (
            <div className="flex gap-2">
              <select
                value={hazardTargetId}
                onChange={(e) => setHazardTargetId(e.target.value)}
                className="flex-1 border border-[#dfddd4] bg-[#faf9f5] px-2 py-1.5 font-mono text-xs text-[#141413]"
              >
                {graph.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.code} ({n.node_type})
                  </option>
                ))}
              </select>
              <button
                onClick={() =>
                  void callStaffApi("/api/staff/hazards", "POST", {
                    venue_id: venueId,
                    incident_id: activeIncident.id,
                    target_type: "NODE",
                    target_id: hazardTargetId,
                    hazard_type: activeIncident.type,
                  })
                }
                className="bg-[#141413] px-3 py-1.5 font-mono text-xs font-semibold uppercase text-white hover:bg-[#2c2c2a]"
              >
                Add Hazard
              </button>
            </div>
          )}
          <div className="space-y-1.5">
            {hazards
              .filter((h) => !h.cleared_at)
              .map((h) => (
                <div
                  key={h.id}
                  className="flex items-center justify-between border border-[#c81e1e] bg-[#fef2f2] px-3 py-1.5 font-mono text-xs"
                >
                  <span className="text-[#991b1b]">
                    {h.target_type}: {h.target_id} ({h.hazard_type})
                  </span>
                  <button
                    onClick={() =>
                      void callStaffApi("/api/staff/hazards", "DELETE", {
                        venue_id: venueId,
                        incident_id: h.incident_id,
                        hazard_id: h.id,
                      })
                    }
                    className="font-semibold uppercase text-[#141413] underline"
                  >
                    Clear
                  </button>
                </div>
              ))}
          </div>
        </div>

        <div className="space-y-4 border border-[#dfddd4] bg-white p-5">
          <div className="flex items-center justify-between border-b border-[#efeee9] pb-2.5">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#141413]">
              LangGraph Agent Proposals
            </h2>
            <span className="font-mono text-[11px] text-[#5c5b57]">FR-09</span>
          </div>
          {activeIncident && (
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() =>
                  void callStaffApi("/api/staff/proposals", "POST", {
                    venue_id: venueId,
                    incident_id: activeIncident.id,
                    action: "RUN_HAZARD_AGENT",
                    target_type: "NODE",
                    target_id: hazardTargetId,
                    hazard_type: activeIncident.type,
                  })
                }
                className="border border-[#141413] bg-white px-2.5 py-1.5 font-mono text-xs font-semibold uppercase text-[#141413] hover:bg-[#f7f6f2]"
              >
                Propose Hazard
              </button>
              <button
                onClick={() =>
                  void callStaffApi("/api/staff/proposals", "POST", {
                    venue_id: venueId,
                    incident_id: activeIncident.id,
                    action: "RUN_DISPATCH_AGENT",
                    responder_types: ["fire", "medical"],
                  })
                }
                className="border border-[#141413] bg-white px-2.5 py-1.5 font-mono text-xs font-semibold uppercase text-[#141413] hover:bg-[#f7f6f2]"
              >
                Propose Dispatch
              </button>
            </div>
          )}
          <div className="space-y-2">
            {proposals.length === 0 ? (
              <p className="text-xs text-[#5c5b57]">No proposals queued.</p>
            ) : (
              proposals.map((p) => (
                <div
                  key={p.id}
                  className="space-y-2 border border-[#dfddd4] bg-[#faf9f5] p-3 text-xs"
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-semibold text-[#141413]">{p.proposal_type}</span>
                    <span className="border border-[#dfddd4] bg-white px-2 py-0.5 text-[#5c5b57]">
                      {p.status}
                    </span>
                  </div>
                  <pre className="overflow-x-auto font-mono text-[11px] text-[#5c5b57]">
                    {JSON.stringify(p.payload)}
                  </pre>
                  {p.status === "PENDING" && (
                    <div className="flex gap-2">
                      <button
                        onClick={() =>
                          void callStaffApi("/api/staff/proposals", "POST", {
                            venue_id: venueId,
                            incident_id: p.incident_id,
                            action: "APPROVE",
                            proposal_id: p.id,
                          })
                        }
                        className="bg-[#047857] px-2.5 py-1 font-mono text-xs font-semibold uppercase text-white hover:bg-[#065f46]"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() =>
                          void callStaffApi("/api/staff/proposals", "POST", {
                            venue_id: venueId,
                            incident_id: p.incident_id,
                            action: "REJECT",
                            proposal_id: p.id,
                            reason: "Rejected by operator",
                          })
                        }
                        className="bg-[#c81e1e] px-2.5 py-1 font-mono text-xs font-semibold uppercase text-white hover:bg-[#991b1b]"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3 border border-[#dfddd4] bg-white p-5">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#141413]">
            Live Distress Signals ({signals.length})
          </h2>
          <div className="max-h-64 divide-y divide-[#efeee9] overflow-y-auto border border-[#dfddd4]">
            {signals.length === 0 ? (
              <p className="p-3 text-xs text-[#5c5b57]">No signals received.</p>
            ) : (
              signals.map((s) => (
                <div
                  key={s.id}
                  className={`flex items-center justify-between border-l-4 p-3 text-xs ${
                    s.severity >= 4 ? "border-l-[#c81e1e]" : "border-l-[#dfddd4]"
                  }`}
                >
                  <div>
                    <span className="font-mono font-semibold text-[#141413]">{s.type}</span> ·{" "}
                    <span className="text-[#5c5b57]">
                      {s.raw_text ?? s.audio_ref ?? "SOS"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono">
                    <span className="border border-[#dfddd4] bg-[#faf9f5] px-2 py-0.5 text-[#141413]">
                      {s.category} · {s.severity}/5
                    </span>
                    <span className="bg-[#f7f6f2] px-2 py-0.5 text-[#5c5b57]">
                      {s.triage_status === "PENDING" ? "PROVISIONAL" : s.triage_status}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="space-y-3 border border-[#dfddd4] bg-white p-5">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#141413]">
            Dispatch Ledger ({orders.length})
          </h2>
          <div className="max-h-64 divide-y divide-[#efeee9] overflow-y-auto border border-[#dfddd4]">
            {orders.length === 0 ? (
              <p className="p-3 text-xs text-[#5c5b57]">No dispatch orders.</p>
            ) : (
              orders.map((o) => (
                <div key={o.id} className="flex items-center justify-between p-3 text-xs">
                  <div className="font-mono">
                    <span className="font-semibold uppercase text-[#141413]">
                      {o.responder_type}
                    </span>{" "}
                    · <span className="text-[#5c5b57]">{o.channel}</span> ·{" "}
                    <span className="text-[#5c5b57] tabular-nums">ATTEMPTS {o.attempts}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 font-mono font-semibold ${
                      o.status === "ACKED"
                        ? "bg-[#ecfdf5] text-[#047857]"
                        : o.status === "FAILED"
                        ? "bg-[#fef2f2] text-[#c81e1e]"
                        : "bg-[#fef9e7] text-[#b45309]"
                    }`}
                  >
                    {o.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3 border border-[#dfddd4] bg-white p-5">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#141413]">
            Guest Roster ({roster.length})
          </h2>
          <div className="max-h-64 divide-y divide-[#efeee9] overflow-y-auto border border-[#dfddd4]">
            {roster.length === 0 ? (
              <p className="p-3 text-xs text-[#5c5b57]">No guests checked in.</p>
            ) : (
              roster.map((g) => (
                <div
                  key={g.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
                >
                  <div>
                    <span className="font-medium text-[#141413]">{g.name}</span> ·{" "}
                    <span className="font-mono text-[#5c5b57]">
                      {g.room_code} {g.mobility_flag ? "[STEP-FREE]" : ""}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      disabled={g.status === "REMOVED"}
                      value={g.status}
                      onChange={(e) =>
                        void callStaffApi("/api/staff/roster", "PATCH", {
                          venue_id: venueId,
                          guest_id: g.id,
                          status: e.target.value as GuestStatus,
                        })
                      }
                      className="border border-[#dfddd4] bg-[#faf9f5] px-2 py-1 font-mono text-xs text-[#141413]"
                    >
                      <option value="CHECKED_IN">CHECKED_IN</option>
                      <option value="NEEDS_HELP">NEEDS_HELP</option>
                      <option value="EVACUATING">EVACUATING</option>
                      <option value="SAFE">SAFE</option>
                      <option value="REMOVED">REMOVED</option>
                    </select>
                    {g.status !== "REMOVED" && (
                      <button
                        onClick={() =>
                          void callStaffApi("/api/staff/roster", "PATCH", {
                            venue_id: venueId,
                            guest_id: g.id,
                            status: "REMOVED",
                          })
                        }
                        className="font-mono text-[11px] font-semibold uppercase text-[#c81e1e] underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="space-y-3 border border-[#dfddd4] bg-white p-5">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#141413]">
            Append-Only Audit Timeline ({events.length})
          </h2>
          <div className="max-h-64 divide-y divide-[#efeee9] overflow-y-auto border border-[#dfddd4]">
            {events.length === 0 ? (
              <p className="p-3 text-xs text-[#5c5b57]">No audit events yet.</p>
            ) : (
              events.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-center justify-between px-3 py-2 font-mono text-xs"
                >
                  <span className="font-semibold text-[#141413]">{ev.event_type}</span>
                  <span className="text-[#5c5b57]">
                    {ev.actor_type}:{ev.actor_id}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
