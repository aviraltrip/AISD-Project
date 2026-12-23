"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Mic, Navigation, PhoneCall, RefreshCw, Send } from "lucide-react";
import { FloorPlanSvg } from "@/components/FloorPlanSvg";
import { StatusBadge } from "@/components/StatusBadge";
import type { DistressSignal, GraphEdge, GraphNode, Hazard, Incident, RoutePlan } from "@/domain/types";

interface Helpline {
  name: string;
  type: string;
  phone: string;
}

const PRESETS = [
  { lang: "EN", text: "Smoke and fire in corridor outside Room 305" },
  { lang: "HI", text: "मेरे कमरे में आग लगी है और धुआं है" },
  { lang: "KN", text: "ಕೊಠಡಿಯಲ್ಲಿ ಬೆಂಕಿ ಮತ್ತು ಹೊಗೆ ಇದೆ" },
];

export default function GuestPortalPage() {
  const [guestId, setGuestId] = useState("");
  const [venueId, setVenueId] = useState("V-1");
  const [token, setToken] = useState("");

  const [text, setText] = useState("Smoke in corridor near R305");
  const [voiceDuration, setVoiceDuration] = useState(12);
  const [signals, setSignals] = useState<DistressSignal[]>([]);
  const [activeIncident, setActiveIncident] = useState<Incident | null>(null);
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [routePlan, setRoutePlan] = useState<RoutePlan | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [helplines, setHelplines] = useState<Helpline[]>([]);
  const [banner, setBanner] = useState<string | null>(null);

  const refreshState = useCallback(async (vId: string, gId: string, tok: string) => {
    if (!tok || !gId) return;
    const [venueData, sigData, helpData] = await Promise.all([
      fetch(`/api/venues?venueId=${encodeURIComponent(vId)}`).then((r) => r.json()),
      fetch(`/api/distress?venueId=${encodeURIComponent(vId)}&guestId=${encodeURIComponent(gId)}`, {
        headers: { Authorization: `Bearer ${tok}` },
      }).then((r) => r.json()),
      fetch(`/api/helplines?venueId=${encodeURIComponent(vId)}`).then((r) => r.json()),
    ]);

    setNodes(venueData.graph?.nodes ?? []);
    setEdges(venueData.graph?.edges ?? []);
    const inc: Incident | null = venueData.activeIncident ?? null;
    setActiveIncident(inc);
    setSignals(sigData.signals ?? []);
    setHelplines(helpData.helplines ?? []);

    if (inc) {
      const [hazRes, rtRes] = await Promise.all([
        fetch(`/api/hazards?venueId=${encodeURIComponent(vId)}&incidentId=${encodeURIComponent(inc.id)}`, {
          headers: { Authorization: `Bearer ${tok}` },
        }).then((r) => r.json()),
        fetch(
          `/api/routes?venueId=${encodeURIComponent(vId)}&incidentId=${encodeURIComponent(inc.id)}&guestId=${encodeURIComponent(gId)}`,
          { headers: { Authorization: `Bearer ${tok}` } },
        ),
      ]);
      setHazards(hazRes.hazards ?? []);
      const rtData = await rtRes.json();
      if (rtRes.ok) {
        setRoutePlan(rtData.routePlan);
        setRouteError(null);
      } else {
        setRoutePlan(null);
        setRouteError(rtData.error ?? "No safe evacuation route available");
      }
    } else {
      setHazards([]);
      setRoutePlan(null);
      setRouteError(null);
    }
  }, []);

  useEffect(() => {
    const tok = localStorage.getItem("resq_guest_token") ?? "";
    const gId = localStorage.getItem("resq_guest_id") ?? "";
    const vId = localStorage.getItem("resq_venue_id") ?? "V-1";
    setToken(tok);
    setGuestId(gId);
    setVenueId(vId);
    if (tok && gId) {
      void refreshState(vId, gId, tok);
    }
  }, [refreshState]);

  async function submitSignal(type: "SOS" | "TEXT" | "VOICE") {
    if (!token || !guestId) return;
    setBanner(null);
    const body: Record<string, unknown> = { venueId, guestId, type };
    if (type === "TEXT") body.rawText = text;
    if (type === "VOICE") {
      body.audioRef = `local://voice-fire-${Date.now()}.wav`;
      body.audioDurationSec = voiceDuration;
    }

    const res = await fetch("/api/distress", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "Idempotency-Key": `ui-${type}-${Date.now()}`,
      },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner(data.error ?? "Failed to submit distress signal");
      return;
    }
    setBanner(`Signal ${data.signal.id} persisted (${data.signal.triageStatus})`);
    setTimeout(() => void refreshState(venueId, guestId, token), 350);
  }

  if (!token || !guestId) {
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-slate-200 bg-white p-6 text-center shadow-xs space-y-3">
        <h1 className="text-lg font-semibold text-slate-900">No Active Guest Session</h1>
        <p className="text-xs text-slate-600">
          Check in at the Kiosk first to receive a venue-bound guest pass and HMAC token.
        </p>
        <Link
          href="/kiosk"
          className="inline-flex items-center rounded-md bg-rose-600 px-4 py-2 text-xs font-medium text-white hover:bg-rose-700"
        >
          Go to Check-in Kiosk
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-5 py-4 shadow-xs">
        <div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500">
            <span>GUEST PORTAL</span>
            <span>·</span>
            <span>{venueId}</span>
            <span>·</span>
            <span>{guestId}</span>
          </div>
          <h1 className="mt-0.5 text-lg font-semibold text-slate-900">Emergency Distress &amp; Live Evacuation Route</h1>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge
            label={activeIncident ? `INCIDENT ${activeIncident.type} (SEV ${activeIncident.severity})` : "NO ACTIVE INCIDENT"}
            tone={activeIncident ? "danger" : "success"}
          />
          <button
            onClick={() => void refreshState(venueId, guestId, token)}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div className="rounded-md border border-sky-200 bg-sky-50 px-4 py-2.5 font-mono text-xs text-sky-800">
          {banner}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <button
              onClick={() => void submitSignal("SOS")}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-rose-600 py-3 text-sm font-semibold text-white transition hover:bg-rose-700"
            >
              <AlertTriangle className="h-4 w-4" /> ONE-TAP SOS EMERGENCY
            </button>

            <div className="border-t border-slate-200 pt-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase text-slate-500">Multilingual Text Distress</span>
                <div className="flex gap-1">
                  {PRESETS.map((p) => (
                    <button
                      key={p.lang}
                      type="button"
                      onClick={() => setText(p.text)}
                      className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-[10px] text-slate-700 hover:bg-slate-100"
                    >
                      {p.lang}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={2}
                className="w-full rounded-md border border-slate-300 bg-white p-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
              />
              <button
                onClick={() => void submitSignal("TEXT")}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100"
              >
                <Send className="h-3.5 w-3.5" /> Submit Text Signal
              </button>
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-2.5">
              <div className="flex items-center justify-between font-mono text-[11px] text-slate-500">
                <span>VOICE DISTRESS</span>
                <span>{voiceDuration}s / 60s</span>
              </div>
              <input
                type="range"
                min={1}
                max={60}
                value={voiceDuration}
                onChange={(e) => setVoiceDuration(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
              <button
                onClick={() => void submitSignal("VOICE")}
                className="inline-flex items-center gap-1.5 rounded-md border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-medium text-sky-900 hover:bg-sky-100"
              >
                <Mic className="h-3.5 w-3.5" /> Submit Voice Distress ({voiceDuration}s)
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="mb-3 flex items-center gap-2 font-mono text-xs uppercase text-slate-700">
              <PhoneCall className="h-3.5 w-3.5 text-emerald-600" /> Emergency Helplines
            </h2>
            <div className="divide-y divide-slate-200">
              {helplines.map((h, i) => (
                <div key={i} className="flex items-center justify-between py-2 text-xs">
                  <span className="text-slate-700">{h.name}</span>
                  <span className="font-mono font-medium text-emerald-700">{h.phone}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Navigation className="h-4 w-4 text-emerald-600" /> Live Evacuation Route
              </h2>
              {routePlan && (
                <span className="font-mono text-xs font-medium text-emerald-700">
                  v{routePlan.version} · {routePlan.totalCost}m total
                </span>
              )}
            </div>

            {routeError && (
              <div className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                <strong className="font-mono">NO_SAFE_ROUTE:</strong> {routeError}
              </div>
            )}

            {routePlan && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 font-mono text-xs font-medium text-emerald-800">
                {routePlan.pathJson.join("  →  ")}
              </div>
            )}

            {!activeIncident && (
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                No active incident in {venueId}. Route computation activates automatically when Staff raises an alarm.
              </div>
            )}

            {nodes.length > 0 && (
              <FloorPlanSvg
                nodes={nodes}
                edges={edges}
                hazards={hazards}
                routePath={routePlan?.pathJson ?? []}
                originCode={routePlan?.pathJson?.[0]}
              />
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Your Submitted Distress Signals</h2>
            {signals.length === 0 ? (
              <p className="text-xs text-slate-500">No signals submitted yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 font-mono text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">ID</th>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Cat / Sev</th>
                      <th className="py-2">Payload / Transcript</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {signals.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2 pr-3 font-mono text-slate-700">{s.id}</td>
                        <td className="py-2 pr-3 font-mono text-slate-700">{s.type}</td>
                        <td className="py-2 pr-3">
                          <StatusBadge label={s.triageStatus} />
                        </td>
                        <td className="py-2 pr-3 font-mono text-slate-900">
                          {s.category} · S{s.severity}
                        </td>
                        <td className="py-2 text-slate-600">{s.transcript ?? s.rawText ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
