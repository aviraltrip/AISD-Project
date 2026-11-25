import { GraphEdge, GraphNode, Hazard } from "../types";

interface FloorPlanSvgProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  hazards?: Hazard[];
  routePath?: string[];
  selectedNodeId?: string;
  onSelectNode?: (nodeId: string) => void;
}

export function FloorPlanSvg({
  nodes,
  edges,
  hazards = [],
  routePath = [],
  selectedNodeId,
  onSelectNode,
}: FloorPlanSvgProps) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const activeHazardNodeIds = new Set(
    hazards
      .filter((h) => !h.cleared_at && h.target_type === "NODE")
      .map((h) => h.target_id)
  );
  const activeHazardEdgeIds = new Set(
    hazards
      .filter((h) => !h.cleared_at && h.target_type === "EDGE")
      .map((h) => h.target_id)
  );

  const routeSegments = new Set<string>();
  for (let i = 0; i < routePath.length - 1; i++) {
    routeSegments.add(`${routePath[i]}->${routePath[i + 1]}`);
    routeSegments.add(`${routePath[i + 1]}->${routePath[i]}`);
  }
  const routeNodeSet = new Set(routePath);
  const originCode = routePath[0];

  return (
    <div className="w-full overflow-hidden border border-[#dfddd4] bg-[#faf9f5] p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-wider text-[#5c5b57]">
        <span>
          Architectural Floor Graph {onSelectNode ? "· Click node to target" : ""}
        </span>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 bg-[#047857]" /> Route / Exit
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 bg-[#c81e1e]" /> Hazard
          </span>
        </div>
      </div>
      <svg viewBox="0 0 110 60" className="h-64 w-full select-none">
        <defs>
          <pattern id="cad-grid" width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M 10 0 L 0 0 0 10" fill="none" stroke="#ebe9e1" strokeWidth="0.3" />
          </pattern>
        </defs>
        <rect width="110" height="60" fill="url(#cad-grid)" />

        {edges.map((edge) => {
          const from = nodeMap.get(edge.from_node_id);
          const to = nodeMap.get(edge.to_node_id);
          if (!from || !to) return null;
          const x1 = from.x ?? 10;
          const y1 = from.y ?? 10;
          const x2 = to.x ?? 50;
          const y2 = to.y ?? 10;
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          const isHazard = activeHazardEdgeIds.has(edge.id) || edge.blocked;
          const isRoute = routeSegments.has(`${from.code}->${to.code}`);
          return (
            <g key={edge.id}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={isHazard ? "#c81e1e" : isRoute ? "#047857" : "#c7c4b8"}
                strokeWidth={isRoute ? 1.8 : 0.75}
                strokeDasharray={isHazard ? "2,1" : undefined}
              />
              <text
                x={mx}
                y={my - 1.2}
                textAnchor="middle"
                fill={isRoute ? "#065f46" : "#8c897f"}
                fontSize="2.1"
                fontFamily="monospace"
              >
                {edge.cost_meters}m
              </text>
            </g>
          );
        })}

        {nodes.map((node) => {
          const isHazard = activeHazardNodeIds.has(node.id) || node.blocked;
          const isRoute = routeNodeSet.has(node.code);
          const isOrigin = originCode === node.code;
          const isSelected = selectedNodeId === node.id;
          const cx = node.x ?? 10;
          const cy = node.y ?? 10;

          let fill = "#ffffff";
          let stroke = "#5c5b57";
          if (node.is_exit) {
            fill = "#ecfdf5";
            stroke = "#047857";
          }
          if (isRoute) {
            fill = "#047857";
            stroke = "#064e3b";
          }
          if (isOrigin) {
            fill = "#141413";
            stroke = "#141413";
          }
          if (isHazard) {
            fill = "#fef2f2";
            stroke = "#c81e1e";
          }

          return (
            <g
              key={node.id}
              onClick={onSelectNode ? () => onSelectNode(node.id) : undefined}
              className={onSelectNode ? "cursor-pointer" : undefined}
            >
              {isSelected && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={4.5}
                  fill="none"
                  stroke="#141413"
                  strokeWidth={0.5}
                  strokeDasharray="1,1"
                />
              )}
              {node.node_type === "ROOM" ? (
                <rect
                  x={cx - 2.6}
                  y={cy - 2.6}
                  width={5.2}
                  height={5.2}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={0.85}
                />
              ) : (
                <circle cx={cx} cy={cy} r={2.8} fill={fill} stroke={stroke} strokeWidth={0.85} />
              )}
              <text
                x={cx}
                y={cy - 4.3}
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
