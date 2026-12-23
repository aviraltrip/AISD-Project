"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, MapPin, Radio, ShieldAlert, UserCheck } from "lucide-react";
import { FloorPlanSvg } from "@/components/FloorPlanSvg";
import type { GraphEdge, GraphNode } from "@/domain/types";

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
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);

  useEffect(() => {
    fetch("/api/venues?venueId=V-1")
      .then((r) => r.json())
      .then((v) => {
        setNodes(v.graph?.nodes ?? []);
        setEdges(v.graph?.edges ?? []);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
        <div className="space-y-1.5">
          <div className="font-mono text-xs text-slate-500">RESQROUTE OPS CONSOLE</div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Emergency Incident Response &amp; Evacuation Routing
          </h1>
          <p className="max-w-2xl text-sm text-slate-600">
            Persist-first distress ingestion, hazard-aware Dijkstra routing, and human-approved agent proposals.
          </p>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        {WORKSPACES.map((ws) => {
          const Icon = ws.icon;
          return (
            <Link
              key={ws.href}
              href={ws.href}
              className="group flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-400 hover:bg-slate-50/70"
            >
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-rose-600" />
                    <h2 className="text-sm font-semibold text-slate-900">{ws.title}</h2>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">{ws.code}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">{ws.desc}</p>
              </div>
              <div className="mt-4 flex items-center gap-1 font-mono text-[11px] font-medium text-slate-700 group-hover:text-slate-950">
                <span>OPEN WORKSPACE</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          );
        })}
      </section>

      {nodes.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Venue V-1 · Grand Horizon Hotel Topology</h2>
              <p className="text-xs text-slate-500">Live floor-plan graph loaded from PostgreSQL</p>
            </div>
            <Link
              href="/staff"
              className="rounded border border-slate-300 bg-slate-100 px-3 py-1 font-mono text-xs font-medium text-slate-700 hover:bg-slate-200"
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
