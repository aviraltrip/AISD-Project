import Link from "next/link";
import {
  Activity,
  Bot,
  QrCode,
  Radio,
  Route,
  ShieldCheck,
  Siren,
} from "lucide-react";

const PORTALS = [
  {
    href: "/kiosk",
    title: "Check-in Kiosk",
    description:
      "Issue venue-scoped QR passes and guest tokens with room and mobility flags.",
    icon: QrCode,
    badge: "FR-01 / UJ-1",
  },
  {
    href: "/guest",
    title: "Guest Portal",
    description:
      "One-tap SOS, multilingual text (EN/HI/KN), voice distress, and live hazard-aware evacuation routing.",
    icon: Siren,
    badge: "FR-02, FR-07",
  },
  {
    href: "/staff",
    title: "Staff Command Center",
    description:
      "Raise/escalate incidents, triage signals, manage hazards, approve LangGraph agent proposals, and track dispatches.",
    icon: Activity,
    badge: "FR-03 to FR-11",
  },
  {
    href: "/responder",
    title: "Responder Tactical View",
    description:
      "Token-scoped incident dispatch queue with one-click order acknowledgement.",
    icon: Radio,
    badge: "FR-05, FR-10",
  },
];

const ADRS = [
  {
    id: "ADR-001",
    title: "Persist-First Distress Ingestion",
    detail: "Every SOS/Text/Voice signal is committed PENDING before AI/STT calls; degrades safely to rule-based triage.",
    icon: Siren,
  },
  {
    id: "ADR-002",
    title: "Idempotent Dispatch Ledger",
    detail: "Policy-driven responder selection with UNIQUE dispatch_key and bounded retries.",
    icon: ShieldCheck,
  },
  {
    id: "ADR-003",
    title: "Pure Hazard-Aware Routing",
    detail: "Min-heap Dijkstra over venue graph honoring accessibility & FIRE elevator rules.",
    icon: Route,
  },
  {
    id: "ADR-005",
    title: "Agents Propose, Core Disposes",
    detail: "LangGraph.js graphs with PostgreSQL checkpoints propose hazards/dispatches for staff approval.",
    icon: Bot,
  },
];

export default function HomePage() {
  return (
    <div className="space-y-8">
      <section className="rounded-xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-rose-950/30 p-6 sm:p-8">
        <div className="max-w-3xl space-y-3">
          <span className="inline-flex items-center rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-300">
            ResQRoute Architecture v2.0
          </span>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            AI Incident Response &amp; Evacuation Routing
          </h1>
          <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
            Modular, persist-first emergency response platform for high-density
            venues. Built with Next.js App Router, Prisma/PostgreSQL,
            LangGraph.js propose-only agents, and deterministic hazard-aware
            Dijkstra routing.
          </p>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        {PORTALS.map((portal) => {
          const Icon = portal.icon;
          return (
            <Link
              key={portal.href}
              href={portal.href}
              className="group rounded-xl border border-slate-800 bg-slate-900/70 p-5 transition hover:border-rose-500/50 hover:bg-slate-900"
            >
              <div className="flex items-start justify-between">
                <div className="rounded-lg bg-slate-800 p-2.5 text-rose-400 group-hover:bg-rose-500/20">
                  <Icon className="h-5 w-5" />
                </div>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-mono text-slate-400">
                  {portal.badge}
                </span>
              </div>
              <h2 className="mt-4 text-lg font-semibold text-white">
                {portal.title}
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                {portal.description}
              </p>
            </Link>
          );
        })}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-white">
          Core Architecture Decisions
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {ADRS.map((adr) => {
            const Icon = adr.icon;
            return (
              <div
                key={adr.id}
                className="rounded-xl border border-slate-800 bg-slate-900/50 p-4"
              >
                <div className="flex items-center gap-2 text-xs font-mono text-emerald-400">
                  <Icon className="h-4 w-4" />
                  <span>{adr.id}</span>
                </div>
                <h3 className="mt-2 text-sm font-semibold text-white">
                  {adr.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  {adr.detail}
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
