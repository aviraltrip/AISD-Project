"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AlertTriangle, ShieldAlert } from "lucide-react";

interface HealthStatus {
  status: string;
  degradedMode: boolean;
  dbError?: string | null;
  providers?: {
    openrouter: boolean;
    assemblyai: boolean;
    twilio: boolean;
    database: boolean;
  };
}

const NAV_LINKS = [
  { href: "/", label: "Overview" },
  { href: "/kiosk", label: "Check-in Kiosk" },
  { href: "/guest", label: "Guest Portal" },
  { href: "/staff", label: "Staff Command" },
  { href: "/responder", label: "Responder View" },
];

export function Navbar() {
  const pathname = usePathname();
  const [health, setHealth] = useState<HealthStatus | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/health")
      .then((res) => res.json())
      .then((data: HealthStatus) => {
        if (active) setHealth(data);
      })
      .catch(() => {
        if (active) {
          setHealth({
            status: "degraded",
            degradedMode: true,
            dbError: "Health endpoint unreachable",
          });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2 font-bold text-white">
          <ShieldAlert className="h-6 w-6 text-rose-500" />
          <span className="text-lg tracking-tight">ResQRoute</span>
          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-xs font-semibold text-rose-300">
            v2.0
          </span>
        </Link>
        <nav className="flex flex-wrap items-center gap-1 sm:gap-2">
          {NAV_LINKS.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-rose-600 text-white"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
      </div>
      {health?.degradedMode && (
        <div className="border-t border-amber-500/30 bg-amber-950/60 px-4 py-2 text-xs text-amber-200">
          <div className="mx-auto flex max-w-7xl items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              <strong>Degraded Mode Active:</strong>{" "}
              {health.dbError
                ? `Database error (${health.dbError})`
                : "One or more external providers (OpenRouter / AssemblyAI / Twilio) are unconfigured or offline. Rule-based triage and manual dispatch remain operational."}
            </span>
          </div>
        </div>
      )}
    </header>
  );
}
