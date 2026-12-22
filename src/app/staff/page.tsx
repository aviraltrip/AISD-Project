"use client";

import { useState } from "react";

export default function StaffCommandPage() {
  const [venueId, setVenueId] = useState("V-1");
  const [token, setToken] = useState("");
  const [incidentId, setIncidentId] = useState("");
  const [log, setLog] = useState<string>("");

  async function initStaffSession() {
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ venueId, role: "STAFF", actorId: "S-1" }),
    });
    const data = await res.json();
    if (data.token) setToken(data.token);
    setLog(JSON.stringify(data, null, 2));
  }

  async function raiseIncident() {
    const res = await fetch("/api/incidents", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ venueId, action: "RAISE", type: "FIRE", severity: 4 }),
    });
    const data = await res.json();
    if (data.incident?.id) setIncidentId(data.incident.id);
    setLog(JSON.stringify(data, null, 2));
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Staff Command Center (FR-04, FR-06, FR-09)</h1>
      <div className="flex flex-wrap gap-3 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <input
          value={venueId}
          onChange={(e) => setVenueId(e.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
        />
        <button
          onClick={initStaffSession}
          className="rounded-lg bg-sky-600 px-4 py-2 font-medium text-white hover:bg-sky-500"
        >
          Authenticate Staff (S-1)
        </button>
        <button
          onClick={raiseIncident}
          disabled={!token}
          className="rounded-lg bg-rose-600 px-4 py-2 font-medium text-white disabled:opacity-40"
        >
          Raise FIRE Incident
        </button>
        {incidentId && <span className="self-center text-sm text-emerald-400">Active: {incidentId}</span>}
      </div>
      {log && (
        <pre className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-300">
          {log}
        </pre>
      )}
    </div>
  );
}
