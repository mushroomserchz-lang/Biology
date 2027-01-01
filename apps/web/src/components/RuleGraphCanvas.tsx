import { useRef } from 'react';
import type { DslGraphNode, DslNodeKind, DslRuleGraph } from '@biology/shared';

const NODE_W = 134;
const NODE_H = 46;

const KIND_COLOR: Record<DslNodeKind, string> = {
  signal: '#38bdf8',
  constant: '#94a3b8',
  math: '#2dd4bf',
  compare: '#a78bfa',
  logic: '#c4b5fd',
  condition: '#f59e0b',
  memory: '#fb7185',
  output: '#5eead4'
};

interface Props {
  graph: DslRuleGraph;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  connectingFromId: string | null;
  onSelectNode: (id: string | null) => void;
  onSelectEdge: (id: string | null) => void;
  onMoveNode: (id: string, x: number, y: number) => void;
  onStartConnect: (id: string) => void;
  onCompleteConnect: (targetId: string) => void;
}

export function RuleGraphCanvas({
  graph,
  selectedNodeId,
  selectedEdgeId,
  connectingFromId,
  onSelectNode,
  onSelectEdge,
  onMoveNode,
  onStartConnect,
  onCompleteConnect
}: Props) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ id: string; startClientX: number; startClientY: number; origX: number; origY: number; moved: boolean } | null>(null);

  const nodeById = new Map<string, DslGraphNode>(graph.nodes.map((n) => [n.id, n]));

  const toSvgDelta = (dx: number, dy: number): { x: number; y: number } => {
    const el = svgRef.current;
    if (!el) return { x: dx, y: dy };
    const rect = el.getBoundingClientRect();
    const scaleX = rect.width > 0 ? 660 / rect.width : 1;
    const scaleY = rect.height > 0 ? 350 / rect.height : 1;
    return { x: dx * scaleX, y: dy * scaleY };
  };

  return (
    <div className="graph-svg-wrap" style={{ position: 'relative' }}>
      {connectingFromId ? (
        <div style={{ padding: '5px 9px', fontSize: 11, color: '#fde68a', background: 'rgba(245,158,11,0.12)', borderBottom: '1px solid rgba(245,158,11,0.25)' }}>
          连线模式：已选起点「{nodeById.get(connectingFromId)?.label ?? connectingFromId}」，请点击目标节点左侧端口圆点完成连接（按 Esc 或再次点击端口取消）。
        </div>
      ) : null}
      <svg
        ref={svgRef}
        width="100%"
        height="340"
        viewBox="0 0 660 350"
        style={{ display: 'block', minWidth: 520, touchAction: 'none' }}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) {
            onSelectNode(null);
            onSelectEdge(null);
          }
        }}
      >
        <defs>
          <marker id="dsl-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
            <path d="M0 0L7 3.5L0 7Z" fill="#38bdf8" />
          </marker>
          <marker id="dsl-arrow-active" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
            <path d="M0 0L7 3.5L0 7Z" fill="#fb7185" />
          </marker>
        </defs>

        {graph.edges.map((edge) => {
          const src = nodeById.get(edge.source);
          const dst = nodeById.get(edge.target);
          if (!src || !dst) return null;
          const x1 = src.position.x + NODE_W;
          const y1 = src.position.y + NODE_H / 2;
          const x2 = dst.position.x;
          const y2 = dst.position.y + NODE_H / 2;
          const mx = (x1 + x2) / 2;
          const isSel = edge.id === selectedEdgeId;
          return (
            <g key={edge.id} style={{ cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); onSelectEdge(edge.id); onSelectNode(null); }}>
              <path d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`} fill="none" stroke="transparent" strokeWidth="12" />
              <path
                d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                fill="none"
                stroke={isSel ? '#fb7185' : '#38bdf8'}
                strokeOpacity={isSel ? 1 : 0.62}
                strokeWidth={isSel ? 2.4 : 1.5}
                markerEnd={isSel ? 'url(#dsl-arrow-active)' : 'url(#dsl-arrow)'}
              />
            </g>
          );
        })}

        {graph.nodes.map((node) => {
          const color = KIND_COLOR[node.kind];
          const isSel = node.id === selectedNodeId;
          const isConnectSource = node.id === connectingFromId;
          return (
            <g
              key={node.id}
              className="dsl-node-box"
              transform={`translate(${node.position.x}, ${node.position.y})`}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectNode(node.id);
                onSelectEdge(null);
                dragRef.current = {
                  id: node.id,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  origX: node.position.x,
                  origY: node.position.y,
                  moved: false
                };
                const target = e.currentTarget as SVGGElement;
                target.setPointerCapture?.(e.pointerId);

                const onMove = (ev: PointerEvent) => {
                  const d = dragRef.current;
                  if (!d) return;
                  const delta = toSvgDelta(ev.clientX - d.startClientX, ev.clientY - d.startClientY);
                  if (Math.abs(delta.x) + Math.abs(delta.y) > 3) d.moved = true;
                  const nx = Math.max(4, Math.min(510, Math.round(d.origX + delta.x)));
                  const ny = Math.max(4, Math.min(296, Math.round(d.origY + delta.y)));
                  onMoveNode(d.id, nx, ny);
                };
                const onUp = () => {
                  dragRef.current = null;
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                };
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
              }}
            >
              <rect
                x={0}
                y={0}
                width={NODE_W}
                height={NODE_H}
                rx={8}
                fill={isSel ? 'rgba(22, 68, 88, 0.97)' : 'rgba(9, 28, 48, 0.97)'}
                stroke={isSel ? '#ffffff' : isConnectSource ? '#f59e0b' : color}
                strokeWidth={isSel || isConnectSource ? 2 : 1.2}
              />
              <rect x={0} y={0} width={5} height={NODE_H} rx={2} fill={color} />
              <text x={13} y={18} fill="#e2f3f8" fontSize="11" fontWeight="600">
                {node.label.length > 10 ? `${node.label.slice(0, 10)}..` : node.label}
              </text>
              <text x={13} y={33} fill={color} fontSize="9.5">
                {node.kind}{node.kind === 'output' ? ` : ${String(node.config.target ?? '')}` : node.kind === 'signal' ? ` : ${String(node.config.signal ?? '')}` : ''}
              </text>

              {node.kind !== 'output' ? (
                <circle
                  cx={NODE_W}
                  cy={NODE_H / 2}
                  r={5.5}
                  fill="#071526"
                  stroke={color}
                  strokeWidth={2}
                  style={{ cursor: 'crosshair' }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onStartConnect(node.id);
                  }}
                >
                  <title>从该节点输出端口开始连线</title>
                </circle>
              ) : null}

              <circle
                cx={0}
                cy={NODE_H / 2}
                r={5.5}
                fill={connectingFromId && connectingFromId !== node.id ? '#f59e0b' : '#071526'}
                stroke={connectingFromId && connectingFromId !== node.id ? '#f59e0b' : color}
                strokeWidth={2}
                style={{ cursor: 'crosshair' }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onCompleteConnect(node.id);
                }}
              >
                <title>连接到此目标节点输入端口</title>
              </circle>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
