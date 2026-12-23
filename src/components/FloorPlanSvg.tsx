"use client";

import type { GraphEdge, GraphNode, Hazard } from "@/domain/types";

interface FloorPlanSvgProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  hazards?: Hazard[];
  routePath?: string[];
  originCode?: string;
  onSelectNode?: (node: GraphNode) => void;
}

export function FloorPlanSvg({
  nodes,
  edges,
  hazards = [],
  routePath = [],
  originCode,
  onSelectNode,
}: FloorPlanSvgProps) {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const activeHazards = hazards.filter((h) => !h.clearedAt);
  const hazardNodes = new Set(activeHazards.filter((h) => h.targetType === "NODE").map((h) => h.targetId));
  const hazardEdges = new Set(activeHazards.filter((h) => h.targetType === "EDGE").map((h) => h.targetId));
  const routeSet = new Set(routePath);

  const routePairs = new Set<string>();
  for (let i = 0; i < routePath.length - 1; i++) {
    routePairs.add(`${routePath[i]}->${routePath[i + 1]}`);
    routePairs.add(`${routePath[i + 1]}->${routePath[i]}`);
  }

  return (
    <div className="space-y-2">
      <svg
        viewBox="0 0 720 340"
        className="w-full rounded-lg border border-zinc-800 bg-[#070a10]"
        role="img"
        aria-label="Venue Evacuation Floor Plan"
      >
        <defs>
          <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#182030" strokeWidth="0.6" />
          </pattern>
        </defs>
        <rect width="720" height="340" fill="url(#grid)" />

        {edges.map((e) => {
          const from = nodeById.get(e.fromNodeId);
          const to = nodeById.get(e.toNodeId);
          if (!from || !to) return null;
          const isHazard = e.blocked || hazardEdges.has(e.id);
          const onRoute = routePairs.has(`${from.code}->${to.code}`);
          const mx = (from.x + to.x) / 2;
          const my = (from.y + to.y) / 2;
          return (
            <g key={e.id}>
              <line
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={isHazard ? "#e11d48" : onRoute ? "#10b981" : "#334155"}
                strokeWidth={onRoute ? 3.5 : isHazard ? 2.5 : 1.5}
                strokeDasharray={isHazard ? "5 4" : e.edgeType === "ELEVATOR" ? "3 3" : undefined}
              />
              <rect x={mx - 12} y={my - 8} width={24} height={15} rx={3} fill="#090c12" stroke="#1e293b" strokeWidth={0.7} />
              <text
                x={mx}
                y={my + 3}
                textAnchor="middle"
                fill={onRoute ? "#6ee7b7" : "#64748b"}
                fontSize={9}
                fontFamily="monospace"
              >
                {e.costMeters}m
              </text>
            </g>
          );
        })}

        {nodes.map((n) => {
          const isHazard = n.blocked || hazardNodes.has(n.id);
          const onRoute = routeSet.has(n.code);
          const isOrigin = originCode === n.code;
          const fill = isHazard
            ? "#4c0519"
            : n.isExit
              ? "#064e3b"
              : isOrigin
                ? "#0c4a6e"
                : onRoute
                  ? "#065f46"
                  : "#111827";
          const stroke = isHazard
            ? "#f43f5e"
            : n.isExit
              ? "#34d399"
              : isOrigin
                ? "#38bdf8"
                : onRoute
                  ? "#10b981"
                  : "#475569";

          return (
            <g
              key={n.id}
              transform={`translate(${n.x}, ${n.y})`}
              onClick={onSelectNode ? () => onSelectNode(n) : undefined}
              className={onSelectNode ? "cursor-pointer" : undefined}
            >
              <circle r={17} fill={fill} stroke={stroke} strokeWidth={onRoute || isHazard ? 2.2 : 1.4} />
              <text y={3} textAnchor="middle" fill="#e2e8f0" fontSize={9} fontFamily="monospace" fontWeight={600}>
                {n.nodeType === "EXIT" ? "EXIT" : n.nodeType === "STAIRS" ? "STR" : n.nodeType === "ELEVATOR" ? "ELV" : `F${n.floor}`}
              </text>
              <text y={30} textAnchor="middle" fill="#cbd5e1" fontSize={10} fontFamily="monospace" fontWeight={600}>
                {n.code}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-zinc-400">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-emerald-400 bg-emerald-950" /> Exit / Safe Path
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-sky-400 bg-sky-950" /> Guest Origin
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-rose-500 bg-rose-950" /> Active Hazard
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 border-t border-dashed border-zinc-500" /> Elevator (Blocked in FIRE)
        </span>
      </div>
    </div>
  );
}
