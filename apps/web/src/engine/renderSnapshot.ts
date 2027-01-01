import { TRAIT_NAMES, type Organism, type RenderOrganism, type WorldRenderSnapshot, type WorldState } from '@biology/shared';
import type { WorldSummaryStats } from '../contracts';

const BIOLUMINESCENCE_INDEX = Math.max(0, TRAIT_NAMES.indexOf('bioluminescence'));

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

export function computeOrganismBodyRadius(org: Organism): number {
  const body = org.body;
  if (!body) return 1.5;
  const spanX = Math.abs((body.bounds?.max?.x ?? 0) - (body.bounds?.min?.x ?? 0));
  const spanY = Math.abs((body.bounds?.max?.y ?? 0) - (body.bounds?.min?.y ?? 0));
  const volR = Math.cbrt(Math.max(1, body.estimatedVolume || body.cells?.length || 1)) * 0.62;
  const voxel = body.voxelSize || 1.5;
  const r = Math.max(voxel * 0.65, Math.min(Math.max(spanX, spanY) * 0.55 || volR, volR * 1.8));
  return Number.isFinite(r) && r > 0 ? r : 1.5;
}

export function toRenderOrganism(org: Organism, colorHueFallback: number): RenderOrganism {
  const traits = org.expression?.traits?.values ?? [];
  const bio = Math.max(0, Math.min(1, Number(traits[BIOLUMINESCENCE_INDEX] ?? 0)));
  const cellCount = Math.max(1, org.body?.cells?.length ?? 1);
  const complexity =
    (org.brain?.network?.inputSize ?? 8) * 0.15 +
    (org.brain?.network?.hiddenSize ?? 12) * 0.25 +
    (org.body?.organs?.length ?? 0) * 1.5 +
    Math.cbrt(cellCount);
  return {
    id: org.id,
    speciesId: org.speciesId,
    name: org.name,
    x: org.x,
    y: org.y,
    heading: Number.isFinite(org.heading) ? org.heading : 0,
    radius: computeOrganismBodyRadius(org),
    depthScale: Math.max(0.5, Math.min(1.2, 1 - (org.depthLayer ?? 0) * 0.6)),
    colorHue: Number.isFinite(colorHueFallback) ? colorHueFallback : 180,
    health: Math.max(0, Math.min(1, org.health ?? 1)),
    energyRatio: Math.max(0, Math.min(1.5, (org.energy ?? 0) / Math.max(1, org.maxEnergy ?? 100))),
    cellCount,
    flagellaCount: Math.max(0, org.body?.flagellaCount ?? Math.round((org.expression?.traits?.values[6] ?? 0) * 6)),
    bioluminescence: bio,
    complexity,
    alive: org.alive !== false
  };
}

export function buildRenderSnapshot(world: WorldState): WorldRenderSnapshot {
  const speciesColorById = new Map<string, number>();
  for (const [id, rec] of Object.entries(world.species ?? {})) {
    speciesColorById.set(id, rec.colorHue);
  }

  const organisms: RenderOrganism[] = (world.organisms ?? []).map((org) =>
    toRenderOrganism(org, speciesColorById.get(org.speciesId) ?? (hashString(org.speciesId || org.id) % 360))
  );

  let backgroundTotalCount = 0;
  for (const pool of world.backgroundPools ?? []) backgroundTotalCount += Math.max(0, pool.count ?? 0);

  let speciesCount = 0;
  for (const rec of Object.values(world.species ?? {})) {
    if ((rec.extantCount ?? 0) > 0 || rec.extinctionGeneration === null) speciesCount += 1;
  }
  if (speciesCount === 0 && organisms.length > 0) {
    speciesCount = new Set(organisms.map((o) => o.speciesId)).size;
  }

  // Sample ecology grid with a bounded stride for O(1)-ish summary cost.
  let nSum = 0;
  let oSum = 0;
  let tSum = 0;
  let toxSum = 0;
  let lSum = 0;
  let samples = 0;
  const grid = world.ecology ?? [];
  const rowCount = grid.length;
  const rowStride = Math.max(1, Math.floor(rowCount / 24));
  for (let r = 0; r < rowCount; r += rowStride) {
    const row = grid[r] ?? [];
    const colStride = Math.max(1, Math.floor(row.length / 24));
    for (let c = 0; c < row.length; c += colStride) {
      const cell = row[c];
      if (!cell) continue;
      nSum += cell.nutrients;
      oSum += cell.oxygen;
      tSum += cell.temperature;
      toxSum += cell.toxin;
      lSum += cell.light;
      samples += 1;
    }
  }
  const inv = samples > 0 ? 1 / samples : 0;

  return {
    tick: world.tick ?? 0,
    simTimeSeconds: world.simTimeSeconds ?? 0,
    geologicalYears: world.geologicalYears ?? 0,
    generationIndex: world.generationIndex ?? 0,
    paused: Boolean(world.paused),
    speedMultiplier: world.speedMultiplier ?? 1,
    organisms,
    backgroundTotalCount,
    speciesCount,
    ecologyStats: {
      meanNutrients: samples ? nSum * inv : 0,
      meanOxygen: samples ? oSum * inv : 0,
      meanTemperature: samples ? tSum * inv : 26,
      meanToxin: samples ? toxSum * inv : 0,
      meanLight: samples ? lSum * inv : 0
    },
    milestones: (world.milestones ?? []).slice(-40),
    resources: { ...(world.resources ?? { evolutionEnergy: 0, targetedCurrency: 0, totalDraws: 0, totalFinalizations: 0, lastLuckHint: '' }) },
    stats: { ...world.stats }
  };
}

export function computeWorldStatsSummary(world: WorldState): WorldSummaryStats {
  const organisms = (world.organisms ?? []).filter((o) => o.alive !== false);
  let totalCells = 0;
  let multicellular = 0;
  let neuralSum = 0;
  let biomass = 0;
  const speciesCounts = new Map<string, number>();

  for (const org of organisms) {
    const cells = Math.max(1, org.body?.cells?.length ?? 1);
    totalCells += cells;
    if (cells > 1) multicellular += 1;
    const net = org.brain?.network;
    neuralSum += net ? (net.inputSize ?? 0) * (net.hiddenSize ?? 0) + (net.hiddenSize ?? 0) * (net.outputSize ?? 0) : 0;
    const r = computeOrganismBodyRadius(org);
    biomass += r * r * r * Math.max(0.1, org.health ?? 1);
    speciesCounts.set(org.speciesId, (speciesCounts.get(org.speciesId) ?? 0) + 1);
  }

  let shannon = 0;
  if (organisms.length > 0) {
    for (const count of speciesCounts.values()) {
      const p = count / organisms.length;
      if (p > 0) shannon -= p * Math.log(p);
    }
  }
  const extantBackgroundSpecies = (world.backgroundPools ?? []).length;
  const effectiveSpecies = new Set([
    ...speciesCounts.keys(),
    ...(world.backgroundPools ?? []).map((p) => p.speciesId)
  ]).size;
  const diversityIndex = Number((shannon + Math.log1p(Math.max(0, effectiveSpecies - speciesCounts.size)) * 0.25).toFixed(3));
  void extantBackgroundSpecies;

  return {
    diversityIndex: Number.isFinite(diversityIndex) ? diversityIndex : 0,
    meanCells: organisms.length ? Number((totalCells / organisms.length).toFixed(2)) : 0,
    multicellularCount: multicellular,
    neuralComplexity: organisms.length ? Math.round(neuralSum / organisms.length) : 0,
    totalBiomass: Number(biomass.toFixed(1))
  };
}
