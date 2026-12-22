"use client";

import { useState } from "react";

export default function GuestPortalPage() {
  const [text, setText] = useState("Smoke in corridor near R305");
  const [output, setOutput] = useState<string>("");

  async function sendDistress(type: "SOS" | "TEXT") {
    const token = localStorage.getItem("resq_guest_token") ?? "";
    const guestId = localStorage.getItem("resq_guest_id") ?? "";
    const venueId = localStorage.getItem("resq_venue_id") ?? "V-1";
    const res = await fetch("/api/distress", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "Idempotency-Key": `ui-${Date.now()}`,
      },
      body: JSON.stringify({ venueId, guestId, type, rawText: type === "TEXT" ? text : undefined }),
    });
    setOutput(JSON.stringify(await res.json(), null, 2));
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold text-white">Guest Portal (FR-02, FR-07)</h1>
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <button
          onClick={() => sendDistress("SOS")}
          className="w-full rounded-xl bg-rose-600 py-3 font-bold text-white hover:bg-rose-500"
        >
          ONE-TAP SOS EMERGENCY
        </button>
        <div className="space-y-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white"
            placeholder="Describe emergency in English, Hindi, or Kannada..."
          />
          <button
            onClick={() => sendDistress("TEXT")}
            className="rounded-lg bg-amber-600 px-4 py-2 font-medium text-white hover:bg-amber-500"
          >
            Send Distress Text
          </button>
        </div>
      </div>
      {output && (
        <pre className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-sky-300">
          {output}
        </pre>
      )}
    </div>
  );
}
