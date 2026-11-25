import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { GraphNode, Venue } from "../types";

export function KioskPage() {
  const navigate = useNavigate();
  const [venues, setVenues] = useState<Venue[]>([
    { id: "V-1", name: "Grand Horizon Hotel", venue_type: "HOTEL", auto_approve_proposals: false },
    { id: "V-2", name: "Metro Convention Center", venue_type: "STADIUM", auto_approve_proposals: false },
  ]);
  const [venueId, setVenueId] = useState("V-1");
  const [rooms, setRooms] = useState<GraphNode[]>([]);
  const [name, setName] = useState("");
  const [roomCode, setRoomCode] = useState("R305");
  const [mobilityFlag, setMobilityFlag] = useState(false);
  const [qrCode, setQrCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<{
    guestId: string;
    token: string;
    roomCode: string;
    name: string;
    mobilityFlag: boolean;
    floor: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/venues?venue_id=${encodeURIComponent(venueId)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (Array.isArray(data.venues) && data.venues.length > 0) {
          setVenues(data.venues);
        }
        const roomNodes = (data.graph?.nodes ?? []).filter(
          (n: GraphNode) => n.node_type === "ROOM"
        );
        setRooms(roomNodes);
        if (roomNodes.length > 0) {
          setRoomCode((prev) =>
            roomNodes.some((r: GraphNode) => r.code === prev) ? prev : roomNodes[0].code
          );
        }
      })
      .catch(() => {
        if (active) setError("Failed to load venue configuration");
      });
    return () => {
      active = false;
    };
  }, [venueId]);

  async function handleCheckIn(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/guest/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          venue_id: venueId,
          name,
          room_code: roomCode,
          mobility_flag: mobilityFlag,
          qr_code: qrCode.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Check-in failed");
        return;
      }

      localStorage.setItem(
        "resqroute_guest_session",
        JSON.stringify({
          venueId,
          guestId: data.guest.id,
          token: data.token,
          name: data.guest.name,
          roomCode: data.guest.room_code,
        })
      );

      setIssued({
        guestId: data.guest.id,
        token: data.token,
        roomCode: data.guest.room_code,
        name: data.guest.name,
        mobilityFlag: Boolean(data.guest.mobility_flag),
        floor: Number(data.guest.floor ?? 1),
      });
    } catch {
      setError("Network error during check-in");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="border-b border-[#dfddd4] pb-4">
        <p className="font-mono text-[11px] uppercase tracking-wider text-[#5c5b57]">
          01 · GUEST ONBOARDING (FR-01)
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#141413]">
          Guest Check-in Kiosk
        </h1>
        <p className="mt-1 text-sm text-[#5c5b57]">
          Bind a guest pass to a venue, room, and accessibility profile.
        </p>
      </div>

      <form onSubmit={handleCheckIn} className="space-y-5 border border-[#dfddd4] bg-white p-6">
        <div>
          <label
            htmlFor="kiosk-venue"
            className="block font-mono text-xs font-medium uppercase tracking-wider text-[#5c5b57]"
          >
            Venue
          </label>
          <select
            id="kiosk-venue"
            value={venueId}
            onChange={(e) => setVenueId(e.target.value)}
            className="mt-1.5 w-full border border-[#dfddd4] bg-[#faf9f5] px-3 py-2 text-sm text-[#141413]"
          >
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.id})
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="kiosk-name"
              className="block font-mono text-xs font-medium uppercase tracking-wider text-[#5c5b57]"
            >
              Guest Name
            </label>
            <input
              id="kiosk-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Aarav Sharma"
              className="mt-1.5 w-full border border-[#dfddd4] bg-[#faf9f5] px-3 py-2 text-sm text-[#141413]"
            />
          </div>

          <div>
            <label
              htmlFor="kiosk-room"
              className="block font-mono text-xs font-medium uppercase tracking-wider text-[#5c5b57]"
            >
              Room / Zone
            </label>
            <select
              id="kiosk-room"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value)}
              className="mt-1.5 w-full border border-[#dfddd4] bg-[#faf9f5] px-3 py-2 text-sm text-[#141413]"
            >
              {rooms.length > 0 ? (
                rooms.map((r) => (
                  <option key={r.id} value={r.code}>
                    {r.code} — {r.name} (F{r.floor})
                  </option>
                ))
              ) : (
                <option value={roomCode}>{roomCode}</option>
              )}
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="kiosk-qr"
            className="block font-mono text-xs font-medium uppercase tracking-wider text-[#5c5b57]"
          >
            QR Pass Code (Optional)
          </label>
          <input
            id="kiosk-qr"
            type="text"
            value={qrCode}
            onChange={(e) => setQrCode(e.target.value)}
            placeholder="Re-scan existing QR code for idempotent pass retrieval"
            className="mt-1.5 w-full border border-[#dfddd4] bg-[#faf9f5] px-3 py-2 text-sm text-[#141413]"
          />
        </div>

        <label className="flex cursor-pointer items-start gap-3 border border-[#dfddd4] bg-[#faf9f5] p-3.5">
          <input
            type="checkbox"
            checked={mobilityFlag}
            onChange={(e) => setMobilityFlag(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#141413]"
          />
          <div>
            <span className="block text-sm font-medium text-[#141413]">
              Step-free / wheelchair accessibility required
            </span>
            <span className="block text-xs text-[#5c5b57]">
              Evacuation router will exclude all stairwells for this guest.
            </span>
          </div>
        </label>

        {error && (
          <div role="alert" className="border border-[#c81e1e] bg-[#fef2f2] p-3 text-sm text-[#991b1b]">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full bg-[#141413] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-white transition-colors hover:bg-[#2c2c2a] disabled:opacity-50"
        >
          {loading ? "Issuing Pass..." : "Check In & Issue Guest Pass"}
        </button>
      </form>

      {issued && (
        <div
          aria-live="polite"
          className="space-y-4 border-2 border-[#047857] bg-white p-5"
        >
          <div className="flex items-center justify-between border-b border-[#efeee9] pb-3">
            <div>
              <span className="font-mono text-xs font-semibold uppercase text-[#047857]">
                BOARDING / EMERGENCY PASS · CHECKED_IN
              </span>
              <p className="mt-0.5 text-base font-semibold text-[#141413]">
                {issued.name}
              </p>
            </div>
            <svg viewBox="0 0 24 24" className="h-10 w-10 border border-[#dfddd4] bg-[#faf9f5] p-1" aria-hidden="true">
              <rect x="2" y="2" width="7" height="7" fill="#141413" />
              <rect x="15" y="2" width="7" height="7" fill="#141413" />
              <rect x="2" y="15" width="7" height="7" fill="#141413" />
              <rect x="11" y="11" width="4" height="4" fill="#141413" />
              <rect x="17" y="15" width="5" height="7" fill="#141413" />
            </svg>
          </div>
          <div className="grid grid-cols-3 gap-2 font-mono text-xs">
            <div className="border border-[#efeee9] bg-[#faf9f5] p-2">
              <span className="block text-[10px] text-[#5c5b57]">ROOM</span>
              <span className="font-semibold text-[#141413]">{issued.roomCode}</span>
            </div>
            <div className="border border-[#efeee9] bg-[#faf9f5] p-2">
              <span className="block text-[10px] text-[#5c5b57]">FLOOR</span>
              <span className="font-semibold text-[#141413] tabular-nums">F{issued.floor}</span>
            </div>
            <div className="border border-[#efeee9] bg-[#faf9f5] p-2">
              <span className="block text-[10px] text-[#5c5b57]">MOBILITY</span>
              <span className="font-semibold text-[#141413]">
                {issued.mobilityFlag ? "STEP-FREE" : "STANDARD"}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => navigate("/guest")}
              className="flex-1 bg-[#047857] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#065f46]"
            >
              Open Guest Emergency Portal →
            </button>
            <button
              type="button"
              onClick={() => {
                setIssued(null);
                setName("");
                setQrCode("");
              }}
              className="border border-[#dfddd4] bg-[#faf9f5] px-4 py-2.5 font-mono text-xs uppercase text-[#141413] hover:bg-[#efeee9]"
            >
              Reset
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
