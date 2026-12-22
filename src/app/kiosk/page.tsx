"use client";

import { useState } from "react";

export default function KioskPage() {
  const [venueId, setVenueId] = useState("V-1");
  const [name, setName] = useState("Aarav Sharma");
  const [roomCode, setRoomCode] = useState("R305");
  const [mobilityFlag, setMobilityFlag] = useState(false);
  const [result, setResult] = useState<string>("");

  async function handleCheckIn(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/guests/checkin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ venueId, name, roomCode, mobilityFlag }),
    });
    const data = await res.json();
    if (res.ok && data.token) {
      localStorage.setItem("resq_guest_token", data.token);
      localStorage.setItem("resq_guest_id", data.guest.id);
      localStorage.setItem("resq_venue_id", venueId);
    }
    setResult(JSON.stringify(data, null, 2));
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold text-white">Guest Check-in Kiosk (FR-01)</h1>
      <form onSubmit={handleCheckIn} className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <div>
          <label className="block text-sm text-slate-300">Venue ID</label>
          <input
            value={venueId}
            onChange={(e) => setVenueId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          />
        </div>
        <div>
          <label className="block text-sm text-slate-300">Guest Name</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          />
        </div>
        <div>
          <label className="block text-sm text-slate-300">Room Code</label>
          <input
            value={roomCode}
            onChange={(e) => setRoomCode(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <input
            type="checkbox"
            checked={mobilityFlag}
            onChange={(e) => setMobilityFlag(e.target.checked)}
          />
          Requires step-free / accessibility routing
        </label>
        <button
          type="submit"
          className="rounded-lg bg-rose-600 px-4 py-2 font-medium text-white hover:bg-rose-500"
        >
          Check In & Issue Scoped Token
        </button>
      </form>
      {result && (
        <pre className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-emerald-400">
          {result}
        </pre>
      )}
    </div>
  );
}
