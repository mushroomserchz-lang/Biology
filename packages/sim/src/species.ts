import { cachedGeneticDistance, cachedReproductiveIsolation } from './gene-cache';
import type {
  Genome,
  GenomeExpression,
  Milestone,
  Morphology3D,
  Organism,
  PhylogenyNode,
  RandomSource,
  RarityLevel,
  SpeciesRecord,
  TraitName,
  WorldState
} from '@biology/shared';
import { clamp, structuredOrJsonClone, t as unitTrait } from './utils';
import { organismRadius } from './morphology';

const GENUS_PREFIX: Record<string, string> = {
  photo: 'Photo',
  chemo: 'Chemo',
  thermo: 'Thermo',
  flagello: 'Flagello',
  neuro: 'Neuro',
  lumi: 'Lumi',
  toxi: 'Toxi',
  symbio: 'Symbio',
  crypto: 'Crypto',
  pelago: 'Pelago',
  archaeo: 'Archaeo',
  crystallo: 'Crystallo',
  halo: 'Halo',
  xeno: 'Xeno'
};

const GENUS_SUFFIX = ['monas', 'bacter', 'coccus', 'morph', 'vita', 'phyta', 'zoa', 'spirilla', 'pella', 'thrix'];
const EPITHETS = [
  'prisca', 'marina', 'thermalis', 'solaris', 'luminis', 'salina', 'profunda', 'velox',
  'mutabilis', 'socialis', 'divisa', 'noctis', 'fibrosa', 'adaptiva', 'elegans', 'ovata',
  'filamentosa', 'vitrea', 'serpentina', 'coronata'
];

const LUCK_OMENS = [
  '洋流深处泛起温润的微光，这一支血脉似乎正被暗流眷顾。',
  '孢子随暖流远行，古老的基因片段在低语新的可能。',
  '微弱荧光在夜幕海水中明灭，预示着尚未揭开的变异。',
  '热泉脉冲与潮汐同频，沉睡的编码仿佛即将苏醒。',
  '细碎矿晶折射出异样虹彩，族群的命运正悄然偏转。'
];

export function generateLuckHint(rng: RandomSource): string {
  return rng.pick(LUCK_OMENS);
}

function speciesStyleForExpression(expression: GenomeExpression): { tag: string; cnTrait: string; hue: number } {
  const candidates: Array<{ key: string; trait: TraitName; cn: string; hue: number; score: number }> = [
    { key: 'photo', trait: 'photosynthesis', cn: '光合', hue: 128, score: unitTrait(expression, 'photosynthesis') * 1.3 },
    { key: 'chemo', trait: 'chemosynthesis', cn: '化能', hue: 48, score: unitTrait(expression, 'chemosynthesis') * 1.2 },
    { key: 'thermo', trait: 'heatTolerance', cn: '嗜热', hue: 18, score: unitTrait(expression, 'heatTolerance') },
    { key: 'flagello', trait: 'motilityFlagella', cn: '鞭毛', hue: 205, score: unitTrait(expression, 'motilityFlagella') * 1.1 },
    { key: 'neuro', trait: 'memoryPlasticity', cn: '神经', hue: 275, score: unitTrait(expression, 'memoryPlasticity') * 0.9 + unitTrait(expression, 'communication') },
    { key: 'lumi', trait: 'bioluminescence', cn: '荧光', hue: 165, score: unitTrait(expression, 'bioluminescence') * 1.35 },
    { key: 'toxi', trait: 'toxin', cn: '毒腺', hue: 300, score: unitTrait(expression, 'toxin') * 1.1 },
    { key: 'halo', trait: 'salinityTolerance', cn: '嗜盐', hue: 35, score: unitTrait(expression, 'salinityTolerance') * 1.1 },
    { key: 'symbio', trait: 'symbiosisAffinity', cn: '共生', hue: 145, score: unitTrait(expression, 'symbiosisAffinity') },
    { key: 'archaeo', trait: 'anaerobicCapacity', cn: '厌氧', hue: 220, score: unitTrait(expression, 'anaerobicCapacity') }
  ];
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0]!;
  return { tag: best.key, cnTrait: best.cn, hue: best.hue };
}

export function buildSpeciesNames(
  expression: GenomeExpression,
  body: Morphology3D,
  speciesCountSoFar: number,
  rng: RandomSource
): { scientificName: string; commonName: string; colorHue: number } {
  const style = speciesStyleForExpression(expression);
  const prefix = GENUS_PREFIX[style.tag] ?? GENUS_PREFIX.xeno!;
  const suffix = GENUS_SUFFIX[(speciesCountSoFar + rng.int(0, GENUS_SUFFIX.length - 1)) % GENUS_SUFFIX.length]!;
  const epithet = EPITHETS[(speciesCountSoFar * 7 + rng.int(0, EPITHETS.length - 1)) % EPITHETS.length]!;
  const scientificName = `${prefix}${suffix} ${epithet}`;

  const isMulti = body.cells.length >= 4;
  const kindSuffix = isMulti
    ? (unitTrait(expression, 'adhesion') > 0.5 ? '团虫' : '簇藻')
    : (unitTrait(expression, 'photosynthesis') > 0.45 ? '藻' : unitTrait(expression, 'motilityFlagella') > 0.4 ? '游菌' : '原虫');
  const commonName = `${style.cnTrait}${kindSuffix}`;
  const colorHue = (style.hue + (speciesCountSoFar * 37) % 60 - 30 + 360) % 360;
  return { scientificName, commonName, colorHue };
}

function meanHomologCount(genome: Genome): number {
  if (genome.chromosomes.length === 0) return 1;
  return genome.chromosomes.reduce((acc, c) => acc + Math.max(1, c.homologs.length), 0) / genome.chromosomes.length;
}

function traitsSummaryFromExpression(expression: GenomeExpression): Record<string, number> {
  const keys: TraitName[] = [
    'metabolism', 'growth', 'division', 'adhesion', 'differentiation', 'photosynthesis',
    'motilityFlagella', 'motilityMuscle', 'toxin', 'immuneStrength', 'learnRate', 'symbiosisAffinity'
  ];
  const out: Record<string, number> = {};
  for (const k of keys) out[k] = Math.round(unitTrait(expression, k) * 1000) / 1000;
  return out;
}

function morphologySummary(body: Morphology3D): SpeciesRecord['meanMorphology'] {
  const spanX = body.bounds.max.x - body.bounds.min.x;
  const spanY = body.bounds.max.y - body.bounds.min.y;
  const spanZ = body.bounds.max.z - body.bounds.min.z;
  return {
    length: Math.max(spanX, spanY, spanZ, organismRadius(body) * 2),
    appendages: body.appendageCount,
    flagella: body.flagellaCount,
    multicellularityIndex: clamp((body.cells.length - 1) / 24, 0, 1)
  };
}

export function createRootSpecies(
  world: WorldState,
  genome: Genome,
  expression: GenomeExpression,
  body: Morphology3D,
  rng: RandomSource
): SpeciesRecord {
  const names = buildSpeciesNames(expression, body, Object.keys(world.species).length, rng);
  const id = `sp_${Object.keys(world.species).length + 1}_${Math.floor(rng.next() * 1e6).toString(36)}`;
  const record: SpeciesRecord = {
    id,
    scientificName: names.scientificName,
    commonName: names.commonName,
    parentSpeciesId: null,
    originGeneration: world.generationIndex,
    extinctionGeneration: null,
    extantCount: 0,
    peakPopulation: 0,
    chromosomeCount: genome.chromosomes.length,
    meanPloidy: meanHomologCount(genome),
    representativeGenome: structuredOrJsonClone(genome),
    meanMorphology: morphologySummary(body),
    traitsSummary: traitsSummaryFromExpression(expression),
    reproductiveIsolationFromParent: false,
    colorHue: names.colorHue,
    milestoneTags: []
  };
  world.species[id] = record;
  world.phylogeny[id] = {
    speciesId: id,
    parentSpeciesId: null,
    children: [],
    branchStartTick: world.tick,
    branchEndTick: null,
    extinct: false,
    notableMutations: []
  };
  return record;
}

export interface BirthSpeciationContext {
  parentSpeciesIds: string[];
  notableMutations: string[];
  forceEvaluate?: boolean;
}

export function assignSpeciesOnBirth(
  world: WorldState,
  genome: Genome,
  expression: GenomeExpression,
  body: Morphology3D,
  ctx: BirthSpeciationContext,
  rng: RandomSource
): string {
  const speciesList = Object.values(world.species);
  const primaryParentId = ctx.parentSpeciesIds.find((id) => Boolean(world.species[id])) ?? speciesList[0]?.id;
  if (!primaryParentId) {
    return createRootSpecies(world, genome, expression, body, rng).id;
  }
  const parentRecord = world.species[primaryParentId]!;
  if (!parentRecord.representativeGenome) {
    parentRecord.representativeGenome = structuredOrJsonClone(genome);
  }

  // Cheap gate first: only run heavier isolation/distance comparisons when divergence is plausible.
  const chrDiff = Math.abs(genome.chromosomes.length - parentRecord.chromosomeCount);
  if (chrDiff === 0 && !ctx.forceEvaluate && ctx.notableMutations.length === 0 && genome !== parentRecord.representativeGenome) {
    return primaryParentId;
  }

  const parentDist = cachedGeneticDistance(genome, parentRecord.representativeGenome);
  const maxSpecies = 110;
  const threshold = speciesList.length > maxSpecies ? 0.28 : speciesList.length > 60 ? 0.18 : speciesList.length > 25 ? 0.13 : 0.09;
  const divergentEnough = ctx.forceEvaluate || parentDist > threshold * 0.65 || chrDiff > 0 || ctx.notableMutations.length > 0;
  if (!divergentEnough) return primaryParentId;

  let isolated = false;
  if (chrDiff > 0 || parentDist > threshold * 0.65) {
    const compat = cachedReproductiveIsolation(genome, parentRecord.representativeGenome);
    isolated = Boolean(compat.reproductivelyIsolated);
  }

  const isNewSpecies = chrDiff > 0 || parentDist >= threshold || (isolated && parentDist >= 0.12);
  if (!isNewSpecies) {
    // Slowly track ancestral representative genome drift so lineages evolve coherently.
    if (rng.next() < 0.04 && genome !== parentRecord.representativeGenome) {
      parentRecord.representativeGenome = structuredOrJsonClone(genome);
    }
    return primaryParentId;
  }

  // Before branching a brand new species, check whether it already matches an existing sister species.
  const speciesToScan = speciesList.filter((s) => s.id !== primaryParentId && s.extantCount > 0).slice(0, 6);
  for (const other of speciesToScan) {
    const d = cachedGeneticDistance(genome, other.representativeGenome);
    if (d > 0 && d < 0.07 && genome.chromosomes.length === other.chromosomeCount) {
      return other.id;
    }
  }

  if (speciesList.length > maxSpecies + 40) return primaryParentId;

  const names = buildSpeciesNames(expression, body, speciesList.length, rng);
  const id = `sp_${speciesList.length + 1}_${Math.floor(rng.next() * 1e6).toString(36)}`;
  const record: SpeciesRecord = {
    id,
    scientificName: names.scientificName,
    commonName: names.commonName,
    parentSpeciesId: primaryParentId,
    originGeneration: world.generationIndex,
    extinctionGeneration: null,
    extantCount: 0,
    peakPopulation: 0,
    chromosomeCount: genome.chromosomes.length,
    meanPloidy: meanHomologCount(genome),
    representativeGenome: structuredOrJsonClone(genome),
    meanMorphology: morphologySummary(body),
    traitsSummary: traitsSummaryFromExpression(expression),
    reproductiveIsolationFromParent: isolated || chrDiff > 0,
    colorHue: (parentRecord.colorHue + 28 + rng.int(0, 45)) % 360,
    milestoneTags: []
  };
  world.species[id] = record;
  const node: PhylogenyNode = {
    speciesId: id,
    parentSpeciesId: primaryParentId,
    children: [],
    branchStartTick: world.tick,
    branchEndTick: null,
    extinct: false,
    notableMutations: ctx.notableMutations.slice(0, 8)
  };
  world.phylogeny[id] = node;
  const parentNode = world.phylogeny[primaryParentId];
  if (parentNode && !parentNode.children.includes(id)) parentNode.children.push(id);

  world.stats.speciations += 1;
  world.resources.evolutionEnergy = Math.min(1e7, world.resources.evolutionEnergy + 35);
  addMilestone(world, {
    kind: 'speciation',
    title: `新物种形成：${record.scientificName}`,
    detail: `从 ${parentRecord.commonName} 分化出「${record.commonName}」，染色体数 ${record.chromosomeCount}，生殖隔离${record.reproductiveIsolationFromParent ? '已建立' : '正在形成'}。`,
    speciesId: id,
    rarity: 'adaptive'
  }, rng);

  if (world.stats.speciations === 5 || world.stats.speciations === 12 || world.stats.speciations === 25) {
    grantMilestoneReward(world, {
      kind: 'adaptive-radiation',
      title: '适应性辐射：生命之树开枝散叶',
      detail: `世界已累计诞生 ${world.stats.speciations} 个物种，多样的生态位被不同谱系占据。`,
      rarity: 'rare'
    }, rng, 2, 160);
  }

  return id;
}

export function addMilestone(
  world: WorldState,
  input: { kind: string; title: string; detail: string; speciesId?: string; organismId?: string; rarity?: RarityLevel },
  rng?: RandomSource
): Milestone {
  const milestone: Milestone = {
    id: `ms_${world.tick}_${world.milestones.length}_${Math.floor((rng ? rng.next() : 0.5) * 1e6).toString(36)}`,
    kind: input.kind,
    title: input.title,
    detail: input.detail,
    tick: world.tick,
    simTimeSeconds: Math.round(world.simTimeSeconds * 100) / 100,
    ...(input.speciesId !== undefined ? { speciesId: input.speciesId } : {}),
    ...(input.organismId !== undefined ? { organismId: input.organismId } : {}),
    ...(input.rarity !== undefined ? { rarity: input.rarity } : {})
  };
  world.milestones.push(milestone);
  if (world.milestones.length > 240) {
    world.milestones.splice(0, world.milestones.length - 240);
  }
  if (input.speciesId) {
    const sp = world.species[input.speciesId];
    if (sp && !sp.milestoneTags.includes(input.kind)) {
      sp.milestoneTags.push(input.kind);
      if (sp.milestoneTags.length > 24) sp.milestoneTags.shift();
    }
  }
  return milestone;
}

export function hasMilestone(world: WorldState, kind: string): boolean {
  return world.milestones.some((m) => m.kind === kind);
}

export function grantMilestoneReward(
  world: WorldState,
  input: { kind: string; title: string; detail: string; speciesId?: string; organismId?: string; rarity?: RarityLevel },
  rng: RandomSource,
  rareCurrencyAmount: number,
  evolutionEnergyAmount: number
): Milestone {
  const isRareTier = input.rarity === 'rare' || input.rarity === 'epic' || input.rarity === 'singularity';
  const rare = isRareTier ? clamp(Math.round(rareCurrencyAmount), 0, 5) : 0;
  const energy = Math.max(0, evolutionEnergyAmount);
  world.resources.targetedCurrency = Math.min(9999, world.resources.targetedCurrency + rare);
  world.resources.evolutionEnergy = Math.min(1e7, world.resources.evolutionEnergy + energy);
  world.resources.lastLuckHint = generateLuckHint(rng);
  return addMilestone(world, input, rng);
}

export function updateSpeciesCensus(world: WorldState): { totalPopulation: number; livingSpecies: number } {
  const detailedBySpecies = new Map<string, Organism[]>();
  for (const org of world.organisms) {
    if (org.alive === false) continue;
    const list = detailedBySpecies.get(org.speciesId);
    if (list) list.push(org);
    else detailedBySpecies.set(org.speciesId, [org]);
  }
  const bgBySpecies = new Map<string, number>();
  for (const pool of world.backgroundPools) {
    bgBySpecies.set(pool.speciesId, (bgBySpecies.get(pool.speciesId) ?? 0) + Math.max(0, pool.count));
  }

  let totalPopulation = 0;
  let livingSpecies = 0;
  for (const sp of Object.values(world.species)) {
    const list = detailedBySpecies.get(sp.id) ?? [];
    const bg = bgBySpecies.get(sp.id) ?? 0;
    const extant = list.length + bg;
    sp.extantCount = extant;
    totalPopulation += extant;
    if (extant > sp.peakPopulation) sp.peakPopulation = extant;

    if (extant > 0) {
      livingSpecies += 1;
      if (sp.extinctionGeneration !== null) {
        sp.extinctionGeneration = null;
        const node = world.phylogeny[sp.id];
        if (node) {
          node.extinct = false;
          node.branchEndTick = null;
        }
      }
      if (list.length > 0) {
        let lengthSum = 0, appSum = 0, flagSum = 0, mcSum = 0;
        const agg: Record<string, number> = {};
        for (const org of list) {
          const m = morphologySummary(org.body);
          lengthSum += m.length;
          appSum += m.appendages;
          flagSum += m.flagella;
          mcSum += m.multicellularityIndex;
          for (const [k, v] of Object.entries(traitsSummaryFromExpression(org.expression))) {
            agg[k] = (agg[k] ?? 0) + v;
          }
        }
        const n = list.length;
        sp.meanMorphology = {
          length: Math.round((lengthSum / n) * 10) / 10,
          appendages: Math.round((appSum / n) * 10) / 10,
          flagella: Math.round((flagSum / n) * 10) / 10,
          multicellularityIndex: Math.round((mcSum / n) * 1000) / 1000
        };
        const nextSummary: Record<string, number> = {};
        for (const [k, v] of Object.entries(agg)) nextSummary[k] = Math.round((v / n) * 1000) / 1000;
        sp.traitsSummary = nextSummary;
      }
    } else if (sp.extinctionGeneration === null && sp.peakPopulation > 0 && world.tick > 5) {
      sp.extinctionGeneration = world.generationIndex;
      const node = world.phylogeny[sp.id];
      if (node) {
        node.extinct = true;
        node.branchEndTick = world.tick;
      }
      world.stats.extinctions += 1;
    }
  }
  return { totalPopulation, livingSpecies };
}
