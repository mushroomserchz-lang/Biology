import { estimateReproductiveIsolation, measureGeneticDistance } from '@biology/genetics';
import type { MateCompatibility } from '@biology/genetics';
import type { Genome } from '@biology/shared';

interface IsolationEntry {
  distance: number;
  reproductivelyIsolated: boolean;
  compatibilityScore: number;
}

const distanceCache = new WeakMap<Genome, WeakMap<Genome, number>>();
const isolationCache = new WeakMap<Genome, WeakMap<Genome, IsolationEntry>>();

// Budget of uncached heavy genetics comparisons allowed in the current tick.
let uncachedBudgetRemaining = 6;

export function resetGeneticsBudget(perTick = 5): void {
  uncachedBudgetRemaining = perTick;
}

export function cachedGeneticDistance(a: Genome, b: Genome): number {
  if (a === b) return 0;
  let inner = distanceCache.get(a);
  if (!inner) {
    inner = new WeakMap();
    distanceCache.set(a, inner);
  }
  const hit = inner.get(b);
  if (hit !== undefined) return hit;
  if (uncachedBudgetRemaining <= 0) return 0;
  uncachedBudgetRemaining -= 1;
  let value = 0;
  try {
    value = measureGeneticDistance(a, b);
  } catch {
    value = 0;
  }
  if (!Number.isFinite(value)) value = 0;
  inner.set(b, value);
  let rev = distanceCache.get(b);
  if (!rev) {
    rev = new WeakMap();
    distanceCache.set(b, rev);
  }
  rev.set(a, value);
  return value;
}

export function cachedReproductiveIsolation(a: Genome, b: Genome): IsolationEntry {
  if (a === b) return { distance: 0, reproductivelyIsolated: false, compatibilityScore: 1 };
  let inner = isolationCache.get(a);
  if (!inner) {
    inner = new WeakMap();
    isolationCache.set(a, inner);
  }
  const hit = inner.get(b);
  if (hit !== undefined) return hit;

  const d = cachedGeneticDistance(a, b);
  if (uncachedBudgetRemaining <= 0) {
    // Estimate isolation from cached distance and chromosome count without invoking heavy scanner.
    const ca = a.chromosomes.length;
    const cb = b.chromosomes.length;
    const countDiff = Math.abs(ca - cb);
    const minCount = Math.max(1, Math.min(ca, cb));
    const isolated = countDiff >= 2 || (countDiff === 1 && countDiff / minCount > 0.4) || d >= 0.95;
    return { distance: d, reproductivelyIsolated: isolated, compatibilityScore: Math.max(0, Math.min(1, 1 - d * 0.85 - countDiff * 0.2)) };
  }
  uncachedBudgetRemaining -= 1;
  let result: IsolationEntry;
  try {
    const raw: MateCompatibility = estimateReproductiveIsolation(a, b);
    result = {
      distance: Number.isFinite(raw.distance) ? raw.distance : d,
      reproductivelyIsolated: Boolean(raw.reproductivelyIsolated),
      compatibilityScore: Number.isFinite(raw.compatibilityScore) ? raw.compatibilityScore : 0.5
    };
  } catch {
    result = { distance: d, reproductivelyIsolated: false, compatibilityScore: 0.5 };
  }
  inner.set(b, result);
  let rev = isolationCache.get(b);
  if (!rev) {
    rev = new WeakMap();
    isolationCache.set(b, rev);
  }
  rev.set(a, result);
  return result;
}
