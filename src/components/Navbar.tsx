"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldAlert } from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/kiosk", label: "Check-in Kiosk" },
  { href: "/guest", label: "Guest Portal" },
  { href: "/staff", label: "Staff Command" },
  { href: "/responder", label: "Responder View" },
];

export function Navbar() {
  const pathname = usePathname();
  return (
    <header className="border-b border-slate-800 bg-[#0d1424]/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2 font-semibold text-white">
          <ShieldAlert className="h-5 w-5 text-rose-500" />
          <span>ResQRoute v2.0</span>
        </Link>
        <nav className="flex flex-wrap gap-2">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  active
                    ? "bg-rose-600 text-white"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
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
