"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Bot,
  Check,
  Flame,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { FloorPlanSvg } from "@/components/FloorPlanSvg";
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
} from "@/domain/types";

export default function StaffCommandPage() {
  const [venues, setVenues] = useState<Venue[]>([]);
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
  const [error, setError] = useState<string | null>(null);

  const ensureStaffSession = useCallback(async (vId: string) => {
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: "STAFF",
        actorId: "S-1",
        venueId: vId,
      }),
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
        fetch(`/api/venues?venueId=${encodeURIComponent(venueId)}`),
        fetch(`/api/staff/incident?venueId=${encodeURIComponent(venueId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`/api/staff/roster?venueId=${encodeURIComponent(venueId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      if (venueRes.ok) {
        const vData = await venueRes.json();
        setVenues(vData.venues ?? []);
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
              `/api/staff/dispatch?venueId=${encodeURIComponent(
                venueId
              )}&incidentId=${encodeURIComponent(iData.activeIncident.id)}`,
              { headers: { Authorization: `Bearer ${token}` } }
            ),
            fetch(
              `/api/staff/proposals?venueId=${encodeURIComponent(
                venueId
              )}&incidentId=${encodeURIComponent(iData.activeIncident.id)}`,
              { headers: { Authorization: `Bearer ${token}` } }
            ),
          ]);
          if (dispRes.ok) {
            const dData = await dispRes.json();
            setOrders(dData.orders ?? []);
          }
          if (propRes.ok) {
            const pData = await propRes.json();
            setProposals(pData.proposals ?? []);
          }
        } else {
          setOrders([]);
          setProposals([]);
        }
      }
      if (rosterRes.ok) {
        const rData = await rosterRes.json();
        setRoster(rData.roster ?? []);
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
    const timer = setInterval(() => void refreshAll(), 4000);
    return () => clearInterval(timer);
  }, [staffToken, refreshAll]);

  async function callStaffApi(
    url: string,
    method: string,
    body: Record<string, unknown>
  ) {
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
    if (!res.ok) {
      setError(data.error ?? "Action failed");
    }
    await refreshAll();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center gap-3">
          <Activity className="h-6 w-6 text-rose-500" />
          <div>
            <h1 className="text-xl font-bold text-white">
              Staff Command Center
            </h1>
            <p className="text-xs text-slate-400">
              Venue-scoped operations, triage, hazards, proposals, and dispatch
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={venueId}
            onChange={(e) => {
              setStaffToken(null);
              setVenueId(e.target.value);
            }}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white"
          >
            {venues.length > 0 ? (
              venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.id})
                </option>
              ))
            ) : (
              <option value="V-1">Grand Horizon Hotel (V-1)</option>
            )}
          </select>
          <button
            onClick={() => void refreshAll()}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/60 p-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="flex items-center gap-2 font-semibold text-white">
            <ShieldAlert className="h-5 w-5 text-rose-400" />
            Incident Lifecycle
          </h2>
          {activeIncident ? (
            <div className="space-y-3 rounded-lg border border-rose-500/40 bg-rose-950/30 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-rose-300">
                  ACTIVE: {activeIncident.type}
                </span>
                <span className="rounded bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">
                  Sev {activeIncident.severity}/5
                </span>
              </div>
              <p className="text-xs text-slate-400">
                ID: {activeIncident.id} · Route v{activeIncident.routeVersion}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() =>
                    void callStaffApi("/api/staff/incident", "POST", {
                      venueId,
                      action: "ESCALATE",
                      incidentId: activeIncident.id,
                      severity: Math.min(5, activeIncident.severity + 1),
                    })
                  }
                  className="rounded bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
                >
                  Escalate +1
                </button>
                <button
                  onClick={() =>
                    void callStaffApi("/api/staff/dispatch", "POST", {
                      venueId,
                      incidentId: activeIncident.id,
                      forceManual: true,
                    })
                  }
                  className="rounded bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
                >
                  Dispatch Responders
                </button>
                <button
                  onClick={() =>
                    void callStaffApi("/api/staff/incident", "POST", {
                      venueId,
                      action: "CLOSE",
                      incidentId: activeIncident.id,
                    })
                  }
                  className="rounded bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-600"
                >
                  Close Incident
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={alarmType}
                  onChange={(e) => setAlarmType(e.target.value as IncidentType)}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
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
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                />
              </div>
              <button
                onClick={() =>
                  void callStaffApi("/api/staff/incident", "POST", {
                    venueId,
                    action: "RAISE",
                    type: alarmType,
                    severity: alarmSeverity,
                  })
                }
                className="w-full rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500"
              >
                Trigger Venue Alarm
              </button>
            </div>
          )}
        </div>

        <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="flex items-center gap-2 font-semibold text-white">
            <Flame className="h-5 w-5 text-amber-400" />
            Hazard Management
          </h2>
          <FloorPlanSvg nodes={graph.nodes} edges={graph.edges} hazards={hazards} />
          {activeIncident && (
            <div className="flex gap-2">
              <select
                value={hazardTargetId}
                onChange={(e) => setHazardTargetId(e.target.value)}
                className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
              >
                {graph.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.code} ({n.nodeType})
                  </option>
                ))}
              </select>
              <button
                onClick={() =>
                  void callStaffApi("/api/staff/hazards", "POST", {
                    venueId,
                    incidentId: activeIncident.id,
                    targetType: "NODE",
                    targetId: hazardTargetId,
                    hazardType: activeIncident.type,
                  })
                }
                className="rounded bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
              >
                Add Hazard
              </button>
            </div>
          )}
          <div className="space-y-1.5">
            {hazards
              .filter((h) => !h.clearedAt)
              .map((h) => (
                <div
                  key={h.id}
                  className="flex items-center justify-between rounded border border-rose-500/30 bg-rose-950/30 px-3 py-1.5 text-xs"
                >
                  <span className="text-rose-200">
                    {h.targetType}: {h.targetId} ({h.hazardType})
                  </span>
                  <button
                    onClick={() =>
                      void callStaffApi("/api/staff/hazards", "DELETE", {
                        venueId,
                        incidentId: h.incidentId,
                        hazardId: h.id,
                      })
                    }
                    className="text-slate-300 hover:text-white"
                  >
                    Clear
                  </button>
                </div>
              ))}
          </div>
        </div>

        <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="flex items-center gap-2 font-semibold text-white">
            <Bot className="h-5 w-5 text-sky-400" />
            LangGraph Agent Proposals
          </h2>
          {activeIncident && (
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() =>
                  void callStaffApi("/api/staff/proposals", "POST", {
                    venueId,
                    incidentId: activeIncident.id,
                    action: "RUN_HAZARD_AGENT",
                    targetType: "NODE",
                    targetId: hazardTargetId,
                    hazardType: activeIncident.type,
                  })
                }
                className="rounded bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Propose Hazard
              </button>
              <button
                onClick={() =>
                  void callStaffApi("/api/staff/proposals", "POST", {
                    venueId,
                    incidentId: activeIncident.id,
                    action: "RUN_DISPATCH_AGENT",
                    responderTypes: ["fire", "medical"],
                  })
                }
                className="rounded bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Propose Dispatch
              </button>
            </div>
          )}
          <div className="space-y-2">
            {proposals.length === 0 ? (
              <p className="text-xs text-slate-400">No proposals yet.</p>
            ) : (
              proposals.map((p) => (
                <div
                  key={p.id}
                  className="space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">
                      {p.proposalType}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                      {p.status}
                    </span>
                  </div>
                  <pre className="overflow-x-auto text-[11px] text-slate-400">
                    {JSON.stringify(p.payload)}
                  </pre>
                  {p.status === "PENDING" && (
                    <div className="flex gap-2">
                      <button
                        onClick={() =>
                          void callStaffApi("/api/staff/proposals", "POST", {
                            venueId,
                            incidentId: p.incidentId,
                            action: "APPROVE",
                            proposalId: p.id,
                          })
                        }
                        className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-500"
                      >
                        <Check className="h-3 w-3" />
                        Approve
                      </button>
                      <button
                        onClick={() =>
                          void callStaffApi("/api/staff/proposals", "POST", {
                            venueId,
                            incidentId: p.incidentId,
                            action: "REJECT",
                            proposalId: p.id,
                            reason: "Rejected by operator",
                          })
                        }
                        className="flex items-center gap-1 rounded bg-rose-700 px-2.5 py-1 font-semibold text-white hover:bg-rose-600"
                      >
                        <X className="h-3 w-3" />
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
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
          <h2 className="font-semibold text-white">
            Live Distress Signals ({signals.length})
          </h2>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {signals.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs"
              >
                <div>
                  <span className="font-semibold text-white">{s.type}</span> ·{" "}
                  <span className="text-slate-300">
                    {s.rawText ?? s.audioRef ?? "SOS"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                    {s.category} · {s.severity}/5
                  </span>
                  <span className="rounded bg-sky-500/20 px-2 py-0.5 text-sky-300">
                    {s.triageStatus === "PENDING" ? "PROVISIONAL" : s.triageStatus}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
          <h2 className="font-semibold text-white">
            Dispatch Ledger ({orders.length})
          </h2>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {orders.map((o) => (
              <div
                key={o.id}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs"
              >
                <div>
                  <span className="font-semibold uppercase text-white">
                    {o.responderType}
                  </span>{" "}
                  · <span className="text-slate-400">{o.channel}</span> ·{" "}
                  <span className="text-slate-400">Attempts: {o.attempts}</span>
                </div>
                <span
                  className={`rounded px-2 py-0.5 font-semibold ${
                    o.status === "ACKED"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : o.status === "FAILED"
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-amber-500/20 text-amber-300"
                  }`}
                >
                  {o.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
          <h2 className="font-semibold text-white">
            Guest Roster ({roster.length})
          </h2>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {roster.map((g) => (
              <div
                key={g.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs"
              >
                <div>
                  <span className="font-semibold text-white">{g.name}</span> ·{" "}
                  <span className="text-slate-400">
                    {g.roomCode} {g.mobilityFlag ? "♿" : ""}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    disabled={g.status === "REMOVED"}
                    value={g.status}
                    onChange={(e) =>
                      void callStaffApi("/api/staff/roster", "PATCH", {
                        venueId,
                        guestId: g.id,
                        status: e.target.value as GuestStatus,
                      })
                    }
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                  >
                    <option value="CHECKED_IN">CHECKED_IN</option>
                    <option value="NEEDS_HELP">NEEDS_HELP</option>
                    <option value="EVACUATING">EVACUATING</option>
                    <option value="SAFE">SAFE</option>
                    <option value="REMOVED">REMOVED</option>
                  </select>
                  {g.status !== "REMOVED" && (
                    <button
                      title="Soft-remove guest"
                      onClick={() =>
                        void callStaffApi("/api/staff/roster", "PATCH", {
                          venueId,
                          guestId: g.id,
                          status: "REMOVED",
                        })
                      }
                      className="rounded p-1 text-rose-400 hover:bg-rose-950"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
          <h2 className="font-semibold text-white">
            Append-Only Audit Timeline ({events.length})
          </h2>
          <div className="space-y-1.5 max-h-64 overflow-y-auto">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between rounded border border-slate-800 bg-slate-950 px-3 py-2 text-xs"
              >
                <span className="font-mono text-emerald-300">
                  {ev.eventType}
                </span>
                <span className="text-slate-400">
                  {ev.actorType}:{ev.actorId}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
