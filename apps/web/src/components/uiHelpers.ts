import type { CellLineageKind, PhylogenyNode, RarityLevel } from '@biology/shared';
import type { LanguageCode } from '../contracts';
import type { BranchNode } from '../storage/localDb';

export const RARITY_HEX: Record<RarityLevel, string> = {
  common: '#7dd3c8',
  adaptive: '#38bdf8',
  rare: '#a78bfa',
  epic: '#f59e0b',
  singularity: '#fb7185'
};

export const STOP_CODONS = new Set(['TAA', 'TAG', 'TGA']);

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function hueToCss(hue: number | undefined, fallback = 188): string {
  if (!Number.isFinite(hue)) return `hsl(${fallback}, 70%, 58%)`;
  const h = hue! > 2 ? hue! % 360 : hue! * 360;
  return `hsl(${((h % 360) + 360) % 360}, 72%, 58%)`;
}

export function formatNumber(value: number | undefined, digits = 0): string {
  if (!Number.isFinite(value)) return '0';
  const v = value!;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (Math.abs(v) >= 10_000) return `${(v / 1000).toFixed(1)}k`;
  return v.toFixed(digits);
}

export function formatSimTime(seconds: number | undefined): string {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds! : 0);
  if (s >= 86400) return `${(s / 86400).toFixed(2)} d`;
  if (s >= 3600) return `${(s / 3600).toFixed(2)} h`;
  if (s >= 60) return `${(s / 60).toFixed(1)} min`;
  return `${s.toFixed(1)} s`;
}

export function formatGeologicalYears(years: number | undefined): string {
  const y = Math.max(0, Number.isFinite(years) ? years! : 0);
  if (y >= 1_000_000) return `${(y / 1_000_000).toFixed(3)} Ma`;
  if (y >= 1000) return `${(y / 1000).toFixed(2)} ka`;
  return `${y.toFixed(0)} yr`;
}

export function formatBytes(bytes: number | undefined): string {
  const b = Math.max(0, Number.isFinite(bytes) ? bytes! : 0);
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${Math.round(b)} B`;
}

export interface CodonSlice {
  absStart: number;
  positions: number[];
  text: string;
  kind: 'start' | 'stop' | 'normal' | 'partial';
}

export function groupCodons(sequence: string, startPos = 0, length?: number): CodonSlice[] {
  const seq = sequence.toUpperCase().replace(/[^ATCG]/g, '');
  if (!seq.length) return [];
  const begin = clamp(Math.floor(startPos), 0, seq.length - 1);
  const end = length !== undefined ? clamp(begin + Math.max(0, Math.floor(length)), begin, seq.length) : seq.length;
  const byCodon = new Map<number, number[]>();
  const order: number[] = [];
  for (let pos = begin; pos < end; pos += 1) {
    const key = Math.floor(pos / 3);
    if (!byCodon.has(key)) {
      byCodon.set(key, []);
      order.push(key);
    }
    byCodon.get(key)!.push(pos);
  }
  return order.map((key) => {
    const positions = byCodon.get(key)!;
    const full = seq.slice(key * 3, key * 3 + 3);
    let kind: CodonSlice['kind'] = 'normal';
    if (full === 'ATG') kind = 'start';
    else if (full.length === 3 && STOP_CODONS.has(full)) kind = 'stop';
    else if (positions.length < 3) kind = 'partial';
    return {
      absStart: key * 3,
      positions,
      text: positions.map((p) => seq[p]!).join(''),
      kind
    };
  });
}

export function buildCodonWindow(
  sequence: string,
  cursor: number,
  radius = 90
): { sequence: string; startPos: number; endPos: number; codons: CodonSlice[] } {
  const seq = sequence.toUpperCase().replace(/[^ATCG]/g, 'A');
  if (seq.length === 0) return { sequence: '', startPos: 0, endPos: 0, codons: [] };
  const cur = clamp(Math.round(cursor), 0, seq.length - 1);
  const windowSize = Math.max(3, radius * 2);
  const startPos = clamp(cur - Math.floor(windowSize / 2), 0, Math.max(0, seq.length - windowSize));
  const endPos = Math.min(seq.length, startPos + windowSize);
  return {
    sequence: seq.slice(startPos, endPos),
    startPos,
    endPos,
    codons: groupCodons(seq, startPos, endPos - startPos)
  };
}

export function findMotifPosition(sequence: string, motif: string, fromIndex = 0): number {
  const seq = sequence.toUpperCase();
  const m = motif.toUpperCase();
  if (!m) return -1;
  const direct = seq.indexOf(m, clamp(fromIndex, 0, seq.length));
  if (direct >= 0) return direct;
  return seq.indexOf(m, 0);
}

export interface PhylogenyLayoutItem {
  node: PhylogenyNode;
  x: number;
  y: number;
  depth: number;
}

export interface PhylogenyLayoutEdge {
  id: string;
  fromId: string;
  toId: string;
  d: string;
  extinct: boolean;
}

export function layoutPhylogeny(
  nodes: PhylogenyNode[],
  options: { colGap?: number; rowGap?: number; padX?: number; padY?: number } = {}
): { items: PhylogenyLayoutItem[]; edges: PhylogenyLayoutEdge[]; width: number; height: number } {
  const colGap = options.colGap ?? 150;
  const rowGap = options.rowGap ?? 38;
  const padX = options.padX ?? 24;
  const padY = options.padY ?? 26;
  const map = new Map(nodes.map((n) => [n.speciesId, n]));
  const childrenOf = (n: PhylogenyNode): string[] => {
    const listed = (n.children ?? []).filter((id) => map.has(id));
    if (listed.length) return listed;
    return nodes.filter((other) => other.parentSpeciesId === n.speciesId).map((o) => o.speciesId);
  };
  const roots = nodes.filter((n) => !n.parentSpeciesId || !map.has(n.parentSpeciesId));
  const positions = new Map<string, { depth: number; y: number }>();
  let nextLeaf = 0;
  const visited = new Set<string>();

  const visit = (id: string, depth: number): number => {
    if (visited.has(id)) return positions.get(id)?.y ?? 0;
    visited.add(id);
    const node = map.get(id);
    if (!node) return 0;
    const kids = childrenOf(node).filter((cid) => !visited.has(cid));
    let y: number;
    if (kids.length === 0) {
      y = nextLeaf * rowGap;
      nextLeaf += 1;
    } else {
      const ys = kids.map((cid) => visit(cid, depth + 1));
      y = (Math.min(...ys) + Math.max(...ys)) / 2;
    }
    positions.set(id, { depth, y });
    return y;
  };

  for (const root of roots) visit(root.speciesId, 0);
  for (const node of nodes) if (!visited.has(node.speciesId)) visit(node.speciesId, 0);

  const items: PhylogenyLayoutItem[] = [];
  let maxDepth = 0;
  for (const node of nodes) {
    const p = positions.get(node.speciesId) ?? { depth: 0, y: 0 };
    maxDepth = Math.max(maxDepth, p.depth);
    items.push({ node, depth: p.depth, x: padX + p.depth * colGap, y: padY + p.y });
  }

  const byId = new Map(items.map((i) => [i.node.speciesId, i]));
  const edges: PhylogenyLayoutEdge[] = [];
  for (const item of items) {
    for (const childId of childrenOf(item.node)) {
      const child = byId.get(childId);
      if (!child || child.x <= item.x) continue;
      const x1 = item.x;
      const y1 = item.y;
      const x2 = child.x;
      const y2 = child.y;
      const mid = (x1 + x2) / 2;
      edges.push({
        id: `${item.node.speciesId}->${childId}`,
        fromId: item.node.speciesId,
        toId: childId,
        d: `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`,
        extinct: child.node.extinct
      });
    }
  }

  return {
    items,
    edges,
    width: Math.max(420, padX * 2 + (maxDepth + 1) * colGap + 120),
    height: Math.max(220, padY * 2 + Math.max(1, nextLeaf) * rowGap)
  };
}

export interface BranchLayoutItem {
  node: BranchNode;
  x: number;
  y: number;
  isActive: boolean;
  isHead: boolean;
}

export interface BranchLayoutEdge {
  id: string;
  d: string;
  active: boolean;
}

export function layoutBranchTree(
  nodes: BranchNode[],
  activeBranchId: string | null,
  options: { colGap?: number; laneGap?: number; padX?: number; padY?: number } = {}
): { items: BranchLayoutItem[]; edges: BranchLayoutEdge[]; width: number; height: number } {
  const colGap = options.colGap ?? 118;
  const laneGap = options.laneGap ?? 46;
  const padX = options.padX ?? 30;
  const padY = options.padY ?? 28;
  const map = new Map(nodes.map((n) => [n.id, n]));
  const childrenOf = (n: BranchNode): BranchNode[] => {
    const listed = (n.children ?? []).map((id) => map.get(id)).filter((c): c is BranchNode => Boolean(c));
    if (listed.length) return [...listed].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return nodes.filter((o) => o.parentId === n.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  };

  const roots = nodes
    .filter((n) => !n.parentId || !map.has(n.parentId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.tick - b.tick);
  const order: BranchNode[] = [];
  const visited = new Set<string>();
  const walk = (n: BranchNode) => {
    if (visited.has(n.id)) return;
    visited.add(n.id);
    order.push(n);
    for (const c of childrenOf(n)) walk(c);
  };
  for (const r of roots) walk(r);
  for (const n of nodes) walk(n);

  const laneMap = new Map<string, number>();
  let nextLeaf = 0;
  const assignLane = (n: BranchNode): number => {
    if (laneMap.has(n.id)) return laneMap.get(n.id)!;
    const kids = childrenOf(n);
    let lane: number;
    if (kids.length === 0) {
      lane = nextLeaf;
      nextLeaf += 1;
    } else {
      const lanes = kids.map(assignLane);
      lane = (Math.min(...lanes) + Math.max(...lanes)) / 2;
    }
    laneMap.set(n.id, lane);
    return lane;
  };
  for (const r of roots) assignLane(r);
  for (const n of order) assignLane(n);

  const activeAncestors = new Set<string>();
  let cursor = activeBranchId ? map.get(activeBranchId) : undefined;
  while (cursor) {
    activeAncestors.add(cursor.id);
    cursor = cursor.parentId ? map.get(cursor.parentId) : undefined;
  }

  const xIndex = new Map(order.map((n, idx) => [n.id, idx]));
  const items: BranchLayoutItem[] = order.map((node, idx) => ({
    node,
    x: padX + idx * colGap,
    y: padY + (laneMap.get(node.id) ?? 0) * laneGap,
    isActive: node.id === activeBranchId || activeAncestors.has(node.id),
    isHead: Boolean(node.isCurrentHead) || node.id === activeBranchId
  }));

  const itemById = new Map(items.map((i) => [i.node.id, i]));
  const edges: BranchLayoutEdge[] = [];
  for (const item of items) {
    for (const child of childrenOf(item.node)) {
      const target = itemById.get(child.id);
      if (!target) continue;
      const mid = (item.x + target.x) / 2;
      edges.push({
        id: `${item.node.id}:${child.id}`,
        d: `M ${item.x} ${item.y} C ${mid} ${item.y}, ${mid} ${target.y}, ${target.x} ${target.y}`,
        active: item.isActive && activeAncestors.has(child.id)
      });
    }
  }

  return {
    items,
    edges,
    width: Math.max(640, padX * 2 + Math.max(1, order.length) * colGap),
    height: Math.max(170, padY * 2 + Math.max(1, nextLeaf) * laneGap)
  };
}

const CELL_COLORS: Record<CellLineageKind, string> = {
  stem: '#5eead4',
  epithelial: '#38bdf8',
  muscle: '#f59e0b',
  sensory_light: '#fde047',
  sensory_chemical: '#a7f3d0',
  sensory_touch: '#93c5fd',
  neural: '#c4b5fd',
  digestive: '#fb923c',
  photosynthetic: '#34d399',
  endothelial: '#2dd4bf',
  structural: '#94a3b8',
  germ: '#f472b6',
  immune: '#fb7185'
};

export function cellLineageColor(kind: string): string {
  return CELL_COLORS[kind as CellLineageKind] ?? '#7dd3fc';
}

export function triggerLabel(trigger: string, locale: LanguageCode): string {
  const map: Record<string, [string, string]> = {
    constitutive: ['组成型持续表达', 'Constitutive'],
    nutrient: ['营养感应触发', 'Nutrient'],
    light: ['光信号触发', 'Light'],
    temperature: ['温度感应触发', 'Temperature'],
    toxin: ['毒素胁迫触发', 'Toxin'],
    crowding: ['密度拥挤触发', 'Crowding'],
    damage: ['损伤应激触发', 'Damage']
  };
  const pair = map[trigger];
  return pair ? (locale === 'zh' ? pair[0] : pair[1]) : trigger;
}

export function macroKindLabel(kind: string, locale: LanguageCode): string {
  const map: Record<string, [string, string]> = {
    metabolism: ['代谢速率', 'Metabolism'],
    size: ['体型尺度', 'Body size'],
    division: ['分裂倾向', 'Division'],
    adhesion: ['细胞黏附', 'Adhesion'],
    motility: ['运动推进', 'Motility'],
    defense: ['防御护甲', 'Defense'],
    sensory: ['感知敏锐', 'Sensory'],
    reproduction: ['繁殖投入', 'Reproduction'],
    repair: ['DNA 修复', 'DNA repair'],
    longevity: ['寿命延展', 'Longevity']
  };
  const pair = map[kind];
  return pair ? (locale === 'zh' ? pair[0] : pair[1]) : kind;
}

export function lineageKindLabel(kind: string, locale: LanguageCode): string {
  const map: Record<string, [string, string]> = {
    stem: ['干细胞', 'Stem'],
    epithelial: ['上皮细胞', 'Epithelial'],
    muscle: ['肌细胞', 'Muscle'],
    sensory_light: ['感光细胞', 'Light sensory'],
    sensory_chemical: ['化学感受', 'Chemo sensory'],
    sensory_touch: ['触觉感受', 'Touch sensory'],
    neural: ['神经细胞', 'Neural'],
    digestive: ['消化细胞', 'Digestive'],
    photosynthetic: ['光合细胞', 'Photosynthetic'],
    endothelial: ['内皮细胞', 'Endothelial'],
    structural: ['结构支撑', 'Structural'],
    germ: ['生殖细胞', 'Germ'],
    immune: ['免疫细胞', 'Immune']
  };
  const pair = map[kind];
  return pair ? (locale === 'zh' ? pair[0] : pair[1]) : kind;
}

export async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below.
  }
  try {
    if (typeof document === 'undefined') return false;
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function downloadTextBlob(fileName: string, content: string | Uint8Array, mime = 'application/octet-stream'): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
