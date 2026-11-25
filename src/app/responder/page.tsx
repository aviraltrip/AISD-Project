"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Radio, RefreshCw } from "lucide-react";
import { DispatchOrder, Incident } from "@/domain/types";

export default function ResponderPage() {
  const [venueId, setVenueId] = useState("V-1");
  const [token, setToken] = useState<string | null>(null);
  const [incident, setIncident] = useState<Incident | null>(null);
  const [orders, setOrders] = useState<DispatchOrder[]>([]);
  const [error, setError] = useState<string | null>(null);

  const connectResponder = useCallback(async () => {
    setError(null);
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: "RESPONDER",
        actorId: "R-1",
        venueId,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.incidentId) {
      setToken(null);
      setIncident(null);
      setOrders([]);
      setError("No active incident at this venue for responder dispatch.");
      return;
    }
    setToken(data.token);
    const ordersRes = await fetch(
      `/api/responder/orders?venueId=${encodeURIComponent(
        venueId
      )}&incidentId=${encodeURIComponent(data.incidentId)}`,
      { headers: { Authorization: `Bearer ${data.token}` } }
    );
    if (ordersRes.ok) {
      const oData = await ordersRes.json();
      setIncident(oData.incident);
      setOrders(oData.orders ?? []);
    }
  }, [venueId]);

  useEffect(() => {
    void connectResponder();
  }, [connectResponder]);

  async function acknowledge(orderId: string) {
    if (!token || !incident) return;
    const res = await fetch("/api/responder/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        venueId,
        incidentId: incident.id,
        orderId,
      }),
    });
    if (!res.ok) {
      const data = await res.json();
      setError(data.error ?? "Acknowledge failed");
    }
    await connectResponder();
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center gap-2">
          <Radio className="h-6 w-6 text-emerald-400" />
          <div>
            <h1 className="text-xl font-bold text-white">
              Responder Tactical View
            </h1>
            <p className="text-xs text-slate-400">
              Incident-scoped dispatch queue and acknowledgement
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={venueId}
            onChange={(e) => setVenueId(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
          >
            <option value="V-1">Venue V-1</option>
            <option value="V-2">Venue V-2</option>
          </select>
          <button
            onClick={() => void connectResponder()}
            className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Sync
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/40 p-4 text-sm text-amber-200">
          {error}
        </div>
      )}

      {incident && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-white">
              Incident {incident.id} ({incident.type})
            </span>
            <span className="rounded bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">
              Severity {incident.severity}/5
            </span>
          </div>

          {orders.length === 0 ? (
            <p className="text-sm text-slate-400">
              No dispatch orders assigned to this incident yet.
            </p>
          ) : (
            <div className="space-y-2">
              {orders.map((o) => (
                <div
                  key={o.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 p-3 text-sm"
                >
                  <div>
                    <p className="font-semibold uppercase text-white">
                      {o.responderType} ({o.channel})
                    </p>
                    <p className="text-xs text-slate-400">
                      Status: {o.status} · Key: {o.dispatchKey}
                    </p>
                  </div>
                  {o.status === "SENT" ? (
                    <button
                      onClick={() => void acknowledge(o.id)}
                      className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Acknowledge
                    </button>
                  ) : (
                    <span className="rounded bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-300">
                      {o.status}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
