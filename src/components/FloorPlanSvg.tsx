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
    <div className="w-full overflow-hidden border border-[#dfddd4] bg-[#faf9f5] p-3">
      <div className="mb-2 flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[#5c5b57]">
        <span>Architectural Floor Graph</span>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 bg-[#047857]" /> Route / Exit
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 bg-[#c81e1e]" /> Hazard
          </span>
        </div>
      </div>
      <svg viewBox="0 0 110 60" className="h-60 w-full">
        <defs>
          <pattern
            id="cad-grid"
            width="10"
            height="10"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 10 0 L 0 0 0 10"
              fill="none"
              stroke="#ebe9e1"
              strokeWidth="0.3"
            />
          </pattern>
        </defs>
        <rect width="110" height="60" fill="url(#cad-grid)" />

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
                isHazard ? "#c81e1e" : isRoute ? "#047857" : "#b8b5aa"
              }
              strokeWidth={isRoute ? 1.6 : 0.7}
              strokeDasharray={isHazard ? "2,1" : undefined}
            />
          );
        })}

        {nodes.map((node) => {
          const isHazard = activeHazardNodeIds.has(node.id) || node.blocked;
          const isRoute = routeNodeSet.has(node.code);
          const cx = node.x ?? 10;
          const cy = node.y ?? 10;

          let fill = "#ffffff";
          let stroke = "#5c5b57";
          if (node.isExit) {
            fill = "#ecfdf5";
            stroke = "#047857";
          }
          if (isRoute) {
            fill = "#047857";
            stroke = "#064e3b";
          }
          if (isHazard) {
            fill = "#fef2f2";
            stroke = "#c81e1e";
          }

          return (
            <g key={node.id}>
              {node.nodeType === "ROOM" ? (
                <rect
                  x={cx - 2.6}
                  y={cy - 2.6}
                  width={5.2}
                  height={5.2}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={0.8}
                />
              ) : (
                <circle
                  cx={cx}
                  cy={cy}
                  r={2.8}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={0.8}
                />
              )}
              <text
                x={cx}
                y={cy - 4.2}
                textAnchor="middle"
                fill={isHazard ? "#991b1b" : "#141413"}
                fontSize="2.7"
                fontFamily="monospace"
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
