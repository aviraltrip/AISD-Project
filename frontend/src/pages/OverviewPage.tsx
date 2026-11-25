import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";

const PORTALS = [
  {
    index: "01",
    href: "/kiosk",
    title: "Check-in Kiosk",
    role: "GUEST ONBOARDING",
    description:
      "Issue venue-scoped QR passes and guest tokens bound to room and mobility accessibility flags.",
    trace: "FR-01 / UJ-1",
  },
  {
    index: "02",
    href: "/guest",
    title: "Guest Portal",
    role: "DISTRESS & ROUTING",
    description:
      "One-tap SOS, multilingual text (EN/HI/KN), voice distress, and live hazard-aware evacuation routing.",
    trace: "FR-02, FR-07",
  },
  {
    index: "03",
    href: "/staff",
    title: "Staff Command",
    role: "OPERATIONS CONSOLE",
    description:
      "Raise or escalate incidents, triage signals, manage hazards, approve LangGraph proposals, and track dispatches.",
    trace: "FR-03 — FR-11",
  },
  {
    index: "04",
    href: "/responder",
    title: "Responder View",
    role: "TACTICAL QUEUE",
    description:
      "Incident-scoped dispatch queue with idempotent order acknowledgement.",
    trace: "FR-05, FR-10",
  },
];

const ADRS = [
  {
    id: "ADR-001",
    title: "Persist-First Distress Ingestion",
    detail:
      "Every SOS, text, or voice signal is committed PENDING in one transaction before any AI or STT call; degrades to rule-based triage.",
  },
  {
    id: "ADR-002",
    title: "Idempotent Dispatch Ledger",
    detail:
      "Policy-driven responder selection with UNIQUE dispatch_key and bounded delivery retries.",
  },
  {
    id: "ADR-003",
    title: "Pure Hazard-Aware Routing",
    detail:
      "Min-heap Dijkstra over venue graph honoring stair-free mobility flags and FIRE elevator exclusions.",
  },
  {
    id: "ADR-004",
    title: "Scoped Access & Append-Only Audit",
    detail:
      "Role/venue/incident guards before every service call, single active incident per venue, and immutable incident_events.",
  },
  {
    id: "ADR-005",
    title: "Agents Propose, Core Disposes",
    detail:
      "Python LangGraph graphs with AsyncPostgresSaver and interrupt()/Command(resume) propose hazards and dispatches for staff approval.",
  },
];

export function OverviewPage() {
  return (
    <div className="space-y-12">
      <section className="border-b border-[#dfddd4] pb-8">
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] uppercase tracking-wider text-[#5c5b57]">
          <span>RESQROUTE ARCHITECTURE V2.0</span>
          <span>/</span>
          <span>REACT + FASTAPI + PYTHON LANGGRAPH</span>
        </div>
        <h1 className="mt-3 max-w-3xl text-3xl font-semibold tracking-tight text-[#141413] sm:text-4xl">
          AI Incident Response &amp; Evacuation Routing
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#5c5b57] sm:text-base">
          Persist-first emergency triage, idempotent responder dispatch, and
          deterministic hazard-aware evacuation routing powered by FastAPI and
          Python LangGraph.
        </p>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#5c5b57]">
            Operational Portals
          </h2>
          <span className="font-mono text-xs text-[#5c5b57]">4 ROLES</span>
        </div>
        <div className="grid border-l border-t border-[#dfddd4] sm:grid-cols-2">
          {PORTALS.map((portal) => (
            <Link
              key={portal.href}
              to={portal.href}
              className="group flex flex-col justify-between border-b border-r border-[#dfddd4] bg-white p-6 transition-colors hover:bg-[#faf9f5]"
            >
              <div>
                <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-[#5c5b57]">
                  <span>
                    {portal.index} · {portal.role}
                  </span>
                  <ArrowUpRight className="h-4 w-4 text-[#5c5b57] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#141413]" />
                </div>
                <h3 className="mt-4 text-lg font-semibold tracking-tight text-[#141413]">
                  {portal.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#5c5b57]">
                  {portal.description}
                </p>
              </div>
              <div className="mt-6 border-t border-[#efeee9] pt-3 font-mono text-[11px] text-[#5c5b57]">
                {portal.trace}
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#5c5b57]">
          Architecture Invariants
        </h2>
        <div className="divide-y divide-[#dfddd4] border border-[#dfddd4] bg-white">
          {ADRS.map((adr) => (
            <div
              key={adr.id}
              className="grid gap-2 p-4 sm:grid-cols-12 sm:items-baseline sm:gap-4"
            >
              <span className="font-mono text-xs font-semibold text-[#141413] sm:col-span-2">
                {adr.id}
              </span>
              <span className="text-sm font-medium text-[#141413] sm:col-span-3">
                {adr.title}
              </span>
              <span className="text-sm text-[#5c5b57] sm:col-span-7">
                {adr.detail}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
