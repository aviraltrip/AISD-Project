"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, MapPin, Radio, ShieldAlert, UserCheck } from "lucide-react";
import { FloorPlanSvg } from "@/components/FloorPlanSvg";
import { StatusBadge } from "@/components/StatusBadge";
import type { GraphEdge, GraphNode, Incident, Venue } from "@/domain/types";

interface HealthPayload {
  status: string;
  deterministicReady: boolean;
  providers: Record<string, boolean>;
}

const WORKSPACES = [
  {
    href: "/kiosk",
    code: "FR-01",
    title: "Check-in Kiosk",
    desc: "Bind guests to rooms, record mobility requirements, and issue venue-scoped HMAC tokens.",
    icon: UserCheck,
  },
  {
    href: "/guest",
    code: "FR-02 · FR-07",
    title: "Guest Portal",
    desc: "Persist-first SOS, EN/HI/KN text, and voice distress with live Dijkstra evacuation routing.",
    icon: MapPin,
  },
  {
    href: "/staff",
    code: "FR-04 · FR-06 · FR-09",
    title: "Staff Command Center",
    desc: "Incident lifecycle, floor-plan hazard management, LangGraph proposal approvals, and audit log.",
    icon: ShieldAlert,
  },
  {
    href: "/responder",
    code: "FR-05 · FR-10",
    title: "Responder Tactical View",
    desc: "Incident-scoped dispatch queue with idempotent delivery tracking and 1-click acknowledgement.",
    icon: Radio,
  },
];

export default function OverviewPage() {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [activeIncident, setActiveIncident] = useState<Incident | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/health").then((r) => r.json()),
      fetch("/api/venues?venueId=V-1").then((r) => r.json()),
    ])
      .then(([h, v]) => {
        setHealth(h);
        setVenues(v.venues ?? []);
        setNodes(v.graph?.nodes ?? []);
        setEdges(v.graph?.edges ?? []);
        setActiveIncident(v.activeIncident ?? null);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      {/* Operational Header */}
      <section className="rounded-lg border border-zinc-800 bg-[#0d121b] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-mono text-xs text-zinc-400">
              <span>RESQROUTE OPS CONSOLE</span>
              <span>·</span>
              <span>NEXT.JS + LANGGRAPH.JS + PRISMA</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              Emergency Incident Response &amp; Evacuation Routing
            </h1>
            <p className="max-w-2xl text-sm text-zinc-400">
              Persist-first distress ingestion, deterministic hazard-aware Dijkstra routing, and
              human-approved agent proposals. Runs fully deterministically without external LLM keys.
            </p>
          </div>

          <div className="flex flex-col items-end gap-2">
            <StatusBadge
              label={activeIncident ? `ACTIVE: ${activeIncident.id}` : "STANDBY · NO ACTIVE INCIDENT"}
              tone={activeIncident ? "danger" : "success"}
            />
            <span className="font-mono text-[11px] text-zinc-400">
              {venues.length} venues · {nodes.length} nodes · {edges.length} edges loaded
            </span>
          </div>
        </div>

        {/* System Readiness Strip */}
        <div className="mt-5 grid gap-3 border-t border-zinc-800/80 pt-4 sm:grid-cols-4">
          <div className="rounded-md border border-zinc-800/80 bg-[#090c12] px-3 py-2">
            <div className="font-mono text-[10px] uppercase text-zinc-500">PostgreSQL (Neon)</div>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-zinc-200">
              <CheckCircle2 className={`h-3.5 w-3.5 ${health?.providers?.database ? "text-emerald-400" : "text-zinc-500"}`} />
              {health?.providers?.database ? "Connected" : "Checking..."}
            </div>
          </div>
          <div className="rounded-md border border-zinc-800/80 bg-[#090c12] px-3 py-2">
            <div className="font-mono text-[10px] uppercase text-zinc-500">Triage Engine</div>
            <div className="mt-1 text-xs font-medium text-zinc-200">
              {health?.providers?.openrouter ? "OpenRouter LLM" : "Deterministic Rules (EN/HI/KN)"}
            </div>
          </div>
          <div className="rounded-md border border-zinc-800/80 bg-[#090c12] px-3 py-2">
            <div className="font-mono text-[10px] uppercase text-zinc-500">Routing Algorithm</div>
            <div className="mt-1 text-xs font-medium text-zinc-200">Pure Min-Heap Dijkstra</div>
          </div>
          <div className="rounded-md border border-zinc-800/80 bg-[#090c12] px-3 py-2">
            <div className="font-mono text-[10px] uppercase text-zinc-500">Dispatch Ledger</div>
            <div className="mt-1 text-xs font-medium text-zinc-200">
              {health?.providers?.twilio ? "Twilio Live" : "Deterministic Local Ledger"}
            </div>
          </div>
        </div>
      </section>

      {/* Role Workspaces */}
      <section className="grid gap-4 md:grid-cols-2">
        {WORKSPACES.map((ws) => {
          const Icon = ws.icon;
          return (
            <Link
              key={ws.href}
              href={ws.href}
              className="group flex flex-col justify-between rounded-lg border border-zinc-800 bg-[#0d121b] p-5 transition hover:border-zinc-600 hover:bg-[#111824]"
            >
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-rose-400" />
                    <h2 className="text-sm font-semibold text-white">{ws.title}</h2>
                  </div>
                  <span className="font-mono text-[11px] text-zinc-500">{ws.code}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-zinc-400">{ws.desc}</p>
              </div>
              <div className="mt-4 flex items-center gap-1 font-mono text-[11px] text-zinc-300 group-hover:text-white">
                <span>OPEN WORKSPACE</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          );
        })}
      </section>

      {/* Live Topology Preview */}
      {nodes.length > 0 && (
        <section className="rounded-lg border border-zinc-800 bg-[#0d121b] p-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Venue V-1 · Grand Horizon Hotel Topology</h2>
              <p className="text-xs text-zinc-400">Live graph loaded from PostgreSQL (`graph_nodes` &amp; `graph_edges`)</p>
            </div>
            <Link
              href="/staff"
              className="rounded border border-zinc-700 bg-zinc-900 px-3 py-1 font-mono text-xs text-zinc-200 hover:bg-zinc-800"
            >
              MANAGE IN COMMAND
            </Link>
          </div>
          <FloorPlanSvg nodes={nodes} edges={edges} />
        </section>
      )}
    </div>
  );
}
