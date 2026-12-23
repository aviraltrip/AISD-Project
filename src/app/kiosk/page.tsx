"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, KeyRound, QrCode, UserCheck } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import type { GraphNode, Guest, Venue } from "@/domain/types";

export default function KioskPage() {
  const [venues, setVenues] = useState<Venue[]>([]);
  const [rooms, setRooms] = useState<GraphNode[]>([]);
  const [venueId, setVenueId] = useState("V-1");
  const [name, setName] = useState("Aarav Sharma");
  const [roomCode, setRoomCode] = useState("R305");
  const [mobilityFlag, setMobilityFlag] = useState(false);
  const [qrCode, setQrCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pass, setPass] = useState<{ guest: Guest; token: string } | null>(null);

  useEffect(() => {
    fetch(`/api/venues?venueId=${encodeURIComponent(venueId)}`)
      .then((r) => r.json())
      .then((d) => {
        setVenues(d.venues ?? []);
        const roomNodes = ((d.graph?.nodes ?? []) as GraphNode[]).filter((n) => n.nodeType === "ROOM");
        setRooms(roomNodes);
        if (roomNodes.length > 0 && !roomNodes.some((r) => r.code === roomCode)) {
          setRoomCode(roomNodes[0].code);
        }
      })
      .catch(() => {});
  }, [venueId]);

  async function handleCheckIn(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/guests/checkin", {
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
      localStorage.setItem("resq_guest_token", data.token);
      localStorage.setItem("resq_guest_id", data.guest.id);
      localStorage.setItem("resq_venue_id", venueId);
      setPass(data);
    } catch {
      setError("Network error while checking in");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-mono text-[11px] text-zinc-500">FR-01 · GUEST CHECK-IN &amp; IDENTITY</span>
          <h1 className="text-xl font-semibold text-white">Guest Check-in Kiosk</h1>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleCheckIn}
          className="space-y-4 rounded-lg border border-zinc-800 bg-[#0d121b] p-5 lg:col-span-7"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block font-mono text-[11px] uppercase text-zinc-400">Venue</label>
              <select
                value={venueId}
                onChange={(e) => setVenueId(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-zinc-700 bg-[#090c12] px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              >
                {venues.length > 0 ? (
                  venues.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.id} — {v.name}
                    </option>
                  ))
                ) : (
                  <option value="V-1">V-1 — Grand Horizon Hotel</option>
                )}
              </select>
            </div>

            <div>
              <label className="block font-mono text-[11px] uppercase text-zinc-400">Room Assignment</label>
              <select
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-zinc-700 bg-[#090c12] px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              >
                {rooms.length > 0 ? (
                  rooms.map((r) => (
                    <option key={r.id} value={r.code}>
                      {r.code} (Floor {r.floor})
                    </option>
                  ))
                ) : (
                  <option value="R305">R305 (Floor 3)</option>
                )}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-mono text-[11px] uppercase text-zinc-400">Guest Full Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="mt-1.5 w-full rounded-md border border-zinc-700 bg-[#090c12] px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-mono text-[11px] uppercase text-zinc-400">
              QR Code Reference (optional — idempotent re-scan)
            </label>
            <div className="relative mt-1.5">
              <QrCode className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <input
                value={qrCode}
                onChange={(e) => setQrCode(e.target.value)}
                placeholder="e.g. QR-101"
                className="w-full rounded-md border border-zinc-700 bg-[#090c12] py-2 pl-9 pr-3 text-sm text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-md border border-zinc-800 bg-[#090c12] p-3">
            <input
              type="checkbox"
              checked={mobilityFlag}
              onChange={(e) => setMobilityFlag(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-rose-500"
            />
            <div>
              <div className="text-sm font-medium text-white">Accessibility / Step-Free Routing Required</div>
              <div className="text-xs text-zinc-400">
                Excludes stairwells (`STAIRS`) from Dijkstra evacuation routes for this guest.
              </div>
            </div>
          </label>

          {error && (
            <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-rose-500 disabled:opacity-50"
          >
            <UserCheck className="h-4 w-4" />
            {loading ? "Issuing Pass..." : "Check In & Issue Scoped Token"}
          </button>
        </form>

        {/* Issued Digital Pass */}
        <div className="rounded-lg border border-zinc-800 bg-[#0d121b] p-5 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <span className="font-mono text-xs font-medium text-zinc-300">DIGITAL SAFETY PASS</span>
            <StatusBadge label={pass ? pass.guest.status : "AWAITING CHECK-IN"} tone={pass ? "success" : "neutral"} />
          </div>

          {pass ? (
            <div className="mt-4 space-y-4">
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded border border-zinc-800 bg-[#090c12] p-2.5">
                  <dt className="font-mono text-[10px] text-zinc-500">GUEST ID</dt>
                  <dd className="mt-1 font-mono text-white">{pass.guest.id}</dd>
                </div>
                <div className="rounded border border-zinc-800 bg-[#090c12] p-2.5">
                  <dt className="font-mono text-[10px] text-zinc-500">VENUE / ROOM</dt>
                  <dd className="mt-1 font-mono text-white">
                    {pass.guest.venueId} · {pass.guest.roomCode} (F{pass.guest.floor})
                  </dd>
                </div>
                <div className="rounded border border-zinc-800 bg-[#090c12] p-2.5">
                  <dt className="font-mono text-[10px] text-zinc-500">NAME</dt>
                  <dd className="mt-1 text-white">{pass.guest.name}</dd>
                </div>
                <div className="rounded border border-zinc-800 bg-[#090c12] p-2.5">
                  <dt className="font-mono text-[10px] text-zinc-500">MOBILITY FLAG</dt>
                  <dd className="mt-1 font-mono text-white">
                    {pass.guest.mobilityFlag ? "TRUE (STEP-FREE)" : "FALSE"}
                  </dd>
                </div>
              </dl>

              <div className="rounded border border-zinc-800 bg-[#090c12] p-2.5">
                <div className="flex items-center gap-1.5 font-mono text-[10px] text-zinc-500">
                  <KeyRound className="h-3 w-3" /> SCOPED HMAC TOKEN (SAVED TO SESSION)
                </div>
                <div className="mt-1 truncate font-mono text-[11px] text-emerald-400">{pass.token}</div>
              </div>

              <Link
                href="/guest"
                className="flex w-full items-center justify-center gap-2 rounded-md border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-700"
              >
                <span>Open Guest Portal</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : (
            <div className="mt-10 text-center text-xs text-zinc-500">
              Submit the check-in form to generate a venue-bound guest pass and HMAC token.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
