"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { GraphNode, Venue } from "@/domain/types";

export default function KioskPage() {
  const router = useRouter();
  const [venues, setVenues] = useState<Venue[]>([
    { id: "V-1", name: "Grand Horizon Hotel", venueType: "HOTEL", autoApproveProposals: false },
    { id: "V-2", name: "Metro Convention Center", venueType: "STADIUM", autoApproveProposals: false },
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
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/venues?venueId=${encodeURIComponent(venueId)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (Array.isArray(data.venues) && data.venues.length > 0) {
          setVenues(data.venues);
        }
        const roomNodes = (data.graph?.nodes ?? []).filter(
          (n: GraphNode) => n.nodeType === "ROOM"
        );
        setRooms(roomNodes);
        if (roomNodes.length > 0) {
          setRoomCode((prev) =>
            roomNodes.some((r: GraphNode) => r.code === prev)
              ? prev
              : roomNodes[0].code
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
          venueId,
          name,
          roomCode,
          mobilityFlag,
          qrCode: qrCode.trim() || undefined,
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
          roomCode: data.guest.roomCode,
        })
      );

      setIssued({
        guestId: data.guest.id,
        token: data.token,
        roomCode: data.guest.roomCode,
        name: data.guest.name,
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
          01 // GUEST ONBOARDING (FR-01)
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#141413]">
          Guest Check-in Kiosk
        </h1>
        <p className="mt-1 text-sm text-[#5c5b57]">
          Bind a guest pass to a venue, room, and accessibility profile.
        </p>
      </div>

      <form
        onSubmit={handleCheckIn}
        className="space-y-5 border border-[#dfddd4] bg-white p-6"
      >
        <div>
          <label className="block font-mono text-xs font-medium uppercase tracking-wider text-[#5c5b57]">
            Venue
          </label>
          <select
            value={venueId}
            onChange={(e) => setVenueId(e.target.value)}
            className="mt-1.5 w-full border border-[#dfddd4] bg-[#faf9f5] px-3 py-2 text-sm text-[#141413] focus:border-[#141413] focus:outline-none"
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
            <label className="block font-mono text-xs font-medium uppercase tracking-wider text-[#5c5b57]">
              Guest Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Aarav Sharma"
              className="mt-1.5 w-full border border-[#dfddd4] bg-[#faf9f5] px-3 py-2 text-sm text-[#141413] focus:border-[#141413] focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-mono text-xs font-medium uppercase tracking-wider text-[#5c5b57]">
              Room / Zone
            </label>
            <select
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value)}
              className="mt-1.5 w-full border border-[#dfddd4] bg-[#faf9f5] px-3 py-2 text-sm text-[#141413] focus:border-[#141413] focus:outline-none"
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
          <label className="block font-mono text-xs font-medium uppercase tracking-wider text-[#5c5b57]">
            QR Pass Code (Optional)
          </label>
          <input
            type="text"
            value={qrCode}
            onChange={(e) => setQrCode(e.target.value)}
            placeholder="Re-scan existing QR code for idempotent pass retrieval"
            className="mt-1.5 w-full border border-[#dfddd4] bg-[#faf9f5] px-3 py-2 text-sm text-[#141413] focus:border-[#141413] focus:outline-none"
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
          <div className="border border-[#c81e1e] bg-[#fef2f2] p-3 text-sm text-[#991b1b]">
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
        <div className="space-y-4 border border-[#047857] bg-white p-5">
          <div className="flex items-center justify-between border-b border-[#efeee9] pb-3">
            <span className="font-mono text-xs font-semibold uppercase text-[#047857]">
              PASS ISSUED // CHECKED_IN
            </span>
            <span className="font-mono text-xs text-[#5c5b57]">
              {issued.roomCode}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 font-mono text-xs">
            <div>
              <span className="text-[#5c5b57]">GUEST:</span>{" "}
              <span className="text-[#141413]">{issued.name}</span>
            </div>
            <div>
              <span className="text-[#5c5b57]">ID:</span>{" "}
              <span className="text-[#141413]">{issued.guestId}</span>
            </div>
          </div>
          <button
            onClick={() => router.push("/guest")}
            className="w-full bg-[#047857] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#065f46]"
          >
            Open Guest Emergency Portal →
          </button>
        </div>
      )}
    </div>
  );
}
