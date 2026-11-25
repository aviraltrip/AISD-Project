import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";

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
  { href: "/responder", label: "Responder" },
];

export function Navbar() {
  const { pathname } = useLocation();
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [utcTime, setUtcTime] = useState(() =>
    new Date().toISOString().slice(11, 19)
  );

  useEffect(() => {
    const clock = setInterval(() => {
      setUtcTime(new Date().toISOString().slice(11, 19));
    }, 1000);
    return () => clearInterval(clock);
  }, []);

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
            dbError: "FastAPI backend unreachable",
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
        <Link to="/" className="flex items-center gap-3 py-3.5 text-[#141413]">
          <span className="inline-block h-2.5 w-2.5 bg-[#c81e1e]" />
          <span className="text-sm font-semibold tracking-tight uppercase">
            ResQRoute
          </span>
          <span className="border border-[#dfddd4] bg-[#f7f6f2] px-1.5 py-0.5 font-mono text-[11px] text-[#5c5b57]">
            OPS 2.0
          </span>
        </Link>

        <nav className="flex flex-wrap items-center gap-6" aria-label="Primary">
          {NAV_LINKS.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                to={link.href}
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

        <div className="hidden items-center gap-3 font-mono text-[11px] text-[#5c5b57] lg:flex">
          <span className="tabular-nums">{utcTime} UTC</span>
          <span className="text-[#dfddd4]">|</span>
          <span
            className={`flex items-center gap-1.5 font-semibold ${
              health?.dbError ? "text-[#c81e1e]" : "text-[#047857]"
            }`}
          >
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full ${
                health?.dbError ? "bg-[#c81e1e]" : "bg-[#047857]"
              }`}
            />
            {health?.dbError ? "API OFFLINE" : "API LIVE"}
          </span>
        </div>
      </div>

      {health?.degradedMode && (
        <div
          role="status"
          aria-live="polite"
          className="border-t border-[#e9d8a6] bg-[#fef9e7] px-4 py-2 text-xs text-[#7c4a03]"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="font-mono font-semibold uppercase">
                [DEGRADED MODE]
              </span>
              <span>
                {health.dbError
                  ? `Backend error: ${health.dbError}`
                  : "Rule-based triage & manual dispatch active."}
              </span>
            </div>
            {health.providers && (
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase">
                {(["openrouter", "assemblyai", "twilio", "database"] as const).map(
                  (key) => (
                    <span
                      key={key}
                      className={`border px-1.5 py-0.5 ${
                        health.providers?.[key]
                          ? "border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]"
                          : "border-[#e9d8a6] bg-white text-[#92400e]"
                      }`}
                    >
                      {key}: {health.providers?.[key] ? "ON" : "OFF"}
                    </span>
                  )
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
