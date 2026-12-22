"use client";

import { useState } from "react";

export default function ResponderPage() {
  const [venueId, setVenueId] = useState("V-1");
  const [incidentId, setIncidentId] = useState("");
  const [ordersJson, setOrdersJson] = useState("");

  async function loadQueue() {
    const sess = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ venueId, role: "RESPONDER", actorId: "R-1", incidentId: incidentId || undefined }),
    }).then((r) => r.json());

    if (!sess.token || !sess.incidentId) {
      setOrdersJson(JSON.stringify(sess, null, 2));
      return;
    }
    const res = await fetch(
      `/api/dispatch?venueId=${encodeURIComponent(venueId)}&incidentId=${encodeURIComponent(sess.incidentId)}`,
      { headers: { Authorization: `Bearer ${sess.token}` } },
    );
    setOrdersJson(JSON.stringify(await res.json(), null, 2));
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold text-white">Responder Tactical View (FR-05, FR-10)</h1>
      <div className="flex flex-wrap gap-3 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <input
          value={venueId}
          onChange={(e) => setVenueId(e.target.value)}
          placeholder="Venue ID"
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
        />
        <input
          value={incidentId}
          onChange={(e) => setIncidentId(e.target.value)}
          placeholder="Incident ID (optional)"
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
        />
        <button
          onClick={loadQueue}
          className="rounded-lg bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-500"
        >
          Load Incident Queue
        </button>
      </div>
      {ordersJson && (
        <pre className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-emerald-300">
          {ordersJson}
        </pre>
      )}
    </div>
  );
}
