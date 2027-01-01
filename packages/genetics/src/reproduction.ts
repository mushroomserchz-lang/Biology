import type { Genome, RandomSource } from '@biology/shared';
import type { MateCompatibility } from './types';
import { clamp, finiteOr } from './utils';

export const MAX_PLOIDY = 8;
const KMER_DIM = 1024;

function randomDifferentBase(rng: RandomSource, current: string): string {
  const bases = ['A', 'T', 'C', 'G'];
  const options = bases.filter((b) => b !== current);
  return options[rng.int(0, options.length - 1)]!;
}

function applyPointMutations(seq: string, rate: number, rng: RandomSource): string {
  if (rate <= 0 || seq.length === 0) return seq;
  const chars = seq.split('');
  const logSurvival = Math.log(1 - Math.min(0.5, rate));
  let pos = 0;
  let count = 0;
  while (pos < chars.length && count < 500) {
    const u = Math.max(1e-12, rng.next());
    const step = Math.max(1, Math.floor(Math.log(u) / logSurvival) + 1);
    pos += step - 1;
    if (pos < chars.length) {
      chars[pos] = randomDifferentBase(rng, chars[pos]!);
      count += 1;
    }
    pos += 1;
  }
  return chars.join('');
}

function recombinePair(h0: string, h1: string, crossovers: number, rng: RandomSource): string {
  if (crossovers <= 0 || h0 === h1 || h1.length === 0) return h0;
  const maxLen = Math.max(h0.length, h1.length);
  if (maxLen < 6) return rng.next() < 0.5 ? h0 : h1;

  const count = Math.min(crossovers, Math.min(8, maxLen - 2));
  const positions: number[] = [];
  const minP = Math.floor(maxLen * 0.05);
  const maxP = Math.max(minP + 1, Math.floor(maxLen * 0.95));
  let guard = 0;
  while (positions.length < count && guard < 500) {
    const p = rng.int(minP, Math.max(minP, maxP - 1));
    if (!positions.includes(p)) positions.push(p);
    guard += 1;
  }
  positions.sort((a, b) => a - b);

  const strands = [h0, h1];
  let active = rng.next() < 0.5 ? 0 : 1;
  let cursor = 0;
  let out = '';
  for (const p of positions) {
    const strand = strands[active]!;
    if (cursor < p) out += strand.slice(cursor, Math.min(p, strand.length));
    cursor = p;
    active = 1 - active;
  }
  const last = strands[active]!;
  if (cursor < last.length) out += last.slice(cursor);
  if (out.length === 0) out = strands[0]!.slice(0, Math.max(1, strands[0]!.length));
  return out;
}

export function createGameteFromGenome(
  genome: Genome,
  kind: 'sperm' | 'ovum',
  rng: RandomSource,
  recombinationRate?: number
): { gameteGenome: Genome; crossovers: number } {
  const recombScale = clamp(finiteOr(recombinationRate, 1), 0, 4);
  const fidelity = clamp(finiteOr(genome.replicationFidelity, 0.99), 0.5, 0.9999);
  const baseGameticRate = (1 - fidelity) * 0.04 * (kind === 'sperm' ? 1.15 : 0.85);
  let totalCrossovers = 0;

  const chromosomes = genome.chromosomes.map((chrom) => {
    const homologs = chrom.homologs.length > 0 ? chrom.homologs : ['A'];
    const h0 = homologs[0]!;
    const h1 = homologs.length > 1 ? homologs[1]! : h0;

    let crossoversHere = 0;
    if (homologs.length > 1 && recombScale > 0) {
      const desired = rng.int(1, 3);
      for (let i = 0; i < desired; i += 1) {
        if (rng.next() < Math.min(1, recombScale)) crossoversHere += 1;
      }
    }
    totalCrossovers += crossoversHere;

    const recombined = recombinePair(h0, h1, crossoversHere, rng);
    const recombinant = applyPointMutations(recombined, baseGameticRate, rng);

    return {
      id: chrom.id,
      label: chrom.label,
      homologs: [recombinant.length > 0 ? recombinant : h0]
    };
  });

  return {
    gameteGenome: {
      chromosomes,
      epigenetics: [],
      replicationFidelity: genome.replicationFidelity,
      lineageId: genome.lineageId,
      generation: genome.generation + 1
    },
    crossovers: totalCrossovers
  };
}

function shuffleStrings(items: string[], rng: RandomSource): string[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = rng.int(0, i);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

export function fertilizeGametes(
  male: Genome,
  female: Genome,
  rng: RandomSource
): { genome: Genome; compatible: boolean; chromosomeMismatches: number } {
  const maleCount = male.chromosomes.length;
  const femaleCount = female.chromosomes.length;
  const countDiff = Math.abs(maleCount - femaleCount);
  const minCount = Math.min(maleCount, femaleCount);

  const usedFemale = new Set<number>();
  let chromosomeMismatches = 0;
  let aneuploidClamps = 0;
  const outChromosomes: Genome['chromosomes'] = [];

  for (let i = 0; i < maleCount; i += 1) {
    const mc = male.chromosomes[i]!;
    let matchIdx = female.chromosomes.findIndex((fc, idx) => !usedFemale.has(idx) && fc.id === mc.id);
    if (matchIdx < 0) {
      matchIdx = female.chromosomes.findIndex((_, idx) => !usedFemale.has(idx) && Math.abs(idx - i) <= 1);
    }
    const fc = matchIdx >= 0 ? female.chromosomes[matchIdx]! : undefined;
    if (matchIdx >= 0) usedFemale.add(matchIdx);

    const mHom = mc.homologs;
    const fHom = fc ? fc.homologs : [];
    if (mHom.length !== fHom.length) chromosomeMismatches += 1;
    if (!fc) chromosomeMismatches += 1;

    let combined = [...mHom, ...fHom].filter((s) => typeof s === 'string' && s.length > 0);
    if (combined.length === 0) combined = ['ATGC'];
    combined = shuffleStrings(combined, rng);
    if (combined.length > MAX_PLOIDY) {
      aneuploidClamps += combined.length - MAX_PLOIDY;
      combined = combined.slice(0, MAX_PLOIDY);
    }

    outChromosomes.push({
      id: mc.id,
      label: mc.label || fc?.label || `chromosome_${i + 1}`,
      homologs: combined
    });
  }

  for (let j = 0; j < femaleCount; j += 1) {
    if (usedFemale.has(j)) continue;
    const fc = female.chromosomes[j]!;
    chromosomeMismatches += 1;
    const homs = shuffleStrings(fc.homologs, rng).slice(0, MAX_PLOIDY);
    if (fc.homologs.length > MAX_PLOIDY) aneuploidClamps += fc.homologs.length - MAX_PLOIDY;
    outChromosomes.push({
      id: fc.id,
      label: fc.label,
      homologs: homs.length > 0 ? homs : ['ATGC']
    });
  }

  const countMismatchSevere =
    countDiff >= 2 || (countDiff === 1 && minCount <= 2) || (minCount > 0 && countDiff / minCount > 0.25);
  const aneuploidySevere = aneuploidClamps >= 2 || chromosomeMismatches >= 4 || minCount === 0;
  const compatible = !countMismatchSevere && !aneuploidySevere;

  const epigenetics = [...male.epigenetics, ...female.epigenetics].map((m) => ({
    ...m,
    methylation: Math.round(m.methylation * 50) / 100,
    activation: Math.round(m.activation * 50) / 100
  }));

  return {
    genome: {
      chromosomes: outChromosomes,
      epigenetics,
      replicationFidelity: clamp((male.replicationFidelity + female.replicationFidelity) / 2, 0.5, 0.9999),
      lineageId: male.lineageId || female.lineageId,
      generation: Math.max(male.generation, female.generation) + 1
    },
    compatible,
    chromosomeMismatches
  };
}

function computeKmerAndComposition(genome: Genome): {
  kmer: Float64Array;
  lengths: number[];
  chromLengths: Map<string, number>;
  totalLength: number;
  baseCounts: [number, number, number, number];
} {
  const kmerSum = new Float64Array(KMER_DIM);
  const lengths: number[] = [];
  const chromLengths = new Map<string, number>();
  const baseCounts: [number, number, number, number] = [0, 0, 0, 0];
  let totalLength = 0;

  const digit = (code: number): number => {
    if (code === 65) return 0;
    if (code === 67) return 1;
    if (code === 71) return 2;
    if (code === 84) return 3;
    return -1;
  };

  for (const chrom of genome.chromosomes) {
    let cLen = 0;
    for (const hom of chrom.homologs) {
      cLen += hom.length;
      totalLength += hom.length;
      lengths.push(hom.length);
      if (hom.length >= 5) {
        const freq = new Float64Array(KMER_DIM);
        let code = 0;
        let run = 0;
        let validWindows = 0;
        for (let i = 0; i < hom.length; i += 1) {
          const ch = hom.charCodeAt(i);
          const d = digit(ch);
          if (ch === 65) baseCounts[0] += 1;
          else if (ch === 67) baseCounts[1] += 1;
          else if (ch === 71) baseCounts[2] += 1;
          else if (ch === 84) baseCounts[3] += 1;
          if (d < 0) {
            run = 0;
            code = 0;
            continue;
          }
          code = ((code << 2) | d) & 1023;
          run += 1;
          if (run >= 5) {
            freq[code]! += 1;
            validWindows += 1;
          }
        }
        if (validWindows > 0) {
          for (let k = 0; k < KMER_DIM; k += 1) kmerSum[k]! += freq[k]! / validWindows;
        }
      }
    }
    chromLengths.set(chrom.id, (chromLengths.get(chrom.id) ?? 0) + cLen);
  }

  const normKmer = new Float64Array(KMER_DIM);
  let sum = 0;
  for (let k = 0; k < KMER_DIM; k += 1) sum += kmerSum[k]!;
  if (sum > 0) {
    for (let k = 0; k < KMER_DIM; k += 1) normKmer[k] = kmerSum[k]! / sum;
  }
  return { kmer: normKmer, lengths, chromLengths, totalLength, baseCounts };
}

function baseDigitCode(code: number): number {
  if (code === 65) return 0;
  if (code === 67) return 1;
  if (code === 71) return 2;
  if (code === 84) return 3;
  return -1;
}

function alignedKmerMismatch(a: string, b: string): { mismatch: number; windows: number } {
  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);
  const windows = Math.max(1, maxLen - 4);
  let codeA = 0;
  let codeB = 0;
  let run = 0;
  let matched = 0;
  let validWindows = 0;
  for (let i = 0; i < minLen; i += 1) {
    const da = baseDigitCode(a.charCodeAt(i));
    const db = baseDigitCode(b.charCodeAt(i));
    if (da < 0 || db < 0) {
      run = 0;
      codeA = 0;
      codeB = 0;
      continue;
    }
    codeA = ((codeA << 2) | da) & 1023;
    codeB = ((codeB << 2) | db) & 1023;
    run += 1;
    if (run >= 5) {
      validWindows += 1;
      if (codeA === codeB) matched += 1;
    }
  }
  void validWindows;
  void minLen;
  return { mismatch: clamp(1 - matched / windows, 0, 1), windows };
}

export function measureGeneticDistance(a: Genome, b: Genome): number {
  if (a === b) return 0;
  const pa = computeKmerAndComposition(a);
  const pb = computeKmerAndComposition(b);

  let kmerL1 = 0;
  for (let i = 0; i < KMER_DIM; i += 1) kmerL1 += Math.abs(pa.kmer[i]! - pb.kmer[i]!);
  const dKmer = clamp(kmerL1 * 0.5, 0, 1);

  let mismatchWeighted = 0;
  let windowWeight = 0;
  const bById = new Map(b.chromosomes.map((c) => [c.id, c] as const));
  const usedB = new Set<string>();
  for (let i = 0; i < a.chromosomes.length; i += 1) {
    const ac = a.chromosomes[i]!;
    const bc = bById.get(ac.id) ?? b.chromosomes[i];
    if (!bc) continue;
    usedB.add(bc.id);
    const pairs = Math.max(ac.homologs.length, bc.homologs.length, 1);
    for (let h = 0; h < pairs; h += 1) {
      const ah = ac.homologs[Math.min(h, ac.homologs.length - 1)] ?? '';
      const bh = bc.homologs[Math.min(h, bc.homologs.length - 1)] ?? '';
      const res = alignedKmerMismatch(ah, bh);
      mismatchWeighted += res.mismatch * res.windows;
      windowWeight += res.windows;
    }
  }
  const unmatchedChromLength = b.chromosomes
    .filter((c) => !usedB.has(c.id))
    .reduce((s, c) => s + (c.homologs[0]?.length ?? 0), 0);
  const meanKmerPosMismatch = windowWeight > 0 ? mismatchWeighted / (windowWeight + unmatchedChromLength) : 1;

  const dLen = Math.abs(pa.totalLength - pb.totalLength) / Math.max(pa.totalLength, pb.totalLength, 1);
  const ca = a.chromosomes.length;
  const cb = b.chromosomes.length;
  const dChrom = Math.abs(ca - cb) / Math.max(ca, cb, 1);

  const raw = 1.0 * meanKmerPosMismatch + 0.45 * Math.min(1, dKmer * 5) + 0.35 * dLen + 0.45 * dChrom;
  return roundDistance(clamp(raw, 0, 2));
}

function roundDistance(v: number): number {
  return Math.round(v * 10000) / 10000;
}

export function estimateReproductiveIsolation(a: Genome, b: Genome): MateCompatibility {
  const distance = measureGeneticDistance(a, b);
  const ca = a.chromosomes.length;
  const cb = b.chromosomes.length;
  const countDiff = Math.abs(ca - cb);
  const minCount = Math.max(1, Math.min(ca, cb));
  const reproductivelyIsolated =
    countDiff >= 2 || (countDiff === 1 && countDiff / minCount > 0.4) || distance >= 0.95;
  let compatibilityScore = clamp(1 - distance * 0.85 - countDiff * 0.2, 0, 1);
  if (reproductivelyIsolated) compatibilityScore = Math.min(compatibilityScore, 0.2);
  return {
    distance,
    reproductivelyIsolated,
    compatibilityScore: Math.round(compatibilityScore * 10000) / 10000
  };
}
