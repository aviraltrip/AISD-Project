"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Activity, ShieldAlert } from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/kiosk", label: "Kiosk" },
  { href: "/guest", label: "Guest Portal" },
  { href: "/staff", label: "Staff Command" },
  { href: "/responder", label: "Responder" },
];

export function Navbar() {
  const pathname = usePathname();
  const [dbOk, setDbOk] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => {
        if (active) setDbOk(Boolean(d.providers?.database));
      })
      .catch(() => {
        if (active) setDbOk(false);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-[#0b0f17]/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-white">
            <span className="flex h-7 w-7 items-center justify-center rounded-md border border-rose-500/40 bg-rose-500/15 text-rose-400">
              <ShieldAlert className="h-4 w-4" />
            </span>
            <span>ResQRoute</span>
            <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
              v2.0
            </span>
          </Link>

          <div className="hidden items-center gap-1.5 border-l border-zinc-800 pl-4 font-mono text-[11px] text-zinc-400 sm:flex">
            <Activity className={`h-3.5 w-3.5 ${dbOk ? "text-emerald-400" : dbOk === false ? "text-rose-400" : "text-zinc-500"}`} />
            <span>{dbOk ? "DB ONLINE · DETERMINISTIC MODE" : dbOk === false ? "DB DEGRADED" : "CHECKING..."}</span>
          </div>
        </div>

        <nav className="flex flex-wrap items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "border border-zinc-700 bg-zinc-800 text-white"
                    : "border border-transparent text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
