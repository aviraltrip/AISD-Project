"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Radio, RefreshCw } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import type { DispatchOrder } from "@/domain/types";

export default function ResponderPage() {
  const [venueId, setVenueId] = useState("V-1");
  const [incidentId, setIncidentId] = useState("");
  const [token, setToken] = useState("");
  const [resolvedIncident, setResolvedIncident] = useState("");
  const [orders, setOrders] = useState<DispatchOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(
    async (vId = venueId, incOverride = incidentId) => {
      setError(null);
      setLoading(true);
      try {
        const resSess = await fetch("/api/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            venueId: vId,
            role: "RESPONDER",
            actorId: "R-1",
            incidentId: incOverride.trim() || undefined,
          }),
        });
        const sess = await resSess.json();

        if (!resSess.ok || !sess.token) {
          setToken("");
          setResolvedIncident("");
          setOrders([]);
          setError(sess.error ?? "Failed to authenticate responder session.");
          return;
        }

        setToken(sess.token);

        if (!sess.incidentId) {
          setResolvedIncident("");
          setOrders([]);
          setError("No active incident found for this venue. Raise an incident in Staff Command first.");
          return;
        }

        setResolvedIncident(sess.incidentId);
        const res = await fetch(
          `/api/dispatch?venueId=${encodeURIComponent(vId)}&incidentId=${encodeURIComponent(sess.incidentId)}`,
          { headers: { Authorization: `Bearer ${sess.token}` } },
        );
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? "Failed to load queue");
          return;
        }
        setOrders(data.orders ?? []);
      } catch {
        setError("Network error while loading responder queue.");
      } finally {
        setLoading(false);
      }
    },
    [venueId, incidentId],
  );

  useEffect(() => {
    void loadQueue(venueId, "");
  }, [venueId]);

  async function acknowledge(orderId: string) {
    if (!token || !resolvedIncident) return;
    setError(null);
    const res = await fetch("/api/dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        venueId,
        incidentId: resolvedIncident,
        action: "ACK",
        orderId,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Failed to acknowledge dispatch order");
      return;
    }
    await loadQueue(venueId, resolvedIncident);
  }

  const badgeLabel = resolvedIncident
    ? `SCOPED: ${resolvedIncident}`
    : token
      ? `STANDBY: R-1 · ${venueId}`
      : "UNAUTHENTICATED";
  const badgeTone = resolvedIncident ? "info" : token ? "neutral" : "danger";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-5 py-4 shadow-xs">
        <div>
          <span className="font-mono text-[11px] text-slate-500">FR-05 · FR-10 · INCIDENT-SCOPED QUEUE</span>
          <h1 className="text-lg font-semibold text-slate-900">Responder Tactical View</h1>
        </div>
        <StatusBadge label={badgeLabel} tone={badgeTone} />
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
        <div>
          <label className="block font-mono text-[10px] uppercase text-slate-500">Venue</label>
          <select
            value={venueId}
            onChange={(e) => {
              setIncidentId("");
              setVenueId(e.target.value);
            }}
            className="mt-1 rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
          >
            <option value="V-1">V-1 · Grand Horizon Hotel</option>
            <option value="V-2">V-2 · Metro Convention</option>
          </select>
        </div>
        <div className="min-w-[200px] flex-1">
          <label className="block font-mono text-[10px] uppercase text-slate-500">
            Incident ID (blank = auto-detect active)
          </label>
          <input
            value={incidentId}
            onChange={(e) => setIncidentId(e.target.value)}
            placeholder="e.g. INC-..."
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
          />
        </div>
        <button
          onClick={() => void loadQueue()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Load Incident Queue
        </button>
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <span>{error}</span>
          {!resolvedIncident && (
            <Link href="/staff" className="font-mono font-medium underline hover:text-amber-950">
              Open Staff Command →
            </Link>
          )}
        </div>
      )}

      {resolvedIncident && orders.length === 0 && !error && (
        <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          Authenticated and scoped to <span className="font-mono font-medium">{resolvedIncident}</span>. No dispatch
          orders queued yet — dispatch units from{" "}
          <Link href="/staff" className="font-mono font-medium text-slate-900 underline">
            Staff Command
          </Link>
          .
        </div>
      )}

      <div className="space-y-3">
        {orders.map((o) => (
          <div
            key={o.id}
            className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-xs"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <Radio className="h-4 w-4 text-sky-600" />
                <span className="font-mono text-sm font-semibold text-slate-900">
                  {o.responderType.toUpperCase()} UNIT
                </span>
                <StatusBadge label={o.status} />
              </div>
              <div className="font-mono text-xs text-slate-600">
                Order {o.id} · Channel {o.channel} · Contact {o.contact} · Attempts {o.attempts}
              </div>
              <div className="font-mono text-[11px] text-slate-500">dispatch_key: {o.dispatchKey}</div>
            </div>

            {o.status === "SENT" ? (
              <button
                onClick={() => void acknowledge(o.id)}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 font-mono text-xs font-medium text-white hover:bg-emerald-700"
              >
                <CheckCircle2 className="h-4 w-4" /> Acknowledge Dispatch
              </button>
            ) : o.status === "ACKED" ? (
              <span className="font-mono text-xs font-medium text-emerald-700">
                ACKED BY {o.ackedBy}
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
