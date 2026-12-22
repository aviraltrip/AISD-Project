"use client";

import type { GraphEdge, GraphNode, Hazard } from "@/domain/types";

interface FloorPlanSvgProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  hazards?: Hazard[];
  routePath?: string[];
}

export function FloorPlanSvg({ nodes, edges, hazards = [], routePath = [] }: FloorPlanSvgProps) {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const hazardNodes = new Set(hazards.filter((h) => !h.clearedAt && h.targetType === "NODE").map((h) => h.targetId));
  const hazardEdges = new Set(hazards.filter((h) => !h.clearedAt && h.targetType === "EDGE").map((h) => h.targetId));
  const routeSet = new Set(routePath);

  const routePairs = new Set<string>();
  for (let i = 0; i < routePath.length - 1; i++) {
    routePairs.add(`${routePath[i]}->${routePath[i + 1]}`);
    routePairs.add(`${routePath[i + 1]}->${routePath[i]}`);
  }

  return (
    <svg viewBox="0 0 720 340" className="w-full rounded-xl border border-slate-800 bg-[#0b1120]">
      {edges.map((e) => {
        const from = nodeById.get(e.fromNodeId);
        const to = nodeById.get(e.toNodeId);
        if (!from || !to) return null;
        const isHazard = e.blocked || hazardEdges.has(e.id);
        const onRoute = routePairs.has(`${from.code}->${to.code}`);
        return (
          <line
            key={e.id}
            x1={from.x}
            y1={from.y}
            x2={to.x}
            y2={to.y}
            stroke={isHazard ? "#ef4444" : onRoute ? "#22c55e" : "#334155"}
            strokeWidth={onRoute ? 4 : 2}
            strokeDasharray={isHazard ? "6 4" : undefined}
          />
        );
      })}
      {nodes.map((n) => {
        const isHazard = n.blocked || hazardNodes.has(n.id);
        const onRoute = routeSet.has(n.code);
        return (
          <g key={n.id} transform={`translate(${n.x}, ${n.y})`}>
            <circle
              r={16}
              fill={isHazard ? "#991b1b" : n.isExit ? "#15803d" : onRoute ? "#0284c7" : "#1e293b"}
              stroke={onRoute ? "#38bdf8" : "#64748b"}
              strokeWidth={2}
            />
            <text y={30} textAnchor="middle" fill="#cbd5e1" fontSize={11} fontWeight={600}>
              {n.code}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
