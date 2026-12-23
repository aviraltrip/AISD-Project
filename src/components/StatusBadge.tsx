"use client";

type Tone = "neutral" | "info" | "success" | "warning" | "danger";

const TONE_MAP: Record<Tone, string> = {
  neutral: "border-zinc-700/80 bg-zinc-800/70 text-zinc-300",
  info: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  success: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  warning: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  danger: "border-rose-500/40 bg-rose-500/15 text-rose-300",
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
