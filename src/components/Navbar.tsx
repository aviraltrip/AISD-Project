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
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-slate-900">
            <span className="flex h-7 w-7 items-center justify-center rounded-md border border-rose-200 bg-rose-50 text-rose-600">
              <ShieldAlert className="h-4 w-4" />
            </span>
            <span>ResQRoute</span>
            <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
              v2.0
            </span>
          </Link>

          <div className="hidden items-center gap-1.5 border-l border-slate-200 pl-4 font-mono text-[11px] text-slate-500 sm:flex">
            <Activity className={`h-3.5 w-3.5 ${dbOk ? "text-emerald-600" : dbOk === false ? "text-rose-600" : "text-slate-400"}`} />
            <span>{dbOk ? "SYSTEM READY" : dbOk === false ? "SYSTEM DEGRADED" : "CHECKING..."}</span>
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
                    ? "border border-slate-300 bg-slate-900 text-white"
                    : "border border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900"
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
