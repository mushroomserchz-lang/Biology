import type { Genome, GenomeExpression, RandomSource, TraitName } from '@biology/shared';
import { TRAIT_NAMES } from '@biology/shared';

export const T: Record<TraitName, number> = (() => {
  const out = {} as Record<TraitName, number>;
  for (let i = 0; i < TRAIT_NAMES.length; i += 1) {
    out[TRAIT_NAMES[i]!] = i;
  }
  return out;
})();

export function t(expr: GenomeExpression, name: TraitName): number {
  const raw = expr.traits.values[T[name]] ?? 0;
  if (!Number.isFinite(raw)) return 0;
  return clamp(raw, 0, 1);
}

export function rawTrait(expr: GenomeExpression, name: TraitName): number {
  const raw = expr.traits.values[T[name]] ?? 0;
  return Number.isFinite(raw) ? raw : 0;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

export function lerp(a: number, b: number, tValue: number): number {
  return a + (b - a) * tValue;
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function dist2(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export class IdGenerator {
  private counters = new Map<string, number>();

  next(prefix: string): string {
    const n = (this.counters.get(prefix) ?? 0) + 1;
    this.counters.set(prefix, n);
    return `${prefix}_${n.toString(36)}`;
  }

  reseedFromWorld(ids: Iterable<string>): void {
    for (const id of ids) {
      const idx = id.lastIndexOf('_');
      if (idx <= 0) continue;
      const prefix = id.slice(0, idx);
      const num = Number.parseInt(id.slice(idx + 1), 36);
      if (Number.isFinite(num)) {
        const prev = this.counters.get(prefix) ?? 0;
        if (num > prev) this.counters.set(prefix, num);
      }
    }
  }

  reset(): void {
    this.counters.clear();
  }
}

export function makeLineageId(rng: RandomSource, prefix = 'lin'): string {
  const a = Math.floor(rng.next() * 0xffffffff).toString(36);
  const b = Math.floor(rng.next() * 0xffffff).toString(36);
  return `${prefix}_${a}_${b}`;
}

export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function structuredOrJsonClone<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return cloneJson(value);
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function chromosomeSequenceLength(genome: Genome, chromosomeId: string): number {
  const chr = genome.chromosomes.find((c) => c.id === chromosomeId);
  return chr ? chr.homologs.reduce((m, h) => Math.max(m, h.length), 0) : 0;
}

export function pickRandomChromosomeId(genome: Genome, rng: RandomSource, preferredId?: string): string {
  if (preferredId && genome.chromosomes.some((c) => c.id === preferredId)) return preferredId;
  if (genome.chromosomes.length === 0) return 'chr_0';
  return rng.pick(genome.chromosomes).id;
}

export class SpatialHash {
  readonly cellSize: number;
  readonly cols: number;
  readonly rows: number;
  private buckets: number[][] = [];

  constructor(worldWidth: number, worldHeight: number, cellSize = 140) {
    this.cellSize = cellSize;
    this.cols = Math.max(1, Math.ceil(worldWidth / cellSize));
    this.rows = Math.max(1, Math.ceil(worldHeight / cellSize));
  }

  private bucketIndex(x: number, y: number): number {
    const cx = clamp(Math.floor(x / this.cellSize), 0, this.cols - 1);
    const cy = clamp(Math.floor(y / this.cellSize), 0, this.rows - 1);
    return cy * this.cols + cx;
  }

  rebuild(positions: Array<{ x: number; y: number }>): void {
    const total = this.cols * this.rows;
    if (this.buckets.length !== total) {
      this.buckets = Array.from({ length: total }, () => []);
    } else {
      for (let i = 0; i < total; i += 1) {
        const b = this.buckets[i];
        if (b && b.length > 0) b.length = 0;
      }
    }
    for (let i = 0; i < positions.length; i += 1) {
      const p = positions[i]!;
      const idx = this.bucketIndex(p.x, p.y);
      this.buckets[idx]!.push(i);
    }
  }

  forEachNear(x: number, y: number, radius: number, cb: (index: number) => void): void {
    const minCx = clamp(Math.floor((x - radius) / this.cellSize), 0, this.cols - 1);
    const maxCx = clamp(Math.floor((x + radius) / this.cellSize), 0, this.cols - 1);
    const minCy = clamp(Math.floor((y - radius) / this.cellSize), 0, this.rows - 1);
    const maxCy = clamp(Math.floor((y + radius) / this.cellSize), 0, this.rows - 1);
    for (let cy = minCy; cy <= maxCy; cy += 1) {
      for (let cx = minCx; cx <= maxCx; cx += 1) {
        const bucket = this.buckets[cy * this.cols + cx];
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k += 1) cb(bucket[k]!);
      }
    }
  }
}
