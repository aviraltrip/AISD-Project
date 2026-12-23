"use client";

type Tone = "neutral" | "info" | "success" | "warning" | "danger";

const TONE_MAP: Record<Tone, string> = {
  neutral: "border-slate-200 bg-slate-100 text-slate-700",
  info: "border-sky-200 bg-sky-50 text-sky-700",
  success: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warning: "border-amber-200 bg-amber-50 text-amber-800",
  danger: "border-rose-200 bg-rose-50 text-rose-700",
};

const STATUS_TONE: Record<string, Tone> = {
  ACTIVE: "danger",
  CLOSED: "neutral",
  PENDING: "warning",
  ENRICHED: "success",
  FALLBACK: "info",
  CHECKED_IN: "info",
  NEEDS_HELP: "danger",
  EVACUATING: "warning",
  SAFE: "success",
  REMOVED: "neutral",
  QUEUED: "warning",
  SENT: "info",
  ACKED: "success",
  FAILED: "danger",
  APPROVED: "success",
  REJECTED: "danger",
  EXPIRED: "neutral",
  NO_SAFE_ROUTE: "danger",
};

export function StatusBadge({ label, tone }: { label: string; tone?: Tone }) {
  const resolved = tone ?? STATUS_TONE[label.toUpperCase()] ?? "neutral";
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-medium tracking-wide uppercase ${TONE_MAP[resolved]}`}
    >
      {label}
    </span>
  );
}
