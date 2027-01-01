import { expressGenome, mutateGenome } from '@biology/genetics';
import type {
  BackgroundPool,
  Genome,
  GenomeExpression,
  Organism,
  RandomSource,
  RenderOrganism,
  SpeciesRecord,
  WorldRenderSnapshot,
  WorldState
} from '@biology/shared';
import { clamp, lerp, structuredOrJsonClone, t as unitTrait } from './utils';
import { organismRadius } from './morphology';

export interface PoolCacheEntry {
  expr: GenomeExpression;
  tick: number;
}

export function computeDominantTraitLabel(expr: GenomeExpression): string {
  const traits: Array<[string, number]> = [
    ['光合自养', unitTrait(expr, 'photosynthesis')],
    ['化能合成', unitTrait(expr, 'chemosynthesis')],
    ['鞭毛游动', unitTrait(expr, 'motilityFlagella')],
    ['群体黏附', unitTrait(expr, 'adhesion')],
    ['毒素防御', unitTrait(expr, 'toxin')],
    ['代谢吸收', unitTrait(expr, 'metabolism')]
  ];
  traits.sort((a, b) => b[1] - a[1]);
  return traits[0]![0];
}

export function getPoolExpression(pool: BackgroundPool, cache: Map<string, PoolCacheEntry>, tick: number, force = false): GenomeExpression {
  const hit = cache.get(pool.id);
  if (!force && hit && tick - hit.tick < 40) return hit.expr;
  const expr = expressGenome(pool.genome);
  cache.set(pool.id, { expr, tick });
  return expr;
}

export function addToBackgroundPool(
  world: WorldState,
  genome: Genome,
  speciesId: string,
  lineageId: string,
  x: number,
  y: number,
  generation: number,
  energyRatio: number,
  count: number,
  ids: { next(prefix: string): string },
  cache: Map<string, PoolCacheEntry>,
  maxPools = 140
): BackgroundPool {
  let pool = world.backgroundPools.find(
    (p) => p.speciesId === speciesId && (p.lineageId === lineageId || Math.abs(p.centroidX - x) + Math.abs(p.centroidY - y) < 500)
  );

  if (!pool) {
    if (world.backgroundPools.length >= maxPools) {
      // Merge into nearest pool to bound serialized state size.
      let best = world.backgroundPools[0]!;
      let bestD = Infinity;
      for (const p of world.backgroundPools) {
        const d = (p.centroidX - x) ** 2 + (p.centroidY - y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      const mergedCount = best.count + count;
      if (mergedCount > 0) {
        best.centroidX = (best.centroidX * best.count + x * count) / mergedCount;
        best.centroidY = (best.centroidY * best.count + y * count) / mergedCount;
      }
      best.count = mergedCount;
      best.spread = Math.min(900, best.spread + 8);
      return best;
    }

    const expr = expressGenome(genome);
    pool = {
      id: ids.next('pool'),
      speciesId,
      lineageId,
      count: 0,
      centroidX: x,
      centroidY: y,
      spread: 110,
      meanEnergy: clamp(energyRatio, 0.05, 1),
      genome: structuredOrJsonClone(genome),
      dominantTrait: computeDominantTraitLabel(expr),
      generation,
      lastPromotionTick: world.tick
    };
    world.backgroundPools.push(pool);
    cache.set(pool.id, { expr, tick: world.tick });
  }

  const oldCount = pool.count;
  const newCount = oldCount + count;
  if (newCount > 0) {
    pool.centroidX = clamp((pool.centroidX * oldCount + x * count) / newCount, 0, world.settings.worldWidth);
    pool.centroidY = clamp((pool.centroidY * oldCount + y * count) / newCount, 0, world.settings.worldHeight);
    pool.meanEnergy = lerp(pool.meanEnergy, energyRatio, count / newCount);
  }
  pool.count = Math.max(0, newCount);
  return pool;
}

export function demoteExcessDetailed(world: WorldState, budget: number, ids: { next(prefix: string): string }, cache: Map<string, PoolCacheEntry>): number {
  const excess = world.organisms.length - budget;
  if (excess <= 0) return 0;

  const sel = world.selectedOrganismId ? world.organisms.find((o) => o.id === world.selectedOrganismId) : undefined;
  const fx = sel ? sel.x : world.settings.worldWidth * 0.5;
  const fy = sel ? sel.y : world.settings.worldHeight * 0.5;

  const scored = world.organisms.map((org, idx) => {
    const d = Math.sqrt((org.x - fx) ** 2 + (org.y - fy) ** 2);
    const complexity = org.body.cells.length + org.body.organs.length * 3 + (org.id === world.selectedOrganismId ? 1e7 : 0);
    return { org, idx, score: complexity - d * 0.02 };
  });
  scored.sort((a, b) => b.score - a.score);

  const keepSet = new Set<number>();
  for (let i = 0; i < budget; i += 1) keepSet.add(scored[i]!.idx);

  for (const item of scored) {
    if (keepSet.has(item.idx)) continue;
    const org = item.org;
    addToBackgroundPool(
      world,
      org.genome,
      org.speciesId,
      org.lineageId,
      org.x,
      org.y,
      org.generationIndex,
      clamp(org.energy / Math.max(1, org.maxEnergy), 0.05, 1),
      1,
      ids,
      cache
    );
  }

  world.organisms = scored.filter((s) => keepSet.has(s.idx)).map((s) => s.org);
  return excess;
}

export function stepBackgroundPoolDynamics(
  world: WorldState,
  dtSeconds: number,
  rng: RandomSource,
  ids: { next(prefix: string): string },
  cache: Map<string, PoolCacheEntry>,
  onMutation: (count: number) => void
): void {
  const env = world.settings.environment;
  const rows = world.ecology.length;
  const cols = rows > 0 ? world.ecology[0]!.length : 1;
  const carryKey = 'bg';

  void carryKey;

  for (const pool of world.backgroundPools) {
    if (pool.count <= 0) continue;
    const expr = getPoolExpression(pool, cache, world.tick);

    const col = clamp(Math.floor((pool.centroidX / world.settings.worldWidth) * cols), 0, cols - 1);
    const row = clamp(Math.floor((pool.centroidY / world.settings.worldHeight) * rows), 0, rows - 1);
    const eco = world.ecology[row]![col]!;

    const photo = unitTrait(expr, 'photosynthesis');
    const chemo = unitTrait(expr, 'chemosynthesis');
    const meta = unitTrait(expr, 'metabolism');
    const ana = unitTrait(expr, 'anaerobicCapacity');
    const antitox = unitTrait(expr, 'antitoxin');
    const heat = unitTrait(expr, 'heatTolerance');
    const cold = unitTrait(expr, 'coldTolerance');
    const tempOpt = 28 + (heat - cold) * 14;
    const tempWidth = 12 + 18 * Math.max(heat, cold);
    const tempStress = Math.max(0, Math.abs(eco.temperature - tempOpt) - tempWidth) / 40;

    const production = photo * eco.light * 0.075 + meta * eco.nutrients * 0.07 + chemo * (0.25 + eco.nutrients) * 0.065;
    const losses = 0.02 + eco.toxin * 0.14 * (1 - antitox * 0.75) + tempStress * 0.16 + Math.max(0, 0.35 - eco.oxygen - ana * 0.3) * 0.25;

    const kPool = 1800 * env.carryingCapacityScale * (0.5 + env.nutrientRichness * 0.8);
    const rEff = (production - losses) * (1 - pool.count / Math.max(50, kPool));
    const exactDelta = pool.count * rEff * dtSeconds;
    let whole = Math.trunc(exactDelta);
    const frac = Math.abs(exactDelta - whole);
    if (rng.next() < frac) whole += exactDelta > 0 ? 1 : -1;
    pool.count = Math.max(0, pool.count + whole);
    pool.meanEnergy = clamp(pool.meanEnergy + rEff * dtSeconds * 2, 0.05, 1);

    // Background metabolism draws from and returns to local ecology.
    const consumed = Math.min(eco.nutrients, Math.max(0, production) * pool.count * 0.000012 * dtSeconds);
    eco.nutrients = clamp(eco.nutrients - consumed, 0, 1);
    eco.organicMatter = clamp(eco.organicMatter + Math.min(0.02, pool.count * 0.000002 * dtSeconds), 0, 1);

    pool.centroidX = clamp(pool.centroidX + (rng.next() - 0.5 + Math.cos(world.simTimeSeconds * 0.05)) * env.flowStrength * 18 * dtSeconds, 20, world.settings.worldWidth - 20);
    pool.centroidY = clamp(pool.centroidY + (rng.next() - 0.5 + Math.sin(world.simTimeSeconds * 0.05)) * env.flowStrength * 18 * dtSeconds, 20, world.settings.worldHeight - 20);
    pool.spread = clamp(pool.spread + (rng.next() - 0.5) * 10 * dtSeconds, 40, 600);

    // Rare evolutionary divergence inside the background pool.
    if (rng.next() < 0.0025) {
      try {
        const res = mutateGenome(pool.genome, {
          baseRate: 0.0006 * env.mutationMultiplier,
          uvIntensity: env.uvIntensity,
          radiationLevel: env.radiationLevel,
          chemicalMutagenLevel: env.toxinBackground,
          viralLoad: 0,
          generation: pool.genome.generation + 1
        }, rng);
        pool.genome = res.genome;
        pool.generation += 1;
        const nextExpr = getPoolExpression(pool, cache, world.tick, true);
        pool.dominantTrait = computeDominantTraitLabel(nextExpr);
        onMutation(res.events.length);
      } catch {
        // Ignore background mutation failures.
      }
    }
  }

  // Merge tiny orphan pools to keep pool list compact.
  if (world.backgroundPools.length > 90) {
    world.backgroundPools.sort((a, b) => b.count - a.count);
    world.backgroundPools = world.backgroundPools.filter((p) => p.count > 0).slice(0, 90);
  } else {
    world.backgroundPools = world.backgroundPools.filter((p) => p.count > 0);
  }
  void ids;
}

export function buildRenderOrganism(org: Organism, species?: SpeciesRecord): RenderOrganism {
  const body = org.body;
  const spanZ = Math.max(0, body.bounds.max.z - body.bounds.min.z);
  const spanX = Math.max(1, body.bounds.max.x - body.bounds.min.x);
  const depthScale = clamp((spanZ / spanX) * 1.25 + 0.35 + org.depthLayer * 0.2, 0.3, 2.6);
  const spHue = species ? species.colorHue : 200;
  const photoShift = (unitTrait(org.expression, 'photosynthesis') - 0.3) * 42;
  const bioShift = unitTrait(org.expression, 'bioluminescence') * 26;
  const colorHue = ((spHue + photoShift + bioShift) % 360 + 360) % 360;
  const outBio = org.brain.network.lastOutputs[5] ?? 0;
  const bioluminescence = clamp(unitTrait(org.expression, 'bioluminescence') * 0.75 + Math.max(0, outBio) * 0.45, 0, 1);
  const complexity = body.cells.length * 0.8 + body.organs.length * 2.5 + org.brain.network.hiddenSize * 0.35 + org.expression.genes.length * 0.25;

  return {
    id: org.id,
    speciesId: org.speciesId,
    name: species ? species.commonName : org.name,
    x: Number.isFinite(org.x) ? org.x : 0,
    y: Number.isFinite(org.y) ? org.y : 0,
    heading: Number.isFinite(org.heading) ? org.heading : 0,
    radius: organismRadius(body),
    depthScale,
    colorHue: Math.round(colorHue * 10) / 10,
    health: clamp(org.health, 0, 1),
    energyRatio: clamp(org.energy / Math.max(1, org.maxEnergy), 0, 1),
    cellCount: body.cells.length,
    flagellaCount: body.flagellaCount,
    bioluminescence,
    complexity,
    alive: org.alive !== false
  };
}

export function buildWorldRenderSnapshot(world: WorldState): WorldRenderSnapshot {
  const maxRender = Math.min(1200, Math.max(1, Math.round(world.targetDetailBudget)));
  const focusOrg = world.selectedOrganismId ? world.organisms.find((o) => o.id === world.selectedOrganismId) : undefined;
  const fx = focusOrg ? focusOrg.x : world.settings.worldWidth * 0.5;
  const fy = focusOrg ? focusOrg.y : world.settings.worldHeight * 0.5;

  let ordered: Organism[];
  if (world.organisms.length <= maxRender) {
    ordered = world.organisms;
  } else {
    ordered = world.organisms.slice().sort((a, b) => {
      const scoreA = ((a.x - fx) ** 2 + (a.y - fy) ** 2) - (a.id === world.selectedOrganismId ? 1e12 : 0);
      const scoreB = ((b.x - fx) ** 2 + (b.y - fy) ** 2) - (b.id === world.selectedOrganismId ? 1e12 : 0);
      return scoreA - scoreB;
    });
  }

  const organisms = ordered.slice(0, maxRender).map((o) => buildRenderOrganism(o, world.species[o.speciesId]));
  let backgroundTotalCount = 0;
  for (const p of world.backgroundPools) backgroundTotalCount += Math.max(0, Math.round(p.count));

  let meanNutrients = 0, meanOxygen = 0, meanTemperature = 0, meanToxin = 0, meanLight = 0;
  let cells = 0;
  for (const row of world.ecology) {
    for (const c of row) {
      meanNutrients += c.nutrients;
      meanOxygen += c.oxygen;
      meanTemperature += c.temperature;
      meanToxin += c.toxin;
      meanLight += c.light;
      cells += 1;
    }
  }
  const inv = cells > 0 ? 1 / cells : 0;
  let speciesCount = 0;
  for (const s of Object.values(world.species)) if (s.extantCount > 0) speciesCount += 1;

  return {
    tick: world.tick,
    simTimeSeconds: world.simTimeSeconds,
    geologicalYears: world.geologicalYears,
    generationIndex: world.generationIndex,
    paused: world.paused,
    speedMultiplier: world.speedMultiplier,
    organisms,
    backgroundTotalCount,
    speciesCount,
    ecologyStats: {
      meanNutrients: meanNutrients * inv,
      meanOxygen: meanOxygen * inv,
      meanTemperature: meanTemperature * inv,
      meanToxin: meanToxin * inv,
      meanLight: meanLight * inv
    },
    milestones: world.milestones.slice(-12),
    resources: { ...world.resources },
    stats: { ...world.stats }
  };
}
