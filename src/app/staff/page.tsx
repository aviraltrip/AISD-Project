"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot, Check, Flame, RefreshCw, ShieldAlert, Trash2, X } from "lucide-react";
import { FloorPlanSvg } from "@/components/FloorPlanSvg";
import { StatusBadge } from "@/components/StatusBadge";
import type {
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
} from "@/domain/types";

type Tab = "tactical" | "proposals" | "roster" | "audit";

export default function StaffCommandPage() {
  const [venueId, setVenueId] = useState("V-1");
  const [token, setToken] = useState("");
  const [tab, setTab] = useState<Tab>("tactical");

  const [incident, setIncident] = useState<Incident | null>(null);
  const [incType, setIncType] = useState<IncidentType>("FIRE");
  const [incSeverity, setIncSeverity] = useState(4);

  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [signals, setSignals] = useState<DistressSignal[]>([]);
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [orders, setOrders] = useState<DispatchOrder[]>([]);
  const [roster, setRoster] = useState<Guest[]>([]);
  const [events, setEvents] = useState<IncidentEvent[]>([]);

  const [hazardTarget, setHazardTarget] = useState("STAIR-A");
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async (vId: string, tok: string) => {
    const vData = await fetch(`/api/venues?venueId=${encodeURIComponent(vId)}`).then((r) => r.json());
    setNodes(vData.graph?.nodes ?? []);
    setEdges(vData.graph?.edges ?? []);
    const inc: Incident | null = vData.activeIncident ?? null;
    setIncident(inc);

    if (!tok) return;
    const headers = { Authorization: `Bearer ${tok}` };
    const [sigRes, rosRes, evtRes] = await Promise.all([
      fetch(`/api/distress?venueId=${encodeURIComponent(vId)}`, { headers }).then((r) => r.json()),
      fetch(`/api/guests/roster?venueId=${encodeURIComponent(vId)}`, { headers }).then((r) => r.json()),
      fetch(`/api/events?venueId=${encodeURIComponent(vId)}${inc ? `&incidentId=${encodeURIComponent(inc.id)}` : ""}`, { headers }).then((r) => r.json()),
    ]);
    setSignals(sigRes.signals ?? []);
    setRoster(rosRes.guests ?? []);
    setEvents(evtRes.events ?? []);

    if (inc) {
      const [hazRes, propRes, ordRes] = await Promise.all([
        fetch(`/api/hazards?venueId=${encodeURIComponent(vId)}&incidentId=${encodeURIComponent(inc.id)}`, { headers }).then((r) => r.json()),
        fetch(`/api/proposals?venueId=${encodeURIComponent(vId)}&incidentId=${encodeURIComponent(inc.id)}`, { headers }).then((r) => r.json()),
        fetch(`/api/dispatch?venueId=${encodeURIComponent(vId)}&incidentId=${encodeURIComponent(inc.id)}`, { headers }).then((r) => r.json()),
      ]);
      setHazards(hazRes.hazards ?? []);
      setProposals(propRes.proposals ?? []);
      setOrders(ordRes.orders ?? []);
    } else {
      setHazards([]);
      setProposals([]);
      setOrders([]);
    }
  }, []);

  async function authenticateStaff(vId = venueId) {
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ venueId: vId, role: "STAFF", actorId: "S-1" }),
    });
    const data = await res.json();
    if (data.token) {
      setToken(data.token);
      setNotice(`Authenticated as STAFF (S-1) for ${vId}`);
      await loadData(vId, data.token);
    }
  }

  useEffect(() => {
    void authenticateStaff(venueId);
  }, [venueId]);

  async function postJson(url: string, body: Record<string, unknown>) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(`Error: ${data.error ?? "Request failed"}`);
      return null;
    }
    await loadData(venueId, token);
    return data;
  }

  async function updateGuestStatus(guestId: string, status: GuestStatus) {
    await fetch("/api/guests/roster", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ venueId, guestId, status }),
    });
    await loadData(venueId, token);
  }

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-[#0d121b] px-5 py-4">
        <div>
          <span className="font-mono text-[11px] text-zinc-500">FR-04 · FR-06 · FR-09 · FR-11</span>
          <h1 className="text-lg font-semibold text-white">Staff Command Center</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={venueId}
            onChange={(e) => setVenueId(e.target.value)}
            className="rounded border border-zinc-700 bg-[#090c12] px-2.5 py-1.5 font-mono text-xs text-white"
          >
            <option value="V-1">V-1 · Grand Horizon Hotel</option>
            <option value="V-2">V-2 · Metro Convention</option>
          </select>
          <button
            onClick={() => void loadData(venueId, token)}
            className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Sync
          </button>
        </div>
      </div>

      {/* Incident Lifecycle Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-zinc-800 bg-[#0d121b] px-5 py-3.5">
        <div className="flex items-center gap-3">
          <ShieldAlert className={`h-5 w-5 ${incident ? "text-rose-400" : "text-emerald-400"}`} />
          {incident ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold text-white">{incident.id}</span>
              <StatusBadge label={incident.status} />
              <StatusBadge label={`${incident.type} · SEV ${incident.severity}`} tone="warning" />
              <span className="font-mono text-xs text-zinc-400">route_v{incident.routeVersion}</span>
            </div>
          ) : (
            <span className="text-xs text-zinc-400">No active incident in {venueId}.</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!incident ? (
            <>
              <select
                value={incType}
                onChange={(e) => setIncType(e.target.value as IncidentType)}
                className="rounded border border-zinc-700 bg-[#090c12] px-2 py-1 font-mono text-xs text-white"
              >
                <option value="FIRE">FIRE</option>
                <option value="MEDICAL">MEDICAL</option>
                <option value="SECURITY">SECURITY</option>
                <option value="GENERAL">GENERAL</option>
              </select>
              <select
                value={incSeverity}
                onChange={(e) => setIncSeverity(Number(e.target.value))}
                className="rounded border border-zinc-700 bg-[#090c12] px-2 py-1 font-mono text-xs text-white"
              >
                {[1, 2, 3, 4, 5].map((s) => (
                  <option key={s} value={s}>
                    Sev {s}
                  </option>
                ))}
              </select>
              <button
                onClick={() => void postJson("/api/incidents", { venueId, action: "RAISE", type: incType, severity: incSeverity })}
                className="rounded bg-rose-600 px-3 py-1.5 font-mono text-xs font-medium text-white hover:bg-rose-500"
              >
                RAISE INCIDENT
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => void postJson("/api/incidents", { venueId, action: "ESCALATE", incidentId: incident.id, severity: 5 })}
                className="rounded border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-mono text-xs text-amber-200 hover:bg-amber-500/25"
              >
                ESCALATE SEV 5
              </button>
              <button
                onClick={() => void postJson("/api/dispatch", { venueId, incidentId: incident.id, forceManual: true })}
                className="rounded border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-mono text-xs text-sky-200 hover:bg-sky-500/25"
              >
                DISPATCH RESPONDERS
              </button>
              <button
                onClick={() => void postJson("/api/incidents", { venueId, action: "CLOSE", incidentId: incident.id })}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 font-mono text-xs text-zinc-200 hover:bg-zinc-700"
              >
                CLOSE INCIDENT
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div className="rounded border border-zinc-700 bg-zinc-900/90 px-4 py-2 font-mono text-xs text-zinc-300">
          {notice}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-zinc-800 pb-2">
        {(
          [
            ["tactical", `Signals & Hazards (${signals.length})`],
            ["proposals", `Agent Proposals (${proposals.length})`],
            ["roster", `Dispatch (${orders.length}) & Roster (${roster.length})`],
            ["audit", `Audit Log (${events.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`rounded-md px-3 py-1.5 font-mono text-xs transition ${
              tab === key ? "bg-zinc-800 text-white" : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Signals & Hazards */}
      {tab === "tactical" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-lg border border-zinc-800 bg-[#0d121b] p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Flame className="h-4 w-4 text-rose-400" /> Floor Plan &amp; Hazard Control
              </h2>
              {incident && (
                <div className="flex items-center gap-2">
                  <select
                    value={hazardTarget}
                    onChange={(e) => setHazardTarget(e.target.value)}
                    className="rounded border border-zinc-700 bg-[#090c12] px-2 py-1 font-mono text-xs text-white"
                  >
                    {nodes.map((n) => (
                      <option key={n.id} value={n.code}>
                        {n.code} ({n.nodeType})
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() =>
                      void postJson("/api/hazards", {
                        venueId,
                        incidentId: incident.id,
                        action: "ADD",
                        targetType: "NODE",
                        targetId: hazardTarget,
                        hazardType: "FIRE",
                      })
                    }
                    className="rounded bg-rose-600 px-2.5 py-1 font-mono text-xs text-white hover:bg-rose-500"
                  >
                    Block Node
                  </button>
                </div>
              )}
            </div>

            <FloorPlanSvg
              nodes={nodes}
              edges={edges}
              hazards={hazards}
              onSelectNode={(n) => setHazardTarget(n.code)}
            />

            {hazards.filter((h) => !h.clearedAt).length > 0 && (
              <div className="space-y-1.5 border-t border-zinc-800 pt-3">
                <div className="font-mono text-[10px] uppercase text-zinc-500">Active Hazards</div>
                {hazards
                  .filter((h) => !h.clearedAt)
                  .map((h) => (
                    <div key={h.id} className="flex items-center justify-between rounded border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs">
                      <span className="font-mono text-rose-200">
                        {h.id} · {h.targetType} {h.targetId} ({h.hazardType})
                      </span>
                      {incident && (
                        <button
                          onClick={() =>
                            void postJson("/api/hazards", {
                              venueId,
                              incidentId: incident.id,
                              action: "CLEAR",
                              hazardId: h.id,
                            })
                          }
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-200 hover:text-white"
                        >
                          <Trash2 className="h-3 w-3" /> Clear
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-zinc-800 bg-[#0d121b] p-5 lg:col-span-5">
            <h2 className="mb-3 text-sm font-semibold text-white">Persist-First Distress Queue</h2>
            {signals.length === 0 ? (
              <p className="text-xs text-zinc-500">No distress signals recorded for {venueId}.</p>
            ) : (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                {signals.map((s) => (
                  <div key={s.id} className="rounded border border-zinc-800 bg-[#090c12] p-3 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-zinc-300">
                        {s.id} · {s.guestId} · {s.type}
                      </span>
                      <StatusBadge label={s.triageStatus} />
                    </div>
                    <div className="text-zinc-200">{s.transcript ?? s.rawText ?? "SOS"}</div>
                    <div className="font-mono text-[10px] text-zinc-500">
                      {s.category} · Severity {s.severity} · Lang {s.language}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: LangGraph Agent Proposals */}
      {tab === "proposals" && (
        <div className="rounded-lg border border-zinc-800 bg-[#0d121b] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Bot className="h-4 w-4 text-sky-400" /> Human-in-the-Loop LangGraph.js Proposals (FR-09)
              </h2>
              <p className="text-xs text-zinc-400">
                Agents only propose hazards or dispatches; state mutates only after explicit staff approval.
              </p>
            </div>
            {incident && (
              <div className="flex gap-2">
                <button
                  onClick={() =>
                    void postJson("/api/agents/run", {
                      venueId,
                      incidentId: incident.id,
                      graphType: "HAZARD",
                      targetType: "NODE",
                      targetId: hazardTarget,
                      hazardType: "SMOKE",
                    })
                  }
                  className="rounded border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-mono text-xs text-sky-200 hover:bg-sky-500/25"
                >
                  Run Hazard Agent
                </button>
                <button
                  onClick={() =>
                    void postJson("/api/agents/run", {
                      venueId,
                      incidentId: incident.id,
                      graphType: "DISPATCH",
                      responderTypes: ["fire", "medical"],
                    })
                  }
                  className="rounded border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-mono text-xs text-sky-200 hover:bg-sky-500/25"
                >
                  Run Dispatch Planner
                </button>
              </div>
            )}
          </div>

          {proposals.length === 0 ? (
            <p className="text-xs text-zinc-500">No proposals yet. Raise an incident and run an agent graph.</p>
          ) : (
            <div className="space-y-2.5">
              {proposals.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded border border-zinc-800 bg-[#090c12] p-3.5 text-xs">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-white">{p.id}</span>
                      <StatusBadge label={p.proposalType} tone="info" />
                      <StatusBadge label={p.status} />
                    </div>
                    <div className="font-mono text-[11px] text-zinc-400">{JSON.stringify(p.payloadJson)}</div>
                  </div>
                  {p.status === "PENDING" && (
                    <div className="flex gap-2">
                      <button
                        onClick={() => void postJson("/api/proposals", { venueId, proposalId: p.id, decision: "APPROVE" })}
                        className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1.5 font-mono text-xs text-white hover:bg-emerald-500"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve
                      </button>
                      <button
                        onClick={() => void postJson("/api/proposals", { venueId, proposalId: p.id, decision: "REJECT", reason: "Rejected by staff" })}
                        className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 font-mono text-xs text-rose-200 hover:bg-rose-500/25"
                      >
                        <X className="h-3.5 w-3.5" /> Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Dispatch & Roster */}
      {tab === "roster" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-zinc-800 bg-[#0d121b] p-5">
            <h2 className="mb-3 text-sm font-semibold text-white">Dispatch Ledger ({orders.length})</h2>
            <div className="space-y-2">
              {orders.map((o) => (
                <div key={o.id} className="flex items-center justify-between rounded border border-zinc-800 bg-[#090c12] p-3 text-xs">
                  <div>
                    <div className="font-mono text-white">
                      {o.id} · {o.responderType.toUpperCase()} ({o.channel})
                    </div>
                    <div className="font-mono text-[10px] text-zinc-500">
                      key: {o.dispatchKey} · attempts: {o.attempts}
                    </div>
                  </div>
                  <StatusBadge label={o.status} />
                </div>
              ))}
              {orders.length === 0 && <p className="text-xs text-zinc-500">No dispatch orders yet.</p>}
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-[#0d121b] p-5">
            <h2 className="mb-3 text-sm font-semibold text-white">Guest Roster ({roster.length})</h2>
            <div className="space-y-2">
              {roster.map((g) => (
                <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-zinc-800 bg-[#090c12] p-3 text-xs">
                  <div>
                    <div className="font-medium text-white">
                      {g.name} <span className="font-mono text-zinc-400">({g.id} · {g.roomCode})</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <StatusBadge label={g.status} />
                      {g.mobilityFlag && <StatusBadge label="STEP-FREE" tone="warning" />}
                    </div>
                  </div>
                  {g.status !== "REMOVED" && (
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => void updateGuestStatus(g.id, "SAFE")}
                        className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 font-mono text-[10px] text-emerald-300"
                      >
                        SAFE
                      </button>
                      <button
                        onClick={() => void updateGuestStatus(g.id, "REMOVED")}
                        className="rounded border border-zinc-700 bg-zinc-800 px-2 py-1 font-mono text-[10px] text-zinc-300"
                      >
                        REMOVE
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {roster.length === 0 && <p className="text-xs text-zinc-500">No guests checked in.</p>}
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Append-Only Audit Log */}
      {tab === "audit" && (
        <div className="rounded-lg border border-zinc-800 bg-[#0d121b] p-5">
          <h2 className="mb-3 text-sm font-semibold text-white">Immutable Audit Timeline (`incident_events`)</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 font-mono text-[10px] uppercase text-zinc-500">
                <tr>
                  <th className="py-2 pr-3">Seq</th>
                  <th className="py-2 pr-3">UTC Timestamp</th>
                  <th className="py-2 pr-3">Event Type</th>
                  <th className="py-2 pr-3">Actor</th>
                  <th className="py-2">Payload</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70 font-mono text-[11px]">
                {events.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 pr-3 text-zinc-500">#{e.seq}</td>
                    <td className="py-2 pr-3 text-zinc-400">{new Date(e.createdAt).toISOString()}</td>
                    <td className="py-2 pr-3 text-sky-300">{e.eventType}</td>
                    <td className="py-2 pr-3 text-zinc-300">
                      {e.actorType}:{e.actorId}
                    </td>
                    <td className="py-2 text-zinc-400">{JSON.stringify(e.payloadJson)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
