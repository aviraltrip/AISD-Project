import Link from "next/link";
import { Activity, MapPin, ShieldCheck, Users } from "lucide-react";

const CARDS = [
  {
    href: "/kiosk",
    title: "Check-in Kiosk (FR-01)",
    desc: "Issue venue-bound guest tokens with room and mobility accessibility flags.",
    icon: Users,
  },
  {
    href: "/guest",
    title: "Guest Portal (FR-02, FR-07)",
    desc: "Submit SOS, multilingual TEXT (EN/HI/KN), or VOICE distress and view live evacuation routes.",
    icon: MapPin,
  },
  {
    href: "/staff",
    title: "Staff Command Center (FR-04, FR-06, FR-09)",
    desc: "Raise/escalate/close incidents, manage hazards, approve LangGraph proposals, and view audit logs.",
    icon: ShieldCheck,
  },
  {
    href: "/responder",
    title: "Responder View (FR-05, FR-10)",
    desc: "View incident-scoped dispatch orders and acknowledge alerts in the durable ledger.",
    icon: Activity,
  },
];

export default function OverviewPage() {
  return (
    <div className="space-y-8">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8">
        <h1 className="text-3xl font-bold text-white">ResQRoute v2.0</h1>
        <p className="mt-2 max-w-3xl text-slate-300">
          AI-assisted incident response and deterministic evacuation routing on Next.js App Router,
          LangGraph.js, PostgreSQL + Prisma, and a 7-layer modular monolith.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.href}
              href={card.href}
              className="group rounded-2xl border border-slate-800 bg-slate-900/40 p-6 transition hover:border-rose-500/60 hover:bg-slate-900/80"
            >
              <div className="flex items-center gap-3">
                <Icon className="h-6 w-6 text-rose-500" />
                <h2 className="text-lg font-semibold text-white group-hover:text-rose-400">
                  {card.title}
                </h2>
              </div>
              <p className="mt-2 text-sm text-slate-400">{card.desc}</p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
