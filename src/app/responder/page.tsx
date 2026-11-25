"use client";

import { useCallback, useEffect, useState } from "react";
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
      <div className="flex flex-wrap items-center justify-between gap-4 border border-[#dfddd4] bg-white p-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#5c5b57]">
            04 // RESPONDER TACTICAL VIEW
          </p>
          <h1 className="text-xl font-semibold text-[#141413]">
            Incident Dispatch Queue
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={venueId}
            onChange={(e) => setVenueId(e.target.value)}
            className="border border-[#dfddd4] bg-[#faf9f5] px-2.5 py-1.5 font-mono text-xs text-[#141413]"
          >
            <option value="V-1">Venue V-1</option>
            <option value="V-2">Venue V-2</option>
          </select>
          <button
            onClick={() => void connectResponder()}
            className="border border-[#dfddd4] bg-[#faf9f5] px-3 py-1.5 font-mono text-xs uppercase text-[#141413] hover:bg-[#efeee9]"
          >
            Sync
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-[#e9d8a6] bg-[#fef9e7] p-4 text-sm text-[#7c4a03]">
          {error}
        </div>
      )}

      {incident && (
        <div className="space-y-4 border border-[#dfddd4] bg-white p-6">
          <div className="flex items-center justify-between border-b border-[#efeee9] pb-3">
            <span className="font-mono text-sm font-semibold text-[#141413]">
              {incident.id} · {incident.type}
            </span>
            <span className="bg-[#c81e1e] px-2.5 py-0.5 font-mono text-xs font-semibold text-white tabular-nums">
              SEV {incident.severity}/5
            </span>
          </div>

          {orders.length === 0 ? (
            <p className="text-sm text-[#5c5b57]">
              No dispatch orders assigned to this incident yet.
            </p>
          ) : (
            <div className="divide-y divide-[#efeee9] border border-[#dfddd4]">
              {orders.map((o) => (
                <div
                  key={o.id}
                  className="flex items-center justify-between p-4 text-sm"
                >
                  <div>
                    <p className="font-mono font-semibold uppercase text-[#141413]">
                      {o.responderType} ({o.channel})
                    </p>
                    <p className="font-mono text-xs text-[#5c5b57]">
                      STATUS {o.status} · KEY {o.dispatchKey}
                    </p>
                  </div>
                  {o.status === "SENT" ? (
                    <button
                      onClick={() => void acknowledge(o.id)}
                      className="bg-[#047857] px-3.5 py-2 font-mono text-xs font-semibold uppercase text-white hover:bg-[#065f46]"
                    >
                      Acknowledge
                    </button>
                  ) : (
                    <span className="border border-[#dfddd4] bg-[#faf9f5] px-2.5 py-1 font-mono text-xs font-semibold text-[#141413]">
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
