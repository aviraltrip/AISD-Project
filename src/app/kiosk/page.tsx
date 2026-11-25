"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, QrCode, Accessibility } from "lucide-react";
import { GraphNode, Venue } from "@/domain/types";

export default function KioskPage() {
  const router = useRouter();
  const [venues, setVenues] = useState<Venue[]>([]);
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
  } | null>(null);

  useEffect(() => {
    fetch(`/api/venues?venueId=${encodeURIComponent(venueId)}`)
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.venues)) setVenues(data.venues);
        const roomNodes = (data.graph?.nodes ?? []).filter(
          (n: GraphNode) => n.nodeType === "ROOM"
        );
        setRooms(roomNodes);
        if (roomNodes.length > 0 && !roomNodes.some((r: GraphNode) => r.code === roomCode)) {
          setRoomCode(roomNodes[0].code);
        }
      })
      .catch(() => setError("Failed to load venue configuration"));
  }, [venueId, roomCode]);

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
      });
    } catch {
      setError("Network error during check-in");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
          <QrCode className="h-6 w-6 text-rose-500" />
          Guest Check-in Kiosk
        </h1>
        <p className="text-sm text-slate-400">
          Register your room and accessibility needs to receive a venue-scoped
          emergency pass.
        </p>
      </div>

      <form
        onSubmit={handleCheckIn}
        className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-6"
      >
        <div>
          <label className="block text-sm font-medium text-slate-300">
            Venue
          </label>
          <select
            value={venueId}
            onChange={(e) => setVenueId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          >
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.id})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-300">
            Guest Name
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Aarav Sharma"
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-300">
            Room / Zone
          </label>
          <select
            value={roomCode}
            onChange={(e) => setRoomCode(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          >
            {rooms.map((r) => (
              <option key={r.id} value={r.code}>
                {r.code} — {r.name} (Floor {r.floor})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-300">
            Optional QR Pass Code
          </label>
          <input
            type="text"
            value={qrCode}
            onChange={(e) => setQrCode(e.target.value)}
            placeholder="Scan or enter QR code (for idempotent re-scan)"
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </div>

        <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
          <input
            type="checkbox"
            checked={mobilityFlag}
            onChange={(e) => setMobilityFlag(e.target.checked)}
            className="h-4 w-4 accent-rose-500"
          />
          <Accessibility className="h-5 w-5 text-sky-400" />
          <span className="text-sm text-slate-200">
            Step-free / wheelchair accessibility required (avoids stairs)
          </span>
        </label>

        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 p-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
        >
          {loading ? "Issuing Pass..." : "Check In & Issue Guest Pass"}
        </button>
      </form>

      {issued && (
        <div className="space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-5">
          <div className="flex items-center gap-2 text-emerald-300">
            <CheckCircle2 className="h-5 w-5" />
            <h2 className="font-semibold">Guest Pass Issued</h2>
          </div>
          <p className="text-xs text-slate-300">
            Guest ID: <code className="text-white">{issued.guestId}</code> ·
            Room: <code className="text-white">{issued.roomCode}</code>
          </p>
          <button
            onClick={() => router.push("/guest")}
            className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
          >
            Open Guest Emergency Portal →
          </button>
        </div>
      )}
    </div>
  );
}
