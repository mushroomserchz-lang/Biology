import type { Genome, RandomSource } from '@biology/shared';

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

export function finiteOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

export function round4(value: number): number {
  return Math.round(finiteOr(value, 0) * 10000) / 10000;
}

export function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i) & 0xff;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function fnv1a64Hex(text: string): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h ^= BigInt(code & 0xff);
    h = (h * prime) & mask;
    if (code > 0xff) {
      h ^= BigInt(code >>> 8);
      h = (h * prime) & mask;
    }
  }
  return h.toString(16).padStart(16, '0');
}

export function hash8(text: string): string {
  return fnv1a32(text).toString(16).padStart(8, '0');
}

export function cloneGenome(genome: Genome): Genome {
  return {
    chromosomes: genome.chromosomes.map((chrom) => ({
      id: chrom.id,
      label: chrom.label,
      homologs: [...chrom.homologs]
    })),
    epigenetics: genome.epigenetics.map((mark) => ({ ...mark })),
    replicationFidelity: genome.replicationFidelity,
    lineageId: genome.lineageId,
    generation: genome.generation
  };
}

export function createDeterministicRng(seed = 0x9e3779b9): RandomSource {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let spare: number | null = null;
  return {
    next,
    int(minInclusive: number, maxInclusive: number): number {
      if (maxInclusive < minInclusive) throw new Error('maxInclusive must be >= minInclusive');
      return minInclusive + Math.floor(next() * (maxInclusive - minInclusive + 1));
    },
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new Error('Cannot pick from an empty collection');
      return items[Math.floor(next() * items.length)]!;
    },
    gaussian(): number {
      if (spare !== null) {
        const s = spare;
        spare = null;
        return s;
      }
      let u = 0;
      while (u <= 1e-12) u = next();
      const mag = Math.sqrt(-2 * Math.log(u));
      const angle = 2 * Math.PI * next();
      spare = mag * Math.sin(angle);
      return mag * Math.cos(angle);
    }
  };
}
