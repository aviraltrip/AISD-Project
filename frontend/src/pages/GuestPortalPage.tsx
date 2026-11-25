import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FloorPlanSvg } from "../components/FloorPlanSvg";
import {
  DistressSignal,
  GraphEdge,
  GraphNode,
  Guest,
  Hazard,
  Incident,
  RoutePlan,
} from "../types";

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

export function GuestPortalPage() {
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
  const [sseConnected, setSseConnected] = useState(false);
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
          `/api/guest/status?venue_id=${encodeURIComponent(
            session.venueId
          )}&guest_id=${encodeURIComponent(session.guestId)}`,
          { headers: { Authorization: `Bearer ${session.token}` } }
        ),
        fetch(`/api/venues?venue_id=${encodeURIComponent(session.venueId)}`),
        fetch(
          `/api/guest/route?venue_id=${encodeURIComponent(
            session.venueId
          )}&guest_id=${encodeURIComponent(session.guestId)}`,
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
    const sse = new EventSource(
      `/api/events/stream?venue_id=${encodeURIComponent(session.venueId)}`
    );
    sse.onopen = () => setSseConnected(true);
    sse.onerror = () => setSseConnected(false);
    sse.onmessage = () => void refreshState();
    return () => sse.close();
  }, [session, refreshState]);

  async function submitSignal(
    type: "SOS" | "TEXT" | "VOICE",
    payload: { raw_text?: string; audio_ref?: string; audio_duration_sec?: number }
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
          venue_id: session.venueId,
          guest_id: session.guestId,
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
        `Signal persisted (${data.signal.triage_status}, provisional severity ${data.signal.provisional_severity}/5). Staff notified.`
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
      <div className="mx-auto max-w-lg space-y-4 border border-[#dfddd4] bg-white p-8 text-center">
        <p className="font-mono text-xs uppercase tracking-wider text-[#5c5b57]">
          NO ACTIVE GUEST PASS
        </p>
        <h1 className="text-xl font-semibold text-[#141413]">Check-In Required</h1>
        <p className="text-sm text-[#5c5b57]">
          Check in at the kiosk first to receive a venue-scoped guest pass.
        </p>
        <Link
          to="/kiosk"
          className="inline-block bg-[#141413] px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#2c2c2a]"
        >
          Go to Check-in Kiosk
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border border-[#dfddd4] bg-white p-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#5c5b57]">
            02 · GUEST PORTAL
          </p>
          <h1 className="text-xl font-semibold text-[#141413]">
            {guest?.name ?? session.name}
          </h1>
          <p className="mt-0.5 font-mono text-xs text-[#5c5b57]">
            VENUE {session.venueId} · ROOM {guest?.room_code ?? session.roomCode} · STATUS{" "}
            <span className="font-semibold text-[#141413]">
              {guest?.status ?? "CHECKED_IN"}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-[11px] text-[#5c5b57]">
            {sseConnected ? "LIVE SSE" : "CONNECTING"}
          </span>
          <button
            onClick={() => void refreshState()}
            className="border border-[#dfddd4] bg-[#faf9f5] px-3 py-1.5 font-mono text-xs uppercase text-[#141413] hover:bg-[#efeee9]"
          >
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="border border-[#c81e1e] bg-[#fef2f2] p-3 text-sm text-[#991b1b]">
          {error}
        </div>
      )}
      {feedback && (
        <div role="status" aria-live="polite" className="border border-[#047857] bg-[#ecfdf5] p-3 text-sm text-[#065f46]">
          {feedback}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-5 border border-[#dfddd4] bg-white p-6">
          <div className="flex items-center justify-between border-b border-[#efeee9] pb-3">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#141413]">
              Distress Ingestion (Persist-First)
            </h2>
            <span className="font-mono text-[11px] text-[#5c5b57]">FR-02</span>
          </div>

          <button
            disabled={submitting}
            onClick={() => void submitSignal("SOS", {})}
            className="w-full bg-[#c81e1e] px-6 py-4 font-mono text-sm font-semibold uppercase tracking-wider text-white transition-colors hover:bg-[#991b1b] disabled:opacity-50"
          >
            Trigger One-Tap Emergency SOS
          </button>

          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between font-mono text-[11px] text-[#5c5b57]">
              <span>MULTILINGUAL TEXT (EN / HI / KN)</span>
              <span className="tabular-nums">{Array.from(textInput).length} / 1000</span>
            </div>
            <textarea
              rows={3}
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Describe your emergency in English, Hindi, or Kannada..."
              className="w-full border border-[#dfddd4] bg-[#faf9f5] p-3 text-sm text-[#141413]"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setTextInput("Smoke in my room")}
                className="border border-[#dfddd4] bg-[#faf9f5] px-2.5 py-1 font-mono text-[11px] text-[#5c5b57] hover:text-[#141413]"
              >
                EN Sample
              </button>
              <button
                type="button"
                onClick={() => setTextInput("मेरे कमरे में आग लगी है")}
                className="border border-[#dfddd4] bg-[#faf9f5] px-2.5 py-1 font-mono text-[11px] text-[#5c5b57] hover:text-[#141413]"
              >
                HI Sample
              </button>
              <button
                type="button"
                onClick={() => setTextInput("ನನ್ನ ಕೋಣೆಯಲ್ಲಿ ಬೆಂಕಿ ಇದೆ")}
                className="border border-[#dfddd4] bg-[#faf9f5] px-2.5 py-1 font-mono text-[11px] text-[#5c5b57] hover:text-[#141413]"
              >
                KN Sample
              </button>
              <button
                type="button"
                disabled={submitting || !textInput.trim()}
                onClick={() => void submitSignal("TEXT", { raw_text: textInput })}
                className="ml-auto bg-[#141413] px-4 py-1.5 font-mono text-xs font-semibold uppercase text-white hover:bg-[#2c2c2a] disabled:opacity-40"
              >
                Send Text
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3 border-t border-[#efeee9] pt-4">
            <span className="font-mono text-[11px] uppercase text-[#5c5b57]">
              Voice Clip (s):
            </span>
            <input
              type="number"
              min={1}
              max={60}
              value={voiceDuration}
              onChange={(e) => setVoiceDuration(e.target.value)}
              className="w-20 border border-[#dfddd4] bg-[#faf9f5] px-2 py-1 font-mono text-xs text-[#141413] tabular-nums"
            />
            <button
              type="button"
              disabled={submitting}
              onClick={() =>
                void submitSignal("VOICE", {
                  audio_ref: `voice://${session.guestId}-${Date.now()}.wav`,
                  audio_duration_sec: Number(voiceDuration),
                })
              }
              className="ml-auto border border-[#141413] bg-white px-3 py-1.5 font-mono text-xs font-semibold uppercase text-[#141413] hover:bg-[#f7f6f2] disabled:opacity-50"
            >
              Submit Voice
            </button>
          </div>
        </div>

        <div className="space-y-4 border border-[#dfddd4] bg-white p-6">
          <div className="flex items-center justify-between border-b border-[#efeee9] pb-3">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#141413]">
              Evacuation Route
            </h2>
            {activeIncident ? (
              <span className="border border-[#c81e1e] bg-[#fef2f2] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#991b1b]">
                {activeIncident.type} · PLAN v{activeIncident.route_version}
              </span>
            ) : (
              <span className="font-mono text-[11px] text-[#5c5b57]">STANDBY</span>
            )}
          </div>

          {noSafeRoute ? (
            <div role="alert" className="border border-[#c81e1e] bg-[#fef2f2] p-4 text-sm text-[#991b1b]">
              <p className="font-mono text-xs font-semibold uppercase">
                NO SAFE EVACUATION ROUTE
              </p>
              <p className="mt-1 text-xs">
                Shelter in place and await emergency responders. Staff have been
                notified of your location.
              </p>
            </div>
          ) : routePlan ? (
            <div className="space-y-3 border border-[#047857] bg-[#ecfdf5] p-3.5">
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
                {routePlan.path.map((step, idx) => (
                  <span key={`${step}-${idx}`} className="flex items-center gap-1.5">
                    <span className="border border-[#047857] bg-white px-2 py-0.5 font-semibold text-[#065f46]">
                      {String(idx + 1).padStart(2, "0")} {step}
                    </span>
                    {idx < routePlan.path.length - 1 && (
                      <span className="text-[#047857]">→</span>
                    )}
                  </span>
                ))}
              </div>
              <p className="font-mono text-xs text-[#047857] tabular-nums">
                TOTAL DISTANCE {routePlan.total_cost}m · PLAN v{routePlan.version}
              </p>
            </div>
          ) : (
            <p className="text-sm text-[#5c5b57]">
              No active incident. Your route computes automatically when an incident
              is raised.
            </p>
          )}

          <FloorPlanSvg
            nodes={graph.nodes}
            edges={graph.edges}
            hazards={hazards}
            routePath={routePlan?.path ?? []}
          />

          <div className="space-y-2 border-t border-[#efeee9] pt-3">
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#5c5b57]">
              Emergency Helplines
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {helplines.slice(0, 4).map((h, i) => (
                <div
                  key={`${h.name}-${i}`}
                  className="border border-[#dfddd4] bg-[#faf9f5] px-3 py-2 text-xs"
                >
                  <p className="font-medium text-[#141413]">{h.name}</p>
                  <p className="font-mono text-[#047857]">{h.phone}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="border border-[#dfddd4] bg-white p-6">
        <h2 className="mb-3 font-mono text-xs font-semibold uppercase tracking-wider text-[#141413]">
          Signal History ({signals.length})
        </h2>
        {signals.length === 0 ? (
          <p className="text-sm text-[#5c5b57]">No signals submitted yet.</p>
        ) : (
          <div className="divide-y divide-[#efeee9] border border-[#dfddd4]">
            {signals.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold text-[#141413]">{s.type}</span>{" "}
                  ·{" "}
                  <span className="text-[#5c5b57]">
                    {s.raw_text ?? s.audio_ref ?? "One-tap SOS"}
                  </span>
                </div>
                <div className="flex items-center gap-2 font-mono">
                  <span className="border border-[#dfddd4] bg-[#faf9f5] px-2 py-0.5 text-[#141413]">
                    {s.category} · SEV {s.severity}/5
                  </span>
                  <span
                    className={`px-2 py-0.5 font-semibold ${
                      s.triage_status === "ENRICHED"
                        ? "bg-[#ecfdf5] text-[#047857]"
                        : s.triage_status === "FALLBACK"
                        ? "bg-[#fef9e7] text-[#b45309]"
                        : "bg-[#f7f6f2] text-[#5c5b57]"
                    }`}
                  >
                    {s.triage_status === "PENDING"
                      ? "PENDING (PROVISIONAL)"
                      : s.triage_status}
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
