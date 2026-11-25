"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

interface HealthStatus {
  status: string;
  degradedMode: boolean;
  dbError?: string | null;
}

const NAV_LINKS = [
  { href: "/", label: "Overview" },
  { href: "/kiosk", label: "Check-in Kiosk" },
  { href: "/guest", label: "Guest Portal" },
  { href: "/staff", label: "Staff Command" },
  { href: "/responder", label: "Responder" },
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
    <header className="border-b border-[#dfddd4] bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="flex items-center gap-3 py-3.5 text-[#141413]"
        >
          <span className="inline-block h-2.5 w-2.5 bg-[#c81e1e]" />
          <span className="text-sm font-semibold tracking-tight uppercase">
            ResQRoute
          </span>
          <span className="border border-[#dfddd4] bg-[#f7f6f2] px-1.5 py-0.5 font-mono text-[11px] text-[#5c5b57]">
            OPS 2.0
          </span>
        </Link>

        <nav className="flex flex-wrap items-center gap-6">
          {NAV_LINKS.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`border-b-2 py-3.5 text-xs font-medium tracking-wide uppercase transition-colors ${
                  active
                    ? "border-[#141413] text-[#141413]"
                    : "border-transparent text-[#5c5b57] hover:text-[#141413]"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
      </div>

      {health?.degradedMode && (
        <div className="border-t border-[#e9d8a6] bg-[#fef9e7] px-4 py-2 text-xs text-[#7c4a03]">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <span className="font-mono font-semibold uppercase">
                [DEGRADED MODE]
              </span>
              <span>
                {health.dbError
                  ? `Database error: ${health.dbError}`
                  : "External providers (OpenRouter / AssemblyAI / Twilio) unconfigured or offline. Deterministic rule-based triage and manual dispatch remain active."}
              </span>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
