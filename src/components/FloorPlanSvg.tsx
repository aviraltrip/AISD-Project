"use client";

import { GraphEdge, GraphNode, Hazard } from "@/domain/types";

interface FloorPlanSvgProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  hazards?: Hazard[];
  routePath?: string[];
}

export function FloorPlanSvg({
  nodes,
  edges,
  hazards = [],
  routePath = [],
}: FloorPlanSvgProps) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const activeHazardNodeIds = new Set(
    hazards
      .filter((h) => !h.clearedAt && h.targetType === "NODE")
      .map((h) => h.targetId)
  );
  const activeHazardEdgeIds = new Set(
    hazards
      .filter((h) => !h.clearedAt && h.targetType === "EDGE")
      .map((h) => h.targetId)
  );

  const routeSegments = new Set<string>();
  for (let i = 0; i < routePath.length - 1; i++) {
    routeSegments.add(`${routePath[i]}->${routePath[i + 1]}`);
    routeSegments.add(`${routePath[i + 1]}->${routePath[i]}`);
  }
  const routeNodeSet = new Set(routePath);

  return (
    <div className="w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-950 p-3">
      <svg viewBox="0 0 110 60" className="h-64 w-full">
        {edges.map((edge) => {
          const from = nodeMap.get(edge.fromNodeId);
          const to = nodeMap.get(edge.toNodeId);
          if (!from || !to) return null;
          const isHazard = activeHazardEdgeIds.has(edge.id) || edge.blocked;
          const isRoute = routeSegments.has(`${from.code}->${to.code}`);
          return (
            <line
              key={edge.id}
              x1={from.x ?? 10}
              y1={from.y ?? 10}
              x2={to.x ?? 50}
              y2={to.y ?? 10}
              stroke={
                isHazard ? "#ef4444" : isRoute ? "#10b981" : "#334155"
              }
              strokeWidth={isRoute ? 1.8 : 0.9}
              strokeDasharray={isHazard ? "2,1" : undefined}
            />
          );
        })}

        {nodes.map((node) => {
          const isHazard = activeHazardNodeIds.has(node.id) || node.blocked;
          const isRoute = routeNodeSet.has(node.code);
          const cx = node.x ?? 10;
          const cy = node.y ?? 10;

          let fill = "#1e293b";
          let stroke = "#64748b";
          if (node.isExit) {
            fill = "#064e3b";
            stroke = "#10b981";
          }
          if (isRoute) {
            fill = "#059669";
            stroke = "#34d399";
          }
          if (isHazard) {
            fill = "#7f1d1d";
            stroke = "#ef4444";
          }

          return (
            <g key={node.id}>
              <circle
                cx={cx}
                cy={cy}
                r={3.2}
                fill={fill}
                stroke={stroke}
                strokeWidth={0.8}
              />
              <text
                x={cx}
                y={cy - 4.5}
                textAnchor="middle"
                fill="#e2e8f0"
                fontSize="2.8"
                fontWeight="600"
              >
                {node.code}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
