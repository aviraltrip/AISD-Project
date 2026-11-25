"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertOctagon,
  Mic,
  PhoneCall,
  RefreshCw,
  Route,
  Send,
  Siren,
} from "lucide-react";
import { FloorPlanSvg } from "@/components/FloorPlanSvg";
import {
  DistressSignal,
  GraphEdge,
  GraphNode,
  Guest,
  Hazard,
  Incident,
  RoutePlan,
} from "@/domain/types";

interface GuestSession {
  venueId: string;
  guestId: string;
  token: string;
  name: string;
  roomCode: string;
}

interface Helpline {
  name: string;
  type: string;
  phone: string;
}

export default function GuestPortalPage() {
  const [session, setSession] = useState<GuestSession | null>(null);
  const [guest, setGuest] = useState<Guest | null>(null);
  const [signals, setSignals] = useState<DistressSignal[]>([]);
  const [activeIncident, setActiveIncident] = useState<Incident | null>(null);
  const [routePlan, setRoutePlan] = useState<RoutePlan | null>(null);
  const [noSafeRoute, setNoSafeRoute] = useState(false);
  const [helplines, setHelplines] = useState<Helpline[]>([]);
  const [graph, setGraph] = useState<{ nodes: GraphNode[]; edges: GraphEdge[] }>({
    nodes: [],
    edges: [],
  });
  const [hazards] = useState<Hazard[]>([]);
  const [textInput, setTextInput] = useState("");
  const [voiceDuration, setVoiceDuration] = useState("10");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const raw = localStorage.getItem("resqroute_guest_session");
    if (raw) {
      try {
        setSession(JSON.parse(raw) as GuestSession);
      } catch {
        setSession(null);
      }
    }
  }, []);

  const refreshState = useCallback(async () => {
    if (!session) return;
    try {
      const [statusRes, venueRes, routeRes] = await Promise.all([
        fetch(
          `/api/guest/status?venueId=${encodeURIComponent(
            session.venueId
          )}&guestId=${encodeURIComponent(session.guestId)}`,
          { headers: { Authorization: `Bearer ${session.token}` } }
        ),
        fetch(`/api/venues?venueId=${encodeURIComponent(session.venueId)}`),
        fetch(
          `/api/guest/route?venueId=${encodeURIComponent(
            session.venueId
          )}&guestId=${encodeURIComponent(session.guestId)}`,
          { headers: { Authorization: `Bearer ${session.token}` } }
        ),
      ]);

      if (statusRes.ok) {
        const statusData = await statusRes.json();
        setGuest(statusData.guest);
        setSignals(statusData.signals ?? []);
        setActiveIncident(statusData.activeIncident ?? null);
      }
      if (venueRes.ok) {
        const venueData = await venueRes.json();
        setGraph(venueData.graph ?? { nodes: [], edges: [] });
      }
      const routeData = await routeRes.json();
      if (routeRes.status === 422 && routeData.code === "NO_SAFE_ROUTE") {
        setNoSafeRoute(true);
        setRoutePlan(null);
      } else if (routeRes.ok) {
        setNoSafeRoute(false);
        setRoutePlan(routeData.routePlan ?? null);
        setHelplines(routeData.helplines ?? []);
      }
    } catch {
      setError("Unable to refresh guest state");
    }
  }, [session]);

  useEffect(() => {
    if (!session) return;
    void refreshState();
    const timer = setInterval(() => void refreshState(), 5000);
    return () => clearInterval(timer);
  }, [session, refreshState]);

  async function submitSignal(
    type: "SOS" | "TEXT" | "VOICE",
    payload: { rawText?: string; audioRef?: string; audioDurationSec?: number }
  ) {
    if (!session) return;
    setSubmitting(true);
    setError(null);
    setFeedback(null);

    const idempotencyKey = `web-${session.guestId}-${Date.now()}`;
    try {
      const res = await fetch("/api/guest/distress", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.token}`,
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          venueId: session.venueId,
          guestId: session.guestId,
          type,
          ...payload,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to send distress signal");
        return;
      }
      setFeedback(
        `Signal persisted (${data.signal.triageStatus}, provisional severity ${data.signal.provisionalSeverity}/5). Staff notified.`
      );
      if (type === "TEXT") setTextInput("");
      await refreshState();
    } catch {
      setError("Network error sending distress signal");
    } finally {
      setSubmitting(false);
    }
  }

  if (!session) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-slate-800 bg-slate-900/70 p-8 text-center space-y-4">
        <Siren className="mx-auto h-10 w-10 text-rose-500" />
        <h1 className="text-xl font-bold text-white">No Guest Pass Found</h1>
        <p className="text-sm text-slate-400">
          Please check in at the kiosk first to receive your venue-scoped guest
          token.
        </p>
        <Link
          href="/kiosk"
          className="inline-block rounded-lg bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-rose-500"
        >
          Go to Check-in Kiosk
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div>
          <h1 className="text-xl font-bold text-white">
            Guest Portal — {guest?.name ?? session.name}
          </h1>
          <p className="text-xs text-slate-400">
            Venue: {session.venueId} · Room: {guest?.roomCode ?? session.roomCode}{" "}
            · Status:{" "}
            <span className="font-semibold text-amber-300">
              {guest?.status ?? "CHECKED_IN"}
            </span>
          </p>
        </div>
        <button
          onClick={() => void refreshState()}
          className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 p-3 text-sm text-rose-200">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 p-3 text-sm text-emerald-200">
          {feedback}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="font-semibold text-white">Send Distress Signal</h2>

          <button
            disabled={submitting}
            onClick={() => void submitSignal("SOS", {})}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-6 py-4 text-base font-bold text-white shadow-lg shadow-rose-900/40 transition hover:bg-rose-500 disabled:opacity-50"
          >
            <Siren className="h-6 w-6" />
            ONE-TAP EMERGENCY SOS
          </button>

          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Multilingual Text (EN / HI / KN)</span>
              <span>{Array.from(textInput).length} / 1000</span>
            </div>
            <textarea
              rows={3}
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Describe your emergency in English, Hindi, or Kannada..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm text-white"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setTextInput("Smoke in my room")}
                className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-300 hover:bg-slate-700"
              >
                EN Sample
              </button>
              <button
                type="button"
                onClick={() => setTextInput("मेरे कमरे में आग लगी है")}
                className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-300 hover:bg-slate-700"
              >
                HI Sample
              </button>
              <button
                type="button"
                onClick={() => setTextInput("ನನ್ನ ಕೋಣೆಯಲ್ಲಿ ಬೆಂಕಿ ಇದೆ")}
                className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-300 hover:bg-slate-700"
              >
                KN Sample
              </button>
              <button
                type="button"
                disabled={submitting || !textInput.trim()}
                onClick={() => void submitSignal("TEXT", { rawText: textInput })}
                className="ml-auto flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Send Text
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 border-t border-slate-800 pt-4">
            <Mic className="h-4 w-4 text-slate-400" />
            <input
              type="number"
              min={1}
              max={60}
              value={voiceDuration}
              onChange={(e) => setVoiceDuration(e.target.value)}
              className="w-20 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
            />
            <span className="text-xs text-slate-400">sec voice clip</span>
            <button
              type="button"
              disabled={submitting}
              onClick={() =>
                void submitSignal("VOICE", {
                  audioRef: `voice://${session.guestId}-${Date.now()}.wav`,
                  audioDurationSec: Number(voiceDuration),
                })
              }
              className="ml-auto rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              Send Voice Signal
            </button>
          </div>
        </div>

        <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-semibold text-white">
              <Route className="h-5 w-5 text-emerald-400" />
              Evacuation Route
            </h2>
            {activeIncident && (
              <span className="rounded bg-rose-500/20 px-2 py-0.5 text-xs font-semibold text-rose-300">
                {activeIncident.type} · v{activeIncident.routeVersion}
              </span>
            )}
          </div>

          {noSafeRoute ? (
            <div className="flex items-start gap-3 rounded-lg border border-rose-500/50 bg-rose-950/60 p-4 text-sm text-rose-200">
              <AlertOctagon className="h-5 w-5 shrink-0 text-rose-400" />
              <div>
                <p className="font-semibold">No Safe Route Available</p>
                <p className="text-xs text-rose-300">
                  Shelter in place and await emergency responders. Staff have
                  been alerted.
                </p>
              </div>
            </div>
          ) : routePlan ? (
            <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3">
              <p className="text-sm font-semibold text-emerald-300">
                {routePlan.path.join(" → ")}
              </p>
              <p className="text-xs text-slate-400">
                Total distance: {routePlan.totalCost}m · Plan version{" "}
                {routePlan.version}
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              No active incident. Evacuation route will appear automatically if
              an alarm is raised.
            </p>
          )}

          <FloorPlanSvg
            nodes={graph.nodes}
            edges={graph.edges}
            hazards={hazards}
            routePath={routePlan?.path ?? []}
          />

          <div className="space-y-2 border-t border-slate-800 pt-3">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <PhoneCall className="h-3.5 w-3.5" />
              Nearby Emergency Helplines
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {helplines.slice(0, 4).map((h, i) => (
                <div
                  key={`${h.name}-${i}`}
                  className="rounded border border-slate-800 bg-slate-950 px-3 py-2 text-xs"
                >
                  <p className="font-medium text-slate-200">{h.name}</p>
                  <p className="text-emerald-400">{h.phone}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <h2 className="mb-3 font-semibold text-white">Your Signal History</h2>
        {signals.length === 0 ? (
          <p className="text-sm text-slate-400">No signals submitted yet.</p>
        ) : (
          <div className="space-y-2">
            {signals.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs"
              >
                <div>
                  <span className="font-semibold text-white">{s.type}</span> ·{" "}
                  <span className="text-slate-300">
                    {s.rawText ?? s.audioRef ?? "One-tap SOS"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                    {s.category} (Sev {s.severity}/5)
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 font-semibold ${
                      s.triageStatus === "ENRICHED"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : s.triageStatus === "FALLBACK"
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-sky-500/20 text-sky-300"
                    }`}
                  >
                    {s.triageStatus === "PENDING"
                      ? "PENDING (PROVISIONAL)"
                      : s.triageStatus}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
