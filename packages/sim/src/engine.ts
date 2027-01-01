import type { ExpressionEnvironmentLike } from '@biology/genetics';
import {
  advanceEpigeneticGeneration,
  applyMacroAdjustment,
  compileRuleGraphToGene,
  createBlueprintFromInstructions,
  createStarterGenome,
  editBaseSequence,
  editEpigeneticMark,
  expressGenome,
  injectBlueprintIntoGenome,
  listStarterGenomePresets,
  mutateGenome,
  programBlueprintFromSequence,
  runCellViabilityTest
} from '@biology/genetics';
import { GENE_OPCODES, validateRuleGraph, evaluateRuleGraph, createCryptoRandom } from '@biology/shared';
import type {
  BackgroundPool,
  BrainSnapshot,
  EnvironmentSettings,
  ExpressionEnvironment,
  GameteSample,
  GeneCardBlueprint,
  Genome,
  MacroAdjustmentInput,
  Milestone,
  Organism,
  OrganismPreset,
  RandomSource,
  SpeciesRecord,
  VirusStrain,
  WorldRenderSnapshot,
  WorldState
} from '@biology/shared';

import type {
  BaseEdit,
  DslRuleGraph,
  EngineCommand,
  GachaDrawResult,
  MacroCommandResult,
  SimulationStartConfig
} from './types';
import type { CustomPhysicsBinding } from './types';
import {
  clamp,
  IdGenerator,
  lerp,
  makeLineageId,
  SpatialHash,
  structuredOrJsonClone,
  t as unitTrait,
  wrapAngle,
  T
} from './utils';
import {
  createBiomesForTemplate,
  createEcologyGrid,
  createEnvironmentFromTemplate,
  listWorldTemplates,
  patchEnvironment,
  sampleEcology,
  seedDisaster,
  stepEcology
} from './ecology';
import type { ActiveDisaster } from './ecology';
import {
  applyBrainLearning,
  BRAIN_INPUT_SIZE,
  compactBrainNumbers,
  createBrain,
  forwardAndStore,
  OUT_BIO,
  OUT_DEPTH,
  OUT_FEED,
  OUT_MATE,
  OUT_REST,
  OUT_STING,
  OUT_THRUST,
  OUT_TURN
} from './brain';
import type { SpeciesCritic } from './brain';
import {
  adoptBudCellsIntoNewBody,
  attemptLocalCellDivision,
  computeMaxEnergy,
  createInitialBody,
  MAX_BODY_CELLS,
  organismRadius,
  recomputeMorphology,
  refreshAllCellExpressions,
  remodelBodyFromExpression,
  buildLocalCellExpression,
  selectConnectedBudCluster,
  stepCellularHomeostasis,
  symbiontChlBoost
} from './morphology';
import type { LocalContextSignals } from './morphology';
import {
  addMilestone,
  assignSpeciesOnBirth,
  createRootSpecies,
  grantMilestoneReward,
  hasMilestone,
  updateSpeciesCensus
} from './species';
import {
  asexualOffspringGenome,
  buildGameteSample,
  checkMateCompatibility,
  combineGameteGenomes,
  createVirusStrain,
  fertilizeTwoGenomes,
  infectOrganismWithVirus,
  injectBlueprintIntoTarget,
  inheritHiddenLuck,
  attemptEndosymbiosis,
  stepVirusesInWorld,
  transferHorizontalGene
} from './mechanics';
import { createInitialGeneCatalog, executeGachaDraw } from './gacha';
import { describeStarterPreset, listStarterPresets, makePresetEnvironment } from './presets';
import {
  addToBackgroundPool,
  buildWorldRenderSnapshot,
  demoteExcessDetailed,
  getPoolExpression,
  stepBackgroundPoolDynamics
} from './lod';
import type { PoolCacheEntry } from './lod';
import { expressGenomeEnvFor } from './env-bridge';
import { resetGeneticsBudget } from './gene-cache';

export const DEFAULT_TICK_DT_SECONDS = 0.25;
const BASE_TICK_MS = 100;
const MAX_GAMETE_BANK = 160;
const MAX_EMBRYO_CULTURES = 60;

export interface NewWorldOptions {
  presetId?: string;
  templateId?: string;
  zoneMode?: 'normal' | 'special';
  worldName?: string;
  description?: string;
}

function createStarterGenomeSafe(presetId: string, rng: RandomSource, lineageId?: string): Genome {
  try {
    const g = createStarterGenome(presetId, rng, lineageId);
    if (g && Array.isArray(g.chromosomes) && g.chromosomes.length > 0) return g;
  } catch {
    // Fall back to first available preset below.
  }
  if (presetId !== 'eukaryote-generalist') {
    try {
      const g = createStarterGenome('eukaryote-generalist', rng, lineageId);
      if (g && g.chromosomes.length > 0) return g;
    } catch {
      // Try first listed preset.
    }
  }
  const infos = listStarterGenomePresets();
  const fallbackId = infos[0]?.id ?? 'eukaryote-generalist';
  return createStarterGenome(fallbackId, rng, lineageId);
}

export function createNewWorld(options: NewWorldOptions = {}, rng: RandomSource = createCryptoRandom()): WorldState {
  const engine = new SimulationEngine(rng);
  return engine.start(options);
}

export function cloneWorld(world: WorldState): WorldState {
  return structuredOrJsonClone(world);
}

export function serializeWorld(world: WorldState): string {
  return JSON.stringify(world);
}

export function deserializeWorld(serialized: string): WorldState {
  const parsed = JSON.parse(serialized) as WorldState;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.organisms) || !parsed.settings) {
    throw new Error('无效的 WorldState 序列化数据');
  }
  return parsed;
}

export function computeWorldSummary(world: WorldState): {
  diversityIndex: number;
  meanCells: number;
  multicellularCount: number;
  neuralComplexity: number;
  totalBiomass: number;
} {
  const living = world.organisms.filter((o) => o.alive !== false);
  let totalPop = 0;
  const countsBySpecies = new Map<string, number>();
  for (const o of living) {
    countsBySpecies.set(o.speciesId, (countsBySpecies.get(o.speciesId) ?? 0) + 1);
  }
  for (const s of Object.values(world.species)) {
    if (s.extantCount > 0) countsBySpecies.set(s.id, (countsBySpecies.get(s.id) ?? 0) + s.extantCount);
  }
  for (const c of countsBySpecies.values()) totalPop += c;

  let diversityIndex = 0;
  if (totalPop > 0) {
    for (const c of countsBySpecies.values()) {
      if (c > 0) {
        const p = c / totalPop;
        diversityIndex -= p * Math.log(p);
      }
    }
  }

  let cellSum = 0;
  let multicellularCount = 0;
  let neuralSum = 0;
  let biomass = 0;
  for (const org of living) {
    const cells = org.body?.cells?.length ?? 1;
    cellSum += cells;
    if (cells > 1) multicellularCount += 1;
    const net = org.brain?.network;
    if (net) {
      let absW = 0;
      for (let i = 0; i < net.w2.length; i += 1) absW += Math.abs(net.w2[i]!);
      const meanAbs = net.w2.length > 0 ? absW / net.w2.length : 0;
      neuralSum += (net.inputSize * net.hiddenSize + net.hiddenSize * net.outputSize) * (0.2 + meanAbs);
    }
    biomass += Math.max(1, org.body?.estimatedVolume ?? 0);
  }

  // Include simplified background pools in biomass estimate without inflating detailed mean cell size.
  for (const pool of world.backgroundPools) {
    const approxVolume = 3.5 ** 3 * (1 + Math.min(6, pool.generation * 0.1));
    biomass += pool.count * approxVolume;
  }

  const meanCells = living.length > 0 ? cellSum / living.length : 0;
  const neuralComplexity = living.length > 0 ? neuralSum / living.length : 0;
  return {
    diversityIndex: Number.isFinite(diversityIndex) ? diversityIndex : 0,
    meanCells: Number.isFinite(meanCells) ? meanCells : 0,
    multicellularCount,
    neuralComplexity: Number.isFinite(neuralComplexity) ? neuralComplexity : 0,
    totalBiomass: Number.isFinite(biomass) ? biomass : 0
  };
}

interface VariantEntry {
  genome: Genome;
  expr: Organism['expression'];
  uses: number;
  summaries: string[];
  mutationCount: number;
}

export class SimulationEngine {
  private rng: RandomSource;
  private _world: WorldState | null = null;
  private ids = new IdGenerator();
  private speciesCritics = new Map<string, SpeciesCritic>();
  private poolCache = new Map<string, PoolCacheEntry>();
  private poolCarry = new Map<string, number>();
  private spatial = new SpatialHash(2400, 1800, 140);
  private scratchNeighbors: Organism[] = [];
  private sensoryScratch = new Array<number>(BRAIN_INPUT_SIZE).fill(0);
  private byIdMap = new Map<string, Organism>();

  private divCooldown = new WeakMap<Organism, number>();
  private mateCooldown = new WeakMap<Organism, number>();
  private gameteClock = new WeakMap<Organism, number>();
  private exprCacheByGenome = new WeakMap<Genome, Organism['expression']>();
  private envExprCache = new WeakMap<Genome, { expr: Organism['expression']; envKey: string }>();
  private lastExprEnvKey = new WeakMap<Organism, string>();
  private variantPool = new Map<Genome, VariantEntry[]>();
  private recentLineageGenomes: Genome[] = [];
  private reservoirCursor = 0;
  private gameteBudget = 0;
  private expressBudget = 0;
  private dslMemory = new Map<string, Record<string, number>>();
  private customPhysics: CustomPhysicsBinding[] = [];
  private activeDisasters: ActiveDisaster[] = [];
  private physicsOverrides = { dragMultiplier: 1, speedMultiplier: 1, gravityY: 0 };

  private accumulatorMs = 0;
  private lastTickTimestamp: number | null = null;
  private rollingPeakPopulation = 0;
  private lastMassExtinctionTick = -100000;
  private birthsSinceSpeciationCheck = 0;
  private birthsTowardNextGen = 0;
  private lastCountedBirths = 0;

  constructor(rng: RandomSource = createCryptoRandom()) {
    this.rng = rng;
  }

  get world(): WorldState | null {
    return this._world;
  }

  start(config: SimulationStartConfig & { seedLabel?: string } = {}): WorldState {
    const presetId = config.presetId || 'eukaryote-generalist';
    const templateId = config.templateId || 'sunlit-reef';
    const zoneMode = config.zoneMode === 'special' ? 'special' : 'normal';
    const templates = listWorldTemplates();
    const templateInfo = templates.find((t) => t.id === templateId);

    const worldWidth = 2400;
    const worldHeight = 1800;
    const gridW = 40;
    const gridH = 30;

    const environment = createEnvironmentFromTemplate(templateId);
    if (!templateInfo) {
      environment.worldTemplateId = templateId;
      environment.worldTemplateName = templateId;
    }
    const biomes = createBiomesForTemplate(templateInfo ? templateId : 'sunlit-reef', worldWidth, worldHeight);
    const ecology = createEcologyGrid(worldWidth, worldHeight, gridW, gridH, environment, biomes);

    this.ids.reset();
    this.speciesCritics.clear();
    this.poolCache.clear();
    this.poolCarry.clear();
    this.customPhysics = [];
    this.activeDisasters = [];
    this.dslMemory.clear();
    this.resetEvolutionCaches();
    this.physicsOverrides = { dragMultiplier: 1, speedMultiplier: 1, gravityY: 0 };
    this.accumulatorMs = 0;
    this.lastTickTimestamp = null;
    this.rollingPeakPopulation = 0;
    this.birthsSinceSpeciationCheck = 0;
    this.birthsTowardNextGen = 0;
    this.lastCountedBirths = 0;
    this.spatial = new SpatialHash(worldWidth, worldHeight, 140);

    const world: WorldState = {
      formatVersion: 1,
      id: `world_${Math.floor(this.rng.next() * 0xffffffff).toString(36)}`,
      name: config.worldName || `${environment.worldTemplateName} 演化沙盒`,
      seedLabel: config.seedLabel || `${presetId}@${templateId}`,
      tick: 0,
      simTimeSeconds: 0,
      geologicalYears: 0,
      generationIndex: 0,
      paused: false,
      speedMultiplier: 1,
      targetDetailBudget: 1000,
      backgroundSimulationRatio: 0.85,
      settings: {
        templateId,
        biomeName: templateInfo ? templateInfo.name : '自定义海域',
        worldWidth,
        worldHeight,
        ecologyGridWidth: gridW,
        ecologyGridHeight: gridH,
        environment,
        zoneMeta: {
          zone: zoneMode,
          origin: 'native',
          externalImportCount: 0,
          sandboxModified: false,
          strictQuarantineLocked: false
        }
      },
      backgroundPools: [],
      ecology,
      biomes,
      organisms: [],
      species: {},
      phylogeny: {},
      milestones: [],
      viruses: [createVirusStrain(this.ids, this.rng, 0, 0)],
      gameteBank: [],
      embryoCultures: [],
      geneCatalog: createInitialGeneCatalog(this.rng, zoneMode),
      customGeneCards: {},
      savedPresets: [],
      resources: {
        evolutionEnergy: 650,
        targetedCurrency: 0,
        totalDraws: 0,
        totalFinalizations: 0,
        lastLuckHint: '远古洋流尚未写下注脚，生命的骰子刚刚开始滚动。'
      },
      activeLineageId: null,
      selectedOrganismId: null,
      stats: {
        births: 0,
        deaths: 0,
        mutations: 0,
        speciations: 0,
        extinctions: 0,
        firstMulticellularTick: null,
        endosymbiosisCount: 0,
        hgtEvents: 0,
        cancerCases: 0
      }
    };
    if (config.description) {
      world.seedLabel = `${world.seedLabel}   ${config.description.slice(0, 40)}`;
    }

    this._world = world;
    world.viruses[0]!.prevalence = 0.004;
    world.viruses[0]!.infectivity = 0.05;

    // Seed founders from starter preset(s): real starter genomes with ecological placement.
    const primaryLineage = makeLineageId(this.rng, 'lin');
    const founderCount = 28;
    const genomePool: Genome[] = [];
    const archetypeCount = 6;
    for (let a = 0; a < archetypeCount; a += 1) {
      const lineage = a === 0 ? primaryLineage : makeLineageId(this.rng, 'lin');
      const genome = createStarterGenomeSafe(a < 2 ? presetId : this.pickSecondaryPresetId(presetId, a), this.rng, lineage);
      genomePool.push(genome);
    }

    let rootSpeciesDone = false;
    let secondarySpeciesId: string | null = null;
    for (let i = 0; i < founderCount; i += 1) {
      const gx = 160 + ((i % 7) + 0.5) / 7 * (worldWidth - 320) + (this.rng.next() - 0.5) * 90;
      const gy = 160 + (Math.floor(i / 7) + 0.5) / 4 * (worldHeight - 320) + (this.rng.next() - 0.5) * 90;
      const g = genomePool[i % genomePool.length]!;
      const expr = this.baseExprFor(g, { nutrientLevel: 0.65, lightLevel: environment.lightLevel, temperature: environment.temperatureBase, toxinLevel: environment.toxinBackground, crowdDensity: 0.05, damageLevel: 0 });

      if (!rootSpeciesDone) {
        const rootSpecies = createRootSpecies(world, g, expr, createInitialBody(expr, this.ids, 1), this.rng);
        const org = this.instantiateOrganism(g, {
          speciesId: rootSpecies.id,
          x: gx,
          y: clamp(gy, 60, worldHeight - 60),
          lineageId: primaryLineage,
          name: rootSpecies.commonName,
          initialEnergyFraction: 0.78
        });
        world.organisms.push(org);
        rootSpeciesDone = true;
        world.selectedOrganismId = org.id;
        world.activeLineageId = org.lineageId;
      } else {
        const targetSpeciesId = i < 16 ? Object.keys(world.species)[0]! : (secondarySpeciesId ?? undefined);
        const org = this.instantiateOrganism(g, {
          speciesId: targetSpeciesId,
          x: clamp(gx, 60, worldWidth - 60),
          y: clamp(gy, 60, worldHeight - 60),
          lineageId: g.lineageId || primaryLineage,
          initialEnergyFraction: 0.78
        });
        if (!targetSpeciesId) {
          const rec = createRootSpecies(world, org.genome, org.expression, org.body, this.rng);
          org.speciesId = rec.id;
          org.name = rec.commonName;
          secondarySpeciesId = rec.id;
        }
        world.organisms.push(org);
      }
    }
    world.stats.births = world.organisms.length;

    // Ambient simplified background microbiome (~11,000 lives across multiple pools) for multi-scale ecology.
    const rootSpeciesIds = Object.keys(world.species);
    const bgPoolTotal = 11000;
    const bgPools = 11;
    for (let b = 0; b < bgPools; b += 1) {
      const spId = rootSpeciesIds[b % rootSpeciesIds.length]!;
      const sp = world.species[spId]!;
      const px = ((b + 0.5) / bgPools) * worldWidth + (this.rng.next() - 0.5) * 160;
      const py = worldHeight * (0.2 + 0.6 * this.rng.next());
      const count = Math.floor(bgPoolTotal / bgPools) + (b === 0 ? bgPoolTotal % bgPools : 0);
      const pool: BackgroundPool = {
        id: this.ids.next('pool'),
        speciesId: spId,
        lineageId: sp.representativeGenome.lineageId || primaryLineage,
        count,
        centroidX: clamp(px, 80, worldWidth - 80),
        centroidY: clamp(py, 80, worldHeight - 80),
        spread: 180 + this.rng.next() * 120,
        meanEnergy: 0.65,
        genome: structuredOrJsonClone(sp.representativeGenome),
        dominantTrait: '基础代谢',
        generation: 0,
        lastPromotionTick: 0
      };
      world.backgroundPools.push(pool);
    }

    updateSpeciesCensus(world);
    return world;
  }

  private pickSecondaryPresetId(primaryId: string, seed: number): string {
    const infos = listStarterGenomePresets();
    if (infos.length === 0) return primaryId;
    const filtered = infos.filter((p) => p.id !== primaryId);
    if (filtered.length === 0) return primaryId;
    return filtered[seed % filtered.length]!.id;
  }

  loadWorld(world: WorldState): void {
    const adopted = structuredOrJsonClone(world);
    adopted.backgroundPools = adopted.backgroundPools ?? [];
    adopted.milestones = adopted.milestones ?? [];
    adopted.viruses = adopted.viruses ?? [];
    adopted.gameteBank = adopted.gameteBank ?? [];
    adopted.embryoCultures = adopted.embryoCultures ?? [];
    adopted.customGeneCards = adopted.customGeneCards ?? {};
    adopted.savedPresets = adopted.savedPresets ?? [];
    adopted.species = adopted.species ?? {};
    adopted.phylogeny = adopted.phylogeny ?? {};
    if (!adopted.geneCatalog || Object.keys(adopted.geneCatalog).length === 0) {
      adopted.geneCatalog = createInitialGeneCatalog(this.rng, adopted.settings.zoneMeta?.zone ?? 'normal');
    }
    if (!adopted.settings.zoneMeta) {
      adopted.settings.zoneMeta = {
        zone: 'normal',
        origin: 'native',
        externalImportCount: 0,
        sandboxModified: false,
        strictQuarantineLocked: false
      };
    }

    this._world = adopted;
    this.ids.reset();
    this.ids.reseedFromWorld(adopted.organisms.map((o) => o.id));
    this.ids.reseedFromWorld(adopted.backgroundPools.map((p) => p.id));
    this.ids.reseedFromWorld(adopted.gameteBank.map((g) => g.id));
    this.ids.reseedFromWorld(adopted.embryoCultures.map((e) => e.id));

    this.speciesCritics.clear();
    this.poolCache.clear();
    this.poolCarry.clear();
    this.customPhysics = [];
    this.activeDisasters = [];
    this.dslMemory.clear();
    this.resetEvolutionCaches();
    this.accumulatorMs = 0;
    this.lastTickTimestamp = null;
    this.divCooldown = new WeakMap();
    this.mateCooldown = new WeakMap();
    this.gameteClock = new WeakMap();
    this.spatial = new SpatialHash(adopted.settings.worldWidth, adopted.settings.worldHeight, 140);
    this.rollingPeakPopulation = 0;

    // Keep only living organisms and ensure expressions/bodies are valid.
    adopted.organisms = adopted.organisms.filter((o) => o.alive !== false);
    for (const org of adopted.organisms) {
      if (!org.expression || !org.expression.traits) {
        org.expression = expressGenome(org.genome, expressGenomeEnvFor(adopted, org, 0));
      }
      refreshAllCellExpressions(org);
      this.exprCacheByGenome.set(org.genome, org.expression);
      org.brain.config.mode = adopted.settings.environment.learningMode;
      this.accumulateSpeciesCritic(org);
    }
    this.lastCountedBirths = adopted.stats.births;
    this.birthsTowardNextGen = 0;
    updateSpeciesCensus(adopted);
  }

  private accumulateSpeciesCritic(org: Organism): void {
    const c = org.brain;
    if (!c || !Array.isArray(c.criticWeights)) return;
    let entry = this.speciesCritics.get(org.speciesId);
    if (!entry) {
      entry = { weights: new Array<number>(BRAIN_INPUT_SIZE).fill(0), bias: 0, updates: 0 };
      this.speciesCritics.set(org.speciesId, entry);
    }
    const n = Math.min(entry.weights.length, c.criticWeights.length);
    for (let i = 0; i < n; i += 1) {
      entry.weights[i] = (entry.weights[i]! * entry.updates + c.criticWeights[i]!) / (entry.updates + 1);
    }
    entry.bias = (entry.bias * entry.updates + c.criticBias) / (entry.updates + 1);
    entry.updates += 1;
  }

  private resetEvolutionCaches(): void {
    this.exprCacheByGenome = new WeakMap();
    this.envExprCache = new WeakMap();
    this.lastExprEnvKey = new WeakMap();
    this.variantPool.clear();
    this.recentLineageGenomes = [];
    this.reservoirCursor = 0;
    this.gameteBudget = 0;
    this.expressBudget = 0;
  }

  private baseExprFor(genome: Genome, fallbackEnv?: Partial<ExpressionEnvironmentLike>): Organism['expression'] {
    const hit = this.exprCacheByGenome.get(genome);
    if (hit) return hit;
    const expr = expressGenome(genome, fallbackEnv);
    this.exprCacheByGenome.set(genome, expr);
    return expr;
  }

  private trackLineageGenome(genome: Genome): void {
    if (this.recentLineageGenomes.includes(genome)) return;
    this.recentLineageGenomes.push(genome);
    if (this.recentLineageGenomes.length > 28) this.recentLineageGenomes.shift();
  }

  private refillVariantReservoir(): void {
    const world = this.getState();
    const mult = world.settings.environment.mutationMultiplier;
    const interval = mult > 5 ? 1 : 2;
    if (world.tick % interval !== 0 || this.recentLineageGenomes.length === 0) return;

    // Bound number of distinct parent genome keys tracked in variant map.
    if (this.variantPool.size > 40) {
      const firstKey = this.variantPool.keys().next().value as Genome | undefined;
      if (firstKey) this.variantPool.delete(firstKey);
    }

    for (let attempt = 0; attempt < this.recentLineageGenomes.length; attempt += 1) {
      const parentG = this.recentLineageGenomes[this.reservoirCursor % this.recentLineageGenomes.length]!;
      this.reservoirCursor += 1;
      const list = this.variantPool.get(parentG);
      const freshCount = list ? list.filter((v) => v.uses < 2).length : 0;
      if (freshCount >= 2) continue;

      const parentExpr = this.baseExprFor(parentG);
      const mutRate = unitTrait(parentExpr, 'mutationRate');
      const baseRate = clamp((0.00012 + mutRate * 0.00035) * clamp(mult, 0.2, 30), 0.00005, mult > 5 ? 0.003 : 0.0008);
      try {
        const res = mutateGenome(parentG, {
          baseRate,
          uvIntensity: clamp(world.settings.environment.uvIntensity * 0.18, 0, 0.4),
          radiationLevel: clamp(world.settings.environment.radiationLevel * 0.35, 0, 0.25),
          chemicalMutagenLevel: clamp(world.settings.environment.toxinBackground * 0.1, 0, 0.2),
          viralLoad: 0,
          generation: parentG.generation + 1
        }, this.rng);
        const variantGenome = res.genome;
        variantGenome.lineageId = parentG.lineageId;
        variantGenome.generation = Math.max(parentG.generation + 1, variantGenome.generation || 0);
        const variantExpr = this.baseExprFor(variantGenome, {
          nutrientLevel: world.settings.environment.nutrientRichness,
          lightLevel: world.settings.environment.lightLevel,
          temperature: world.settings.environment.temperatureBase,
          toxinLevel: world.settings.environment.toxinBackground,
          crowdDensity: 0.1,
          damageLevel: 0
        });
        const entry: VariantEntry = {
          genome: variantGenome,
          expr: variantExpr,
          uses: 0,
          summaries: res.events.slice(0, 3).map((e) => e.summary),
          mutationCount: res.events.length
        };
        if (list) {
          list.push(entry);
          while (list.length > 5) list.shift();
        } else {
          this.variantPool.set(parentG, [entry]);
        }
      } catch {
        // Ignore mutation errors and reuse parent genome for now.
      }
      return; // At most one variant genome computed per reservoir tick.
    }
  }

  private pickAsexualVariant(org: Organism): VariantEntry {
    this.trackLineageGenome(org.genome);
    const list = this.variantPool.get(org.genome);
    if (list && list.length > 0) {
      const fresh = list.filter((v) => v.uses < 2);
      const mutT = unitTrait(org.expression, 'mutationRate');
      const useProb = clamp(0.25 + mutT * 0.45, 0.2, 0.85);
      if (fresh.length > 0 && this.rng.next() < useProb) {
        const chosen = this.rng.pick(fresh);
        chosen.uses += 1;
        this.trackLineageGenome(chosen.genome);
        return chosen;
      }
    }
    return {
      genome: org.genome,
      expr: org.expression,
      uses: 0,
      summaries: [],
      mutationCount: 0
    };
  }

  getState(): WorldState {
    if (!this._world) throw new Error('世界尚未初始化，请先调用 start 或 loadWorld');
    return this._world;
  }

  getRenderSnapshot(): WorldRenderSnapshot {
    return buildWorldRenderSnapshot(this.getState());
  }

  getSelectedOrganism(): Organism | null {
    const world = this._world;
    if (!world || !world.selectedOrganismId) return null;
    return world.organisms.find((o) => o.id === world.selectedOrganismId && o.alive !== false) ?? null;
  }

  spawnGenomeForSetup(
    genome: Genome,
    options: {
      speciesId?: string;
      x?: number;
      y?: number;
      lineageId?: string;
      name?: string;
      initialCells?: number;
      initialEnergyFraction?: number;
      forceDetail?: boolean;
    } = {}
  ): Organism {
    const world = this.getState();
    const x = options.x ?? world.settings.worldWidth * 0.5;
    const y = options.y ?? world.settings.worldHeight * 0.5;
    const eco = sampleEcology(world, x, y);
    const expr = expressGenome(genome, {
      nutrientLevel: eco.nutrients,
      lightLevel: eco.light,
      temperature: eco.temperature,
      toxinLevel: eco.toxin,
      crowdDensity: 0.1,
      damageLevel: 0
    });
    const body = createInitialBody(expr, this.ids, options.initialCells ?? 1);
    const org = this.instantiateOrganism(genome, {
      speciesId: options.speciesId,
      x,
      y,
      lineageId: options.lineageId ?? genome.lineageId,
      name: options.name,
      expression: expr,
      body,
      initialEnergyFraction: options.initialEnergyFraction ?? 0.8
    });
    org.lastActionLabel = '初始环境设置生成个体';
    const budget = Math.max(50, Math.round(world.targetDetailBudget));
    if (options.forceDetail || world.organisms.length < budget) {
      world.organisms.push(org);
      world.stats.births += 1;
    } else {
      addToBackgroundPool(world, org.genome, org.speciesId, org.lineageId, org.x, org.y, org.generationIndex, 0.8, 1, this.ids, this.poolCache);
      world.stats.births += 1;
    }
    return org;
  }

  populateForBenchmark(detailedTarget: number, backgroundTarget: number): void {
    const world = this.getState();
    world.targetDetailBudget = Math.min(1200, Math.max(1050, detailedTarget + 60));
    const W = world.settings.worldWidth;
    const H = world.settings.worldHeight;
    const existingSpecies = Object.keys(world.species);
    const baseSpeciesId = existingSpecies[0]!;

    const infos = listStarterGenomePresets();
    let idx = world.organisms.length;
    while (world.organisms.length < detailedTarget) {
      const spId = existingSpecies[idx % Math.max(1, existingSpecies.length)] ?? baseSpeciesId;
      const presetChoice = infos.length > 0 ? infos[idx % infos.length]!.id : 'eukaryote-generalist';
      const genome = createStarterGenomeSafe(presetChoice, this.rng);
      const angle = this.rng.next() * Math.PI * 2;
      const rr = Math.sqrt(this.rng.next());
      const x = W * 0.5 + Math.cos(angle) * rr * W * 0.46;
      const y = H * 0.5 + Math.sin(angle) * rr * H * 0.46;
      const org = this.spawnGenomeForSetup(genome, {
        speciesId: spId,
        x,
        y,
        lineageId: genome.lineageId,
        initialEnergyFraction: 0.85
      });
      org.speciesId = spId;
      idx += 1;
    }

    // Populate background aggregate pools in bulk up to backgroundTarget lives.
    let bgTotal = world.backgroundPools.reduce((a, p) => a + p.count, 0);
    let poolIdx = 0;
    while (bgTotal < backgroundTarget) {
      const spId = existingSpecies[poolIdx % Math.max(1, existingSpecies.length)] ?? baseSpeciesId;
      const genome = world.species[spId]?.representativeGenome ?? createStarterGenomeSafe('eukaryote-generalist', this.rng);
      const addCount = Math.min(1500, backgroundTarget - bgTotal);
      const x = W * (0.12 + 0.76 * ((poolIdx * 0.618) % 1));
      const y = H * (0.12 + 0.76 * ((poolIdx * 0.382) % 1));
      addToBackgroundPool(world, genome, spId, genome.lineageId, y, y, 0, 0.75, addCount, this.ids, this.poolCache);
      bgTotal += addCount;
      poolIdx += 1;
    }
    updateSpeciesCensus(world);
  }

  setPaused(paused: boolean): void {
    const world = this.getState();
    world.paused = Boolean(paused);
    this.accumulatorMs = 0;
    this.lastTickTimestamp = null;
  }

  setSpeed(speed: number): void {
    const world = this.getState();
    if (!Number.isFinite(speed)) return;
    world.speedMultiplier = clamp(speed, 0.05, 100);
  }

  tick(dtMs?: number): WorldState {
    const world = this.getState();
    if (world.paused) {
      this.lastTickTimestamp = null;
      return world;
    }
    let elapsedMs: number;
    if (dtMs !== undefined && Number.isFinite(dtMs)) {
      elapsedMs = Math.max(0, dtMs);
    } else {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      elapsedMs = this.lastTickTimestamp !== null ? clamp(now - this.lastTickTimestamp, 0, 250) : BASE_TICK_MS;
      this.lastTickTimestamp = now;
    }

    this.accumulatorMs += elapsedMs * world.speedMultiplier;
    const maxSteps = clamp(Math.ceil(world.speedMultiplier * 4) + 2, 2, 120);
    let steps = 0;
    while (this.accumulatorMs >= BASE_TICK_MS && steps < maxSteps) {
      this.accumulatorMs -= BASE_TICK_MS;
      this.stepOnce(DEFAULT_TICK_DT_SECONDS);
      steps += 1;
      if (world.organisms.length === 0 && world.backgroundPools.length === 0) break;
    }
    if (steps >= maxSteps) this.accumulatorMs = 0;
    return world;
  }

  stepTicks(count: number, dtSeconds: number = DEFAULT_TICK_DT_SECONDS): WorldState {
    const world = this.getState();
    const n = clamp(Math.floor(Number.isFinite(count) ? count : 0), 0, 100000);
    const dt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? clamp(dtSeconds, 0.01, 5) : DEFAULT_TICK_DT_SECONDS;
    for (let i = 0; i < n; i += 1) {
      this.stepOnce(dt);
      if (world.organisms.length === 0 && world.backgroundPools.length === 0) break;
    }
    return world;
  }

  advanceGenerations(generations: number): { completedGenerations: number; summary: string } {
    const world = this.getState();
    const target = clamp(Math.floor(generations), 0, 1000);
    const startGen = world.generationIndex;
    const maxTicks = Math.min(80000, Math.max(600, target * 320));
    let ticksRun = 0;
    const chunk = 10;

    while (world.generationIndex - startGen < target && ticksRun < maxTicks) {
      this.stepTicks(chunk);
      ticksRun += chunk;
      // If natural selection slows down due to low nutrients, provide a modest detritus pulse (natural nutrient influx).
      if (world.organisms.length < 8 && world.backgroundPools.length > 0 && world.organisms.length < world.targetDetailBudget) {
        this.promoteBackgroundBatch(24);
      }
      if (world.organisms.length === 0 && world.backgroundPools.length === 0) break;
    }

    const completed = Math.max(0, world.generationIndex - startGen);
    const summary = computeWorldSummary(world);
    const text = `已推进 ${completed} 个世代（目标 ${target}，运行 ${ticksRun} tick）：现存约 ${summary.diversityIndex >= 0 ? Object.values(world.species).filter((s) => s.extantCount > 0).length : 0} 个物种，平均细胞数 ${summary.meanCells.toFixed(2)}，多细胞个体 ${summary.multicellularCount} 个，基因多样性指数 ${summary.diversityIndex.toFixed(2)}。`;
    return { completedGenerations: completed, summary: text };
  }

  applyCommand(command: EngineCommand): unknown {
    return this.execute(command);
  }

  execute(command: EngineCommand): unknown {
    const world = this.getState();
    switch (command.type) {
      case 'pause':
        this.setPaused(command.paused);
        return world.paused;
      case 'set-speed':
        this.setSpeed(command.speed);
        return world.speedMultiplier;
      case 'step-ticks':
        return this.stepTicks(command.ticks);
      case 'advance-generations':
        return this.advanceGenerations(command.generations);
      case 'select-organism': {
        if (command.id === null) {
          world.selectedOrganismId = null;
          return null;
        }
        const found = world.organisms.find((o) => o.id === command.id) ?? null;
        world.selectedOrganismId = found ? found.id : null;
        if (found) world.activeLineageId = found.lineageId;
        return found;
      }
      case 'base-edit':
      case 'edit-base':
        return this.handleBaseEdit(command.edit, command.organismId);
      case 'macro-adjust':
        return this.handleMacroAdjust(command.input, command.organismId);
      case 'epigenetic':
        return this.handleEpigenetic(command);
      case 'tune-synapse': {
        const org = world.organisms.find((o) => o.id === (command.organismId ?? world.selectedOrganismId));
        if (!org) throw new Error('未找到要微调的目标生物');
        const net = org.brain.network;
        const delta = Math.max(-2, Math.min(2, Number(command.delta) || 0));
        if (command.layer === 1) {
          const i = Math.trunc(command.index);
          if (i < 0 || i >= net.w1.length) throw new Error('第一层突触索引超出范围');
          net.w1[i] = Math.max(-4, Math.min(4, (net.w1[i] ?? 0) + delta));
        } else {
          const i = Math.trunc(command.index);
          if (i < 0 || i >= net.w2.length) throw new Error('输出层突触索引超出范围');
          net.w2[i] = Math.max(-4, Math.min(4, (net.w2[i] ?? 0) + delta));
        }
        forwardAndStore(org.brain, org.lastSensoryVector ?? new Array(BRAIN_INPUT_SIZE).fill(0));
        return { ok: true, index: Math.trunc(command.index), layer: command.layer, weight: command.layer === 1 ? net.w1[Math.trunc(command.index)] : net.w2[Math.trunc(command.index)] };
      }
      case 'brain-train': {
        const org = world.organisms.find((o) => o.id === (command.organismId ?? world.selectedOrganismId));
        if (!org) throw new Error('未找到要训练的目标生物');
        const episodes = Math.max(1, Math.min(50, Math.trunc(command.episodes ?? 8)));
        const reward = Math.max(-2.5, Math.min(2.5, Number(command.rewardSignal) || 0));
        const inputs = (org.lastSensoryVector && org.lastSensoryVector.length === BRAIN_INPUT_SIZE)
          ? org.lastSensoryVector.slice()
          : new Array(BRAIN_INPUT_SIZE).fill(0.2);
        for (let i = 0; i < episodes; i += 1) {
          applyBrainLearning(org.brain, inputs, reward, 0.25, undefined, 1);
          forwardAndStore(org.brain, inputs);
        }
        return { ok: true, episodes, cumulativeReward: org.brain.network.cumulativeReward };
      }
      case 'inject-card':
        return this.handleInjectCard(command.blueprint, command.targetIds, command.chromosomeId);
      case 'draw-gacha': {
        const rawOpts = command.options as { count: 1 | 10; pool: string; useRareCurrency?: boolean; targetedKind?: string; targetedTrait?: string };
        return this.handleGacha({ ...rawOpts, targetedKind: rawOpts.targetedKind ?? rawOpts.targetedTrait });
      }
      case 'finalize-custom-gene':
        return this.handleFinalizeCustomGene(command.graph, command.targetIds);
      case 'custom-physics':
        return this.handleCustomPhysics(command.graph, command.targetIds);
      case 'mate':
        return this.handleMate(command.parentAId, command.parentBId, command.artificial ?? true);
      case 'collect-gamete':
        return this.handleCollectGamete(command.organismId);
      case 'fertilize-bank':
        return this.handleFertilizeBank(command.spermId, command.ovumId, command.eggId);
      case 'embryo-culture':
        return this.handleEmbryoCulture(command.parentAId, command.parentBId, command.label);
      case 'clone':
        return this.handleClone(command.organismId);
      case 'disaster':
        return this.handleDisaster(command.kind);
      case 'sandbox-tweak':
        return this.handleSandboxTweak(command.kind, command.payload ?? {});
      case 'environment':
        return this.handleEnvironmentPatch(command.patch);
      case 'save-preset':
        return this.handleSavePreset(command.name, command.description, command.organismId);
      case 'spawn-preset':
        return this.handleSpawnPreset(command.presetId);
      case 'spawn-imported-organism':
        return this.handleSpawnImported(command.organism);
      default:
        throw new Error(`不支持的引擎命令: ${String((command as { type?: string }).type)}`);
    }
  }

  // ---------------------------------------------------------------------------
  // Core simulation step
  // ---------------------------------------------------------------------------

  private stepOnce(dtSeconds: number): void {
    const world = this.getState();
    world.tick += 1;
    world.simTimeSeconds += dtSeconds;
    world.geologicalYears += dtSeconds * 100;

    for (let i = this.activeDisasters.length - 1; i >= 0; i -= 1) {
      this.activeDisasters[i]!.remainingTicks -= 1;
      if (this.activeDisasters[i]!.remainingTicks <= 0) this.activeDisasters.splice(i, 1);
    }
    stepEcology(world, dtSeconds, this.activeDisasters);

    // Remove already-dead organisms before spatial indexing.
    let living = world.organisms.filter((o) => o.alive !== false);
    world.organisms = living;
    this.spatial.rebuild(living);
    this.byIdMap.clear();
    for (let i = 0; i < living.length; i += 1) this.byIdMap.set(living[i]!.id, living[i]!);

    const env = world.settings.environment;
    const dt = dtSeconds;
    this.gameteBudget = 2;
    this.expressBudget = 3;
    resetGeneticsBudget(5);
    this.refillVariantReservoir();
    const newborns: Organism[] = [];
    const pendingBirthGenomes: Array<{ genome: Genome; x: number; y: number; speciesId: string; lineageId: string; parentIds: string[]; generation: number; parentBrains: BrainSnapshot[]; hiddenLuck: number; budCells?: Organism['body']['cells'] }> = [];

    const neighborList = this.scratchNeighbors;
    const sensory = this.sensoryScratch;

    for (let i = 0; i < living.length; i += 1) {
      const org = living[i]!;
      if (org.alive === false) continue;

      const prevEnergy = org.energy;
      org.ageSeconds += dt;

      const eco = sampleEcology(world, org.x, org.y);
      const radius = organismRadius(org.body);
      const senseRadius = 125 + unitTrait(org.expression, 'chemoSensitivity') * 50 + unitTrait(org.expression, 'lightSensitivity') * 40;

      // Gather nearby organisms once for sensing, predation, courtship and touch.
      neighborList.length = 0;
      let neighborTotal = 0;
      const selfIdx = i;
      this.spatial.forEachNear(org.y, org.y, senseRadius, (idx) => {
        if (idx === selfIdx) return;
        const other = living[idx];
        if (!other || other.alive === false) return;
        neighborTotal += 1;
        if (neighborList.length < 32) neighborList.push(other);
      });
      const crowding = clamp(neighborTotal / 12, 0, 1);

      // Periodic environment-driven gene regulation refresh using bounded budget and per-genome cache.
      if ((world.tick + i) % 20 === 0) {
        const envKey = `${Math.round(eco.nutrients * 4)}:${Math.round(lightHereForEnv(eco.light, org.depthLayer) * 4)}:${Math.round(eco.temperature / 6)}:${Math.round(eco.toxin * 4)}`;
        const lastKey = this.lastExprEnvKey.get(org);
        if (envKey !== lastKey) {
          const cached = this.envExprCache.get(org.genome);
          let nextExpr: Organism['expression'] | undefined = cached && cached.envKey === envKey ? cached.expr : undefined;
          if (!nextExpr && this.expressBudget > 0) {
            this.expressBudget -= 1;
            nextExpr = expressGenome(org.genome, expressGenomeEnvFor(world, org, crowding));
            this.envExprCache.set(org.genome, { expr: nextExpr, envKey });
            this.exprCacheByGenome.set(org.genome, nextExpr);
          }
          if (nextExpr && nextExpr !== org.expression) {
            org.expression = nextExpr;
            refreshAllCellExpressions(org);
          }
          if (nextExpr) this.lastExprEnvKey.set(org, envKey);
        }
      }
      const expr = org.expression;

      // Recompute traits used for sensing and action.
      const photoT = unitTrait(expr, 'photosynthesis');
      const chemoT = unitTrait(expr, 'chemosynthesis');
      const metaT = unitTrait(expr, 'metabolism');
      const flagT = unitTrait(expr, 'motilityFlagella');
      const muscleT = unitTrait(expr, 'motilityMuscle');
      const aggression = unitTrait(expr, 'aggression');
      const lightT = unitTrait(expr, 'lightSensitivity');

      let foodDist2 = Infinity;
      let foodDx = 0, foodDy = 0;
      let threatDist = Infinity;
      let threatAngle = 0;
      let mateCandidate: Organism | null = null;
      let mateDist = Infinity;
      let predTarget: Organism | null = null;
      let predDist2 = Infinity;
      const orgBiomass = org.body.estimatedVolume;

      for (let k = 0; k < neighborList.length; k += 1) {
        const nb = neighborList[k]!;
        const dx = nb.y - org.x;
        const dy = nb.y - org.y;
        const d2 = dx * dx + dy * dy;
        const nbBiomass = nb.body.estimatedVolume;
        if (nbBiomass < orgBiomass * 0.85 || nb.health < 0.45) {
          if (d2 < foodDist2) {
            foodDist2 = d2;
            foodDx = dx;
            foodDy = dy;
          }
        }
        if (nbBiomass > orgBiomass * 1.25 && unitTrait(nb.expression, 'aggression') > 0.32 && d2 < threatDist * threatDist) {
          threatDist = Math.sqrt(d2);
          threatAngle = wrapAngle(Math.atan2(dy, dx) - org.heading);
        }
        if (nb.speciesId === org.speciesId || unitTrait(nb.expression, 'cooperation') > 0.4) {
          const courtDiff = Math.abs(nb.courtshipSignal - org.courtshipSignal);
          if (courtDiff < 0.4 && d2 < mateDist) {
            mateDist = d2;
            mateCandidate = nb;
          }
        }
        if (nbBiomass <= orgBiomass * 1.15 && d2 < predDist2) {
          predDist2 = d2;
          predTarget = nb;
        }
      }

      const lightHere = clamp(eco.light * (1 - org.depthLayer * 0.28), 0, 1);
      const energyRatio = clamp(org.energy / Math.max(1, org.maxEnergy), 0, 1);
      const foodDist = Number.isFinite(foodDist2) ? Math.sqrt(foodDist2) : 9999;
      const foodAngle = foodDist < 900 ? wrapAngle(Math.atan2(foodDy, foodDx) - org.heading) : 0;

      sensory[0] = eco.nutrients;
      sensory[1] = lightHere;
      sensory[2] = clamp((eco.temperature - 28) / 25, -1, 1);
      sensory[3] = eco.toxin;
      sensory[4] = foodDist < 900 ? Math.cos(foodAngle) : 0;
      sensory[5] = foodDist < 900 ? Math.sin(foodAngle) : 0;
      sensory[6] = foodDist < 900 ? 1 / (1 + foodDist / 80) : 0;
      sensory[7] = threatDist < 220 ? 1 / (1 + threatDist / 60) : 0;
      sensory[8] = energyRatio;
      sensory[9] = clamp(1 - org.health, 0, 1);
      sensory[10] = mateCandidate && mateDist < 130 ? 1 / (1 + Math.sqrt(mateDist) / 50) : 0;
      sensory[11] = crowding;
      sensory[12] = clamp(Math.hypot(org.vx, org.vy) / 110, 0, 1);
      sensory[13] = clamp(org.angularVelocity, -1, 1);
      sensory[14] = threatDist < 220 ? Math.cos(threatAngle) * clamp(1 / (1 + threatDist / 60), 0, 1) : eco.oxygen * 0.5;
      sensory[15] = 1;

      org.lastSensoryVector = sensory.slice();
      const prevOutputs = org.brain.network.lastOutputs;
      const out = prevOutputs.length >= 8 ? prevOutputs : forwardAndStore(org.brain, sensory);

      // Metabolism: photosynthesis, chemosynthesis, heterotrophic nutrient/detritus absorption and symbionts.
      const bodySurface = Math.max(20, org.body.surfaceArea);
      const photoFrac = clamp(org.body.photosyntheticSurface / bodySurface, 0.12, 1.4);
      let chlBoost = 0;
      let mitoBoost = 0;
      for (const s of org.symbionts) {
        if (s.kind === 'chloroplast') chlBoost += s.count * s.efficiency;
        else mitoBoost += s.count * s.efficiency;
      }
      const photoEff = photoT + chlBoost * 0.015;
      const photoGain = (4 + 42 * photoEff) * lightHere * (0.35 + photoFrac * 0.65) * (0.75 + lightT * 0.4) * dt;
      const chemoGain = (2 + 26 * chemoT) * (0.25 + eco.nutrients * 0.8) * dt;

      const surfaceFactor = clamp(bodySurface / 150, 0.5, 4);
      const nutrientAvail = eco.nutrients * 0.75 + eco.organicMatter * 0.6;
      const uptakeGain = (5 + 18 * metaT + 4 * unitTrait(expr, 'sugarSynthesis')) * clamp(nutrientAvail * 1.4, 0, 1.4) * surfaceFactor * dt;
      const nutrientConsumed = Math.min(eco.nutrients, uptakeGain * 0.00075);
      const organicConsumed = Math.min(eco.organicMatter, uptakeGain * 0.00055);
      eco.nutrients = Math.max(0, eco.nutrients - nutrientConsumed);
      eco.organicMatter = Math.max(0, eco.organicMatter - organicConsumed);

      // Respiration and oxygen exchange.
      const ana = unitTrait(expr, 'anaerobicCapacity');
      const oxyAffinity = unitTrait(expr, 'oxygenAffinity');
      const oxygenFactor = eco.oxygen > 0.18 ? 1 : (0.4 + 0.6 * (eco.oxygen / 0.18)) * (0.5 + 0.5 * ana);
      const oxyUse = (0.003 + 0.009 * metaT + 0.004 * muscleT) * (1 - ana * 0.6) * dt * (0.8 + mitoBoost * 0.005);
      eco.oxygen = clamp01Local(eco.oxygen - oxyUse + photoGain * 0.00045);
      eco.carbonDioxide = clamp01Local(eco.carbonDioxide + oxyUse * 0.55 - photoGain * 0.00035);
      eco.organicMatter = clamp01Local(eco.organicMatter + photoGain * 0.00018 + dt * 0.0005);

      const symbiontEnergy = mitoBoost * 0.06 * oxygenFactor * dt;
      const aerobicYield = 1 + (mitoBoost * 0.012) + oxyAffinity * 0.12;
      const totalIncome = photoGain + chemoGain + (uptakeGain * oxygenFactor * (0.8 + 0.2 * unitTrait(expr, 'metabolism'))) + symbiontEnergy;

      // Brain-driven actions: locomotion, feeding, sting, bioluminescence, rest.
      const thrustCmd = out[OUT_THRUST] ?? 0;
      const turnCmd = out[OUT_TURN] ?? 0;
      const feedCmd = (out[OUT_FEED] ?? 0) * 0.5 + 0.5;
      const mateCmd = (out[OUT_MATE] ?? 0) * 0.5 + 0.5;
      const stingCmd = (out[OUT_STING] ?? 0) * 0.5 + 0.5;
      const bioCmd = (out[OUT_BIO] ?? 0) * 0.5 + 0.5;
      const restCmd = (out[OUT_REST] ?? 0) * 0.5 + 0.5;
      const depthCmd = out[OUT_DEPTH] ?? 0;

      let predGain = 0;
      let damageTaken = 0;
      let foodReward = 0;

      if (predTarget && feedCmd > 0.2 && aggression > 0.18 && predDist2 < (radius + organismRadius(predTarget.body) + 14) ** 2) {
        const prey = predTarget;
        const preyArmor = unitTrait(prey.expression, 'armor');
        const bite = (aggression * 0.45 + feedCmd * 0.3 + muscleT * 0.2) * (1 - preyArmor * 0.55) * dt * 1.8;
        prey.health -= bite;
        const gained = bite * 115 * (0.7 + metaT * 0.5);
        predGain += gained;
        foodReward += Math.min(1.2, gained / Math.max(10, org.maxEnergy * 0.2));
        eco.organicMatter = clamp01Local(eco.organicMatter + bite * 0.2);
        if (prey.health <= 0 && prey.alive !== false) {
          prey.alive = false;
          prey.deathCause = 'predation';
          predGain += 12;
        }
        if (stingCmd > 0.55 && unitTrait(expr, 'toxin') > 0.2) {
          const venom = unitTrait(expr, 'toxin') * 0.12 * dt;
          prey.health -= venom * (1 - unitTrait(prey.expression, 'antitoxin') * 0.6);
        }

        // Endosymbiosis opportunity: engulf tiny prey without destroying symbiotic potential.
        if (prey.body.cells.length <= 4 && prey.alive !== false && org.symbionts.length < 4) {
          const affinity = unitTrait(expr, 'symbiosisAffinity');
          if (affinity > 0.2 && (photoTOf(prey) > 0.2 || affinity > 0.65) && this.rng.next() < affinity * 0.035) {
            if (attemptEndosymbiosis(world, org, prey, this.rng, false)) {
              prey.alive = false;
              prey.deathCause = 'endosymbiosis';
            }
          }
        }
      }

      // Secreted toxins and bioluminescence.
      if (stingCmd > 0.68 && unitTrait(expr, 'toxin') > 0.25) {
        eco.toxin = clamp01Local(eco.toxin + unitTrait(expr, 'toxin') * 0.006 * dt * stingCmd);
      }
      if (unitTrait(expr, 'toxin') > 0.6 && eco.toxin < 0.5 && this.rng.next() < 0.02) {
        eco.toxin = clamp01Local(eco.toxin + 0.004);
      }

      // Environmental stresses.
      const heat = unitTrait(expr, 'heatTolerance');
      const cold = unitTrait(expr, 'coldTolerance');
      const tempOpt = 28 + (heat - cold) * 14;
      const tempWidth = 12 + 18 * Math.max(heat, cold);
      const tempStress = Math.max(0, Math.abs(eco.temperature - tempOpt) - tempWidth) / 28;
      const tempDamage = tempStress * 0.14 * dt;
      const detox = unitTrait(expr, 'detox');
      const antitox = unitTrait(expr, 'antitoxin');
      const armor = unitTrait(expr, 'armor');
      const toxDamage = Math.max(0, eco.toxin - antitox * 0.5 - detox * 0.45) * 0.24 * dt;
      const uvDamage = eco.uv * (1 - unitTrait(expr, 'radiationResistance') * 0.85) * (1 - armor * 0.4) * 0.03 * dt;
      let osmoticDamage = 0;
      if (env.worldTemplateId === 'hypersaline-pool') {
        osmoticDamage = (1 - unitTrait(expr, 'osmoticBalance')) * (1 - unitTrait(expr, 'salinityTolerance')) * 0.05 * dt;
      }
      const stressDamage = tempDamage + toxDamage + uvDamage + osmoticDamage;
      org.health -= stressDamage;
      damageTaken += stressDamage;

      // Cellular homeostasis and somatic mutation / cancer progression.
      const localSignals: LocalContextSignals = {
        light: lightHere,
        nutrient: eco.nutrients,
        toxin: eco.toxin,
        temperature: eco.temperature,
        crowding
      };
      const homeo = stepCellularHomeostasis(org, localSignals, dt, this.ids, this.rng, () => {
        world.stats.cancerCases += 1;
      });
      org.health -= homeo.cancerDrain * 0.012;

      // Maintenance costs.
      const basalCost = (2.0 + org.body.cells.length * 0.65 + org.brain.network.hiddenSize * 0.04 + Math.max(0, expr.expressionCost) * 0.008) * (1 - restCmd * 0.35);
      const motionCost = (Math.abs(thrustCmd) * (0.8 + flagT * 2) + Math.abs(turnCmd) * 0.4) * 1.6;
      const activityCost = basalCost + motionCost + bioCmd * unitTrait(expr, 'bioluminescence') * 2.2;
      const totalGain = (totalIncome + predGain) * this.physicsOverrides.speedMultiplier;
      org.energy += (totalGain - activityCost - homeo.cancerDrain * 0.4) * dt;
      org.maxEnergy = computeMaxEnergy(expr, org.body, env.divisionEnergyCost);

      // Health repair from surplus energy.
      if (org.energy > org.maxEnergy * 0.35 && org.health < 1 && org.health > 0) {
        const heal = unitTrait(expr, 'repair') * 0.06 * dt;
        org.health = Math.min(1, org.health + heal);
        org.energy -= heal * 14;
      }
      if (org.energy <= 0) {
        org.energy = 0;
        org.health -= 0.1 * dt;
      }
      if (org.energy > org.maxEnergy) org.energy = org.maxEnergy;

      // Senescence after lifespan.
      if (org.ageSeconds > org.lifespanSeconds) {
        org.health -= 0.045 * dt * (1 - unitTrait(expr, 'longevity') * 0.5);
      }

      // Locomotion physics shaped by hydrodynamics and body morphology.
      const drag = (0.7 + Math.sqrt(bodySurface) / 30) * (1 - unitTrait(expr, 'hydrodynamicShape') * 0.42) * this.physicsOverrides.dragMultiplier;
      const flagForce = flagT * Math.max(1, org.body.flagellaCount) * 9;
      const ciliaForce = unitTrait(expr, 'motilityCilia') * 12;
      const thrustMagnitude = (2.5 + flagForce + ciliaForce + muscleT * 14) * thrustCmd;
      const inertia = 1 + Math.sqrt(org.body.estimatedVolume) / 28;
      const ax = Math.cos(org.heading) * (thrustMagnitude / inertia);
      const ay = Math.sin(org.heading) * (thrustMagnitude / inertia);
      const flowPhase = world.simTimeSeconds * 0.12 + org.x * 0.003;
      const flowX = Math.cos(flowPhase) * env.flowStrength * 5;
      const flowY = Math.sin(flowPhase * 0.7) * env.flowStrength * 3 + this.physicsOverrides.gravityY;

      org.vx += ax * dt;
      org.vy += (ay + flowY) * dt;
      const damp = Math.exp(-Math.max(0.05, drag) * dt * 1.4);
      org.vx = (org.vx + flowX * dt * 2) * damp;
      org.vy *= damp;

      const angularDamping = Math.exp(-drag * dt);
      org.angularVelocity = lerp(org.angularVelocity, turnCmd * (2.6 / (1 + org.body.cells.length * 0.05)), 0.2) * angularDamping + turnCmd * 0.15;
      org.heading = wrapAngle(org.heading + org.angularVelocity * dt);
      org.x += org.vx * dt + flowX * dt;
      org.y += org.vy * dt + flowY * dt;
      org.depthLayer = clamp(org.depthLayer + depthCmd * 0.08 * dt, 0, 1);

      // Soft boundaries.
      const margin = 24;
      const W = world.settings.worldWidth;
      const H = world.settings.worldHeight;
      if (org.x < margin) { org.x = margin; org.vx = Math.abs(org.vx) * 0.6; org.heading = wrapAngle(Math.PI - org.heading); }
      if (org.x > W - margin) { org.x = W - margin; org.vx = -Math.abs(org.vx) * 0.6; org.heading = wrapAngle(Math.PI - org.heading); }
      if (org.y < margin) { org.y = margin; org.vy = Math.abs(org.vy) * 0.6; }
      if (org.y > H - margin) { org.y = H - margin; org.vy = -Math.abs(org.vy) * 0.6; }

      // Learning update with reward from metabolic outcome and survival.
      const energyDelta = (org.energy - prevEnergy) / Math.max(20, org.maxEnergy * 0.2);
      const survivalBonus = org.health > 0.5 ? 0.035 : -0.05;
      const reward = clamp(energyDelta * 0.7 + foodReward + survivalBonus - damageTaken * 3.5 - homeo.cancerDrain * 0.01, -2.5, 2.5);
      const critic = this.speciesCritics.get(org.speciesId);
      applyBrainLearning(org.brain, sensory, reward, dt, critic);
      forwardAndStore(org.brain, sensory);

      // Pregnancy development.
      if (org.pregnancy) {
        org.pregnancy.progress += dt / 6;
        if (org.pregnancy.progress >= 1) {
          const preg = org.pregnancy;
          org.pregnancy = null;
          pendingBirthGenomes.push({
            genome: preg.genome,
            x: clamp(org.x + Math.cos(org.heading) * radius * 3, margin, W - margin),
            y: clamp(org.y + Math.sin(org.heading) * radius * 3, margin, H - margin),
            speciesId: org.speciesId,
            lineageId: org.lineageId,
            parentIds: [org.id, preg.partnerId],
            generation: org.generationIndex + 1,
            parentBrains: [org.brain],
            hiddenLuck: inheritHiddenLuck(org.hiddenLuckTrait, undefined, this.rng)
          });
        }
      }

      // Death checks.
      if (org.health <= 0 || homeo.cancerDeath) {
        org.alive = false;
        org.health = 0;
        if (!org.deathCause) {
          org.deathCause = homeo.cancerDeath
            ? 'cancer'
            : org.viralInfection
              ? 'viral-infection'
              : eco.toxin > 0.35
                ? 'toxin'
                : tempStress > 0.3
                  ? 'temperature-stress'
                  : org.energy <= 0.01
                    ? 'starvation'
                    : org.ageSeconds > org.lifespanSeconds
                      ? 'senescence'
                      : 'physiological-failure';
        }
        continue;
      }

      // Asexual cell division and multicellular emergence vs fission.
      this.tryAsexualDivision(org, localSignals, dt, pendingBirthGenomes, W, H);

      // Gametogenesis and natural courtship/mating.
      this.tryGametesAndCourtship(org, mateCandidate, mateCmd, dt, world.tick);

      // Apply active custom DSL physics graphs (throttled).
      if (this.customPhysics.length > 0 && (world.tick + i) % 4 === 0) {
        this.applyCustomPhysicsFor(org, localSignals, dt * 4);
      }
    }

    // Remove deceased and emit detritus nutrients back to ecology.
    const survivors: Organism[] = [];
    for (const org of living) {
      if (org.alive === false) {
        world.stats.deaths += 1;
        const eco = sampleEcology(world, org.x, org.y);
        eco.organicMatter = clamp01Local(eco.organicMatter + Math.min(0.15, org.body.cells.length * 0.01));
        eco.nutrients = clamp01Local(eco.nutrients + 0.015);
      } else {
        survivors.push(org);
      }
    }
    world.organisms = survivors;
    for (const nb of newborns) world.organisms.push(nb);

    // Process buffered sexual/fragmentation births with LOD routing.
    for (const b of pendingBirthGenomes) {
      this.spawnOffspringFromBirthSpec(b, b.parentIds);
    }

    // Re-index after births/deaths for secondary ecological processes.
    this.spatial.rebuild(world.organisms);

    // Viral ecology (every 3 ticks with scaled dt) and HGT (every 6 ticks).
    if (world.tick % 3 === 0) {
      stepVirusesInWorld(
        world,
        world.organisms,
        this.rng,
        this.ids,
        (org, r) => this.collectNeighborsQuick(org, r, 8),
        (infectedOrg) => {
          refreshAllCellExpressions(infectedOrg);
          world.stats.mutations += 1;
        },
        dt * 3
      );
    }
    if (world.tick % 6 === 0 && world.organisms.length > 2) {
      this.runHgtPass(dt * 6);
    }

    // Background pool dynamics and LOD balance.
    if (world.tick % 2 === 0) {
      stepBackgroundPoolDynamics(world, dt * 2, this.rng, this.ids, this.poolCache, (n) => {
        world.stats.mutations += n;
      });
    }
    if (world.tick % 5 === 0) {
      const budget = Math.max(50, Math.round(world.targetDetailBudget));
      if (world.organisms.length > budget) {
        demoteExcessDetailed(world, budget, this.ids, this.poolCache);
      } else if (world.organisms.length < budget * 0.92 && world.backgroundPools.some((p) => p.count > 10)) {
        this.promoteBackgroundBatch(Math.min(30, Math.ceil(budget * 0.04)));
      }
    }

    // Embryo cultures.
    if (world.embryoCultures.length > 0 && world.tick % 3 === 0) {
      this.stepEmbryoCultures(dt * 3);
    }

    // Census, speciation statistics, milestones and passive currency trickle.
    if (world.tick % 20 === 0) {
      this.runPeriodicCensusAndMilestones(dt * 20);
    }

    // Ensure selection continuity.
    if (world.selectedOrganismId && !this.byIdMapHas(world.selectedOrganismId)) {
      const next = world.organisms[0];
      world.selectedOrganismId = next ? next.id : null;
      if (next) world.activeLineageId = next.lineageId;
    }
    // Staggered brain float compaction keeps serialized snapshots compact without periodic spikes.
    for (let i = world.tick % 20; i < world.organisms.length; i += 20) {
      compactBrainNumbers(world.organisms[i]!.brain);
    }
    // Passive evolution energy income per tick (small continuous trickle tied to diversity and biomass).
    const livingSpeciesApprox = world.organisms.length > 0 ? Math.min(30, Math.ceil(world.organisms.length / 15)) : 0;
    world.resources.evolutionEnergy = Math.min(1e7, world.resources.evolutionEnergy + (0.35 + livingSpeciesApprox * 0.04) * (dt / DEFAULT_TICK_DT_SECONDS));
  }

  private byIdMapHas(id: string): boolean {
    for (const o of this._world?.organisms ?? []) if (o.id === id) return true;
    return false;
  }

  private collectNeighborsQuick(org: Organism, radius: number, max: number): Organism[] {
    const out: Organism[] = [];
    const list = this._world?.organisms ?? [];
    this.spatial.forEachNear(org.y, org.y, radius, (idx) => {
      if (out.length >= max) return;
      const other = list[idx];
      if (other && other.id !== org.id && other.alive !== false) out.push(other);
    });
    return out;
  }

  private tryAsexualDivision(
    org: Organism,
    signals: LocalContextSignals,
    dt: number,
    pending: Array<{ genome: Genome; x: number; y: number; speciesId: string; lineageId: string; parentIds: string[]; generation: number; parentBrains: BrainSnapshot[]; hiddenLuck: number; budCells?: Organism['body']['cells'] }>,
    W: number,
    H: number
  ): void {
    void dt;
    void pending;
    const world = this.getState();
    const env = world.settings.environment;
    const expr = org.expression;
    const divT = unitTrait(expr, 'division');
    const divCost = env.divisionEnergyCost;

    // Abnormal cancer proliferation inside body independent of normal energy gating.
    if (org.body.cancers.length > 0 && org.body.cells.length < MAX_BODY_CELLS && this.rng.next() < 0.02) {
      const res = attemptLocalCellDivision(org, this.rng, this.ids, signals, divT, true);
      if (res) recomputeMorphology(org.body, expr, symbiontChlBoost(org));
    }

    if (divT < 0.06) return;
    const cooldownUntil = this.divCooldown.get(org) ?? 0;
    if (world.tick < cooldownUntil) return;

    const threshold = divCost * (2.3 - 1.0 * divT) * (1 + signals.crowding * 0.35);
    if (org.energy < threshold) return;

    const res = attemptLocalCellDivision(org, this.rng, this.ids, signals, divT);
    if (!res) return;

    if (res.bonded) {
      // Daughter remains bonded in the 3D body cluster.
      org.energy = Math.max(0, org.energy - divCost * 0.25);
      this.divCooldown.set(org, world.tick + Math.round(7 + (1 - divT) * 7));
      if (res.somaticMutationOccurred) {
        org.mutationLoad = clamp(org.mutationLoad + 0.008, 0, 1);
      }
      // Large cohesive colonies occasionally bud off propagules or sub-colonies.
      if (org.body.cells.length >= 12 && this.rng.next() < 0.03 * (0.5 + divT)) {
        const budCells = selectConnectedBudCluster(org, 12, this.rng);
        if (budCells.length > 0) {
          recomputeMorphology(org.body, expr, symbiontChlBoost(org));
          const variant = this.pickAsexualVariant(org);
          world.stats.mutations += variant.mutationCount;
          const bx = clamp(org.x + Math.cos(org.heading + 1.5) * 50, 30, W - 30);
          const by = clamp(org.y + Math.sin(org.heading + 1.5) * 50, 30, H - 30);
          if (world.organisms.length >= Math.max(50, Math.round(world.targetDetailBudget))) {
            world.stats.births += 1;
            addToBackgroundPool(world, variant.genome, org.speciesId, org.lineageId, by, by, org.generationIndex + 1, 0.7, 1, this.ids, this.poolCache);
          } else {
            this.spawnOrganismWithBody(variant.genome, variant.expr, budCells, {
              speciesId: org.speciesId,
              lineageId: org.lineageId,
              x: bx,
              y: by,
              generationIndex: org.generationIndex + 1,
              parentIds: [org.id],
              parentBrains: [org.brain],
              hiddenLuck: inheritHiddenLuck(org.hiddenLuckTrait, undefined, this.rng),
              notableMutations: variant.summaries
            });
          }
        }
      }
    } else if (res.newCell) {
      // Daughter separates as a sister organism (binary fission for single cells, propagule release for colonies).
      org.energy = Math.max(0, org.energy - divCost * 0.8);
      this.divCooldown.set(org, world.tick + Math.round(14 + (1 - divT) * 14));
      const angle = this.rng.next() * Math.PI * 2;
      const offset = organismRadius(org.body) * 3 + 10;
      const cx = clamp(org.x + Math.cos(angle) * offset, 30, W - 30);
      const cy = clamp(org.y + Math.sin(angle) * offset, 30, H - 30);

      const budget = Math.max(50, Math.round(world.targetDetailBudget));
      if (world.organisms.length >= budget) {
        const bgVariant = this.pickAsexualVariant(org);
        world.stats.births += 1;
        world.stats.mutations += bgVariant.mutationCount;
        addToBackgroundPool(world, bgVariant.genome, org.speciesId, org.lineageId, cy, cy, org.generationIndex + 1, 0.7, 1, this.ids, this.poolCache);
        return;
      }

      const variant = this.pickAsexualVariant(org);
      world.stats.mutations += variant.mutationCount;
      // Non-bonded daughter was never appended to mother body; mother retains her existing cells.
      recomputeMorphology(org.body, expr, symbiontChlBoost(org));

      res.newCell.expression = buildLocalCellExpression(variant.expr, res.newCell.kind, res.newCell.methylationLocal, res.newCell.somaticMutations);
      this.spawnOrganismWithBody(variant.genome, variant.expr, [res.newCell], {
        speciesId: org.speciesId,
        lineageId: org.lineageId,
        x: cx,
        y: cy,
        generationIndex: org.generationIndex + 1,
        parentIds: [org.id],
        parentBrains: [org.brain],
        hiddenLuck: inheritHiddenLuck(org.hiddenLuckTrait, undefined, this.rng),
        notableMutations: variant.summaries
      });
    }
  }

  private tryGametesAndCourtship(org: Organism, mateCandidate: Organism | null, mateCmd: number, dt: number, tick: number): void {
    const world = this.getState();
    const expr = org.expression;
    const mateDrive = unitTrait(expr, 'matingDrive');
    if (mateDrive < 0.28) return;

    const clock = (this.gameteClock.get(org) ?? 0) + dt * (0.4 + mateDrive);
    if (clock >= 12) {
      this.gameteClock.set(org, 0);
      if (this.gameteBudget > 0 && org.gametes.length < 1 && org.energy > org.maxEnergy * 0.55 && this.rng.next() < 0.5) {
        try {
          this.gameteBudget -= 1;
          const kind = this.rng.next() < 0.5 ? 'ovum' : 'sperm';
          const sample = buildGameteSample(org, kind, world, this.rng, this.ids);
          org.gametes.push(sample);
        } catch {
          // Ignore gamete creation on incompatible chromosome structure.
        }
      }
    } else {
      this.gameteClock.set(org, clock);
    }

    if (!mateCandidate || org.pregnancy || mateCandidate.alive === false) return;
    if (world.tick < (this.mateCooldown.get(org) ?? 0)) return;
    if (org.gametes.length === 0 || mateCandidate.gametes.length === 0) return;
    const rSum = organismRadius(org.body) + organismRadius(mateCandidate.body);
    const dist = Math.hypot(org.x - mateCandidate.x, org.y - mateCandidate.y);
    if (dist > rSum + 20) return;
    if (mateCmd < 0.3 && this.rng.next() > mateDrive * 0.08) return;

    this.mateCooldown.set(org, tick + 90);
    this.mateCooldown.set(mateCandidate, tick + 90);
    const compat = checkMateCompatibility(org.genome, mateCandidate.genome);
    if (!compat.compatible) return;

    // Use pre-produced gametes so natural courtship avoids extra meiotic recomputation.
    const myGamete = org.gametes.pop()!;
    const partnerGamete = mateCandidate.gametes.pop()!;
    const male = myGamete.kind === 'sperm' ? myGamete.genome : partnerGamete.genome;
    const female = myGamete.kind === 'ovum' ? myGamete.genome : partnerGamete.genome;
    const outcome = combineGameteGenomes(male, female, world, this.rng, false, org.genome.generation, mateCandidate.genome.generation);

    if (outcome.genome) {
      org.pregnancy = { genome: outcome.genome, partnerId: mateCandidate.id, progress: 0 };
      org.energy = Math.max(0, org.energy - 8);
      if (!hasMilestone(world, 'first-sexual-fertilization')) {
        grantMilestoneReward(world, {
          kind: 'first-sexual-fertilization',
          title: '首次有性受精',
          detail: `两个携带不同遗传变异的亲本通过减数分裂与受精结合，创造出全新的基因型组合。`,
          speciesId: org.speciesId,
          organismId: org.id,
          rarity: 'rare'
        }, this.rng, 2, 120);
      }
    }
  }

  private spawnOffspringFromBirthSpec(
    spec: { genome: Genome; x: number; y: number; speciesId: string; lineageId: string; parentIds: string[]; generation: number; parentBrains: BrainSnapshot[]; hiddenLuck: number; budCells?: Organism['body']['cells'] },
    parentIds: string[]
  ): Organism | null {
    const world = this.getState();
    if (!spec.genome || spec.genome.chromosomes.length === 0) return null;
    const expr = this.baseExprFor(spec.genome, { nutrientLevel: 0.6, lightLevel: world.settings.environment.lightLevel, temperature: world.settings.environment.temperatureBase, toxinLevel: world.settings.environment.toxinBackground, crowdDensity: 0, damageLevel: 0 });
    const body = spec.budCells && spec.budCells.length > 0 ? adoptBudCellsIntoNewBody(spec.budCells, expr, this.ids) : createInitialBody(expr, this.ids, 1);
    return this.instantiateAndPlace(spec.genome, expr, body, {
      speciesId: spec.speciesId,
      lineageId: spec.lineageId,
      x: spec.x,
      y: spec.y,
      generationIndex: spec.generation,
      parentIds,
      parentBrains: spec.parentBrains,
      hiddenLuck: spec.hiddenLuck,
      notableMutations: []
    });
  }

  private spawnOrganismWithBody(
    genome: Genome,
    expr: Organism['expression'],
    cells: Organism['body']['cells'] | undefined,
    opts: {
      speciesId: string;
      lineageId: string;
      x: number;
      y: number;
      generationIndex: number;
      parentIds: string[];
      parentBrains?: BrainSnapshot[];
      hiddenLuck?: number;
      notableMutations?: string[];
      exactCloneBrain?: boolean;
      initialEnergyFraction?: number;
    }
  ): Organism {
    const body = cells && cells.length > 0 ? adoptBudCellsIntoNewBody(cells, expr, this.ids) : createInitialBody(expr, this.ids, 1);
    return this.instantiateAndPlace(genome, expr, body, opts);
  }

  private instantiateAndPlace(
    genome: Genome,
    expr: Organism['expression'],
    body: Organism['body'],
    opts: {
      speciesId?: string;
      lineageId: string;
      x: number;
      y: number;
      generationIndex?: number;
      parentIds?: string[];
      parentBrains?: BrainSnapshot[];
      hiddenLuck?: number;
      notableMutations?: string[];
      exactCloneBrain?: boolean;
      initialEnergyFraction?: number;
      forceDetail?: boolean;
      name?: string;
    }
  ): Organism {
    const world = this.getState();
    // Assign taxonomic species via genetic distance / reproductive isolation (throttled on mass fission).
    this.birthsSinceSpeciationCheck += 1;
    const chrDiffers = genome.chromosomes.length !== (world.species[opts.speciesId ?? '']?.chromosomeCount ?? genome.chromosomes.length);
    const shouldCheckSpecies = Boolean(opts.forceDetail) || chrDiffers || (opts.exactCloneBrain && Boolean(opts.notableMutations?.length)) || this.birthsSinceSpeciationCheck % 5 === 0;
    let speciesId = opts.speciesId && world.species[opts.speciesId] ? opts.speciesId : '';
    if (!speciesId || shouldCheckSpecies) {
      speciesId = assignSpeciesOnBirth(world, genome, expr, body, {
        parentSpeciesIds: speciesId ? [speciesId] : [],
        notableMutations: opts.notableMutations ?? [],
        forceEvaluate: Boolean(opts.notableMutations && opts.notableMutations.length > 0)
      }, this.rng);
    }

    const org = this.instantiateOrganism(genome, {
      ...opts,
      speciesId,
      expression: expr,
      body,
      generationIndex: opts.generationIndex ?? 0,
      parentIds: opts.parentIds ?? []
    });

    // LOD routing: detailed if budget allows (or forced), otherwise simplified background pool.
    const budget = Math.max(50, Math.round(world.targetDetailBudget));
    if (opts.forceDetail || world.organisms.length < budget) {
      world.organisms.push(org);
      world.stats.births += 1;
    } else {
      world.stats.births += 1;
      addToBackgroundPool(
        world,
        org.genome,
        org.speciesId,
        org.lineageId,
        org.y,
        org.y,
        org.generationIndex,
        clamp(org.energy / Math.max(1, org.maxEnergy), 0.05, 1),
        1,
        this.ids,
        this.poolCache
      );
    }
    return org;
  }

  private instantiateOrganism(
    genome: Genome,
    opts: {
      speciesId?: string;
      x: number;
      y: number;
      lineageId?: string;
      name?: string;
      expression?: Organism['expression'];
      body?: Organism['body'];
      parentBrains?: BrainSnapshot[];
      initialEnergyFraction?: number;
      exactCloneBrain?: boolean;
      hiddenLuck?: number;
      generationIndex?: number;
      parentIds?: string[];
      symbionts?: Organism['symbionts'];
    }
  ): Organism {
    const world = this.getState();
    const env = world.settings.environment;
    const resolvedSpeciesId = opts.speciesId && world.species[opts.speciesId]
      ? opts.speciesId
      : (Object.keys(world.species)[0] ?? createRootSpecies(world, genome, opts.expression ?? expressGenome(genome), opts.body ?? createInitialBody(expressGenome(genome), this.ids, 1), this.rng).id);
    const expr = opts.expression ?? expressGenome(genome, {
      nutrientLevel: 0.65,
      lightLevel: env.lightLevel,
      temperature: env.temperatureBase,
      toxinLevel: env.toxinBackground,
      crowdDensity: 0.05,
      damageLevel: 0
    });
    this.exprCacheByGenome.set(genome, expr);
    const body = opts.body ?? createInitialBody(expr, this.ids, 1);
    body.voxelSize = 4.5 + 3.5 * unitTrait(expr, 'structuralDensity');
    recomputeMorphology(body, expr);

    const mode = env.learningMode;
    let lamarckRatio = clamp(0.35, 0, 1);
    if (opts.parentBrains && opts.parentBrains.length > 0) {
      const parentLam = opts.parentBrains[0]!.config.lamarckianInheritanceRatio;
      lamarckRatio = clamp(parentLam * 0.5 + env.lamarckianRatio * 0.5, 0, 1);
    }
    const brain = createBrain(expr, mode, this.rng, {
      parentBrains: opts.parentBrains,
      lamarckianBlend: opts.exactCloneBrain ? 1 : lamarckRatio,
      mutationStrength: opts.exactCloneBrain ? 0 : unitTrait(expr, 'mutationRate') * env.mutationMultiplier * 0.6,
      exactClone: Boolean(opts.exactCloneBrain)
    });
    brain.config.lamarckianInheritanceRatio = clamp(lamarckRatio, 0, 1);

    const maxEnergy = computeMaxEnergy(expr, body, env.divisionEnergyCost);
    const sp = world.species[resolvedSpeciesId];
    const symbionts = opts.symbionts ?? [];
    let chlSurface = symbiontChlBoostFromArray(symbionts);
    recomputeMorphology(body, expr, chlSurface);

    const initialFraction = opts.initialEnergyFraction ?? 0.55;
    const resultOrg: Organism = {
      id: this.ids.next('org'),
      name: opts.name || sp?.commonName || '未知生命体',
      speciesId: resolvedSpeciesId,
      lineageId: opts.lineageId || genome.lineageId || 'lineage_default',
      parentIds: opts.parentIds ?? [],
      generationIndex: opts.generationIndex ?? 0,
      ageSeconds: 0,
      lifespanSeconds: Math.round(120 + 120 * unitTrait(expr, 'longevity') - 30 * unitTrait(expr, 'division') + 60 * (1 - unitTrait(expr, 'metabolism') * 0.5)),
      x: clamp(opts.x, 24, world.settings.worldWidth - 24),
      y: clamp(opts.y, 24, world.settings.worldHeight - 24),
      vx: (this.rng.next() - 0.5) * 12,
      vy: (this.rng.next() - 0.5) * 12,
      heading: this.rng.next() * Math.PI * 2,
      angularVelocity: 0,
      depthLayer: this.rng.next() * 0.35,
      energy: maxEnergy * initialFraction,
      maxEnergy,
      health: 1,
      mutationLoad: 0,
      dnaRepairLevel: clamp(0.7 + unitTrait(expr, 'repair') * 0.7, 0.2, 2),
      hiddenLuckTrait: opts.hiddenLuck ?? this.rng.next(),
      genome,
      expression: expr,
      body,
      brain,
      gametes: [],
      pregnancy: null,
      immuneMemory: [],
      viralInfection: null,
      symbionts: structuredOrJsonClone(symbionts),
      epigeneticModulation: [],
      courtshipSignal: unitTrait(expr, 'courtshipDisplay') * 0.7 + unitTrait(expr, 'bioluminescence') * 0.3,
      alive: true,
      deathCause: null,
      lastActionLabel: '生命体诞生',
      lastSensoryVector: new Array<number>(BRAIN_INPUT_SIZE).fill(0)
    };
    const juvenileTicks = Math.round(14 + (1 - unitTrait(expr, 'division')) * 12);
    this.divCooldown.set(resultOrg, world.tick + juvenileTicks);
    return resultOrg;
  }

  private promoteBackgroundBatch(count: number): number {
    const world = this.getState();
    const budget = Math.max(50, Math.round(world.targetDetailBudget));
    let room = budget - world.organisms.length;
    if (room <= 0 || count <= 0) return 0;
    const pools = world.backgroundPools.filter((p) => p.count > 5).sort((a, b) => b.meanEnergy - a.meanEnergy);
    let promoted = 0;
    const focus = this.getSelectedOrganism();
    for (const pool of pools) {
      if (room <= 0 || promoted >= count) break;
      const n = Math.min(pool.count - 2, Math.ceil(count / Math.max(1, pools.length)) + 1, room);
      for (let i = 0; i < n; i += 1) {
        const angle = this.rng.next() * Math.PI * 2;
        const spreadR = pool.spread * Math.sqrt(this.rng.next());
        const px = focus && this.rng.next() < 0.5
          ? clamp(focus.y + Math.cos(angle) * (120 + spreadR * 0.4), 30, world.settings.worldWidth - 30)
          : clamp(pool.centroidX + Math.cos(angle) * spreadR, 30, world.settings.worldWidth - 30);
        const py = focus && this.rng.next() < 0.5
          ? clamp(focus.y + Math.sin(angle) * (120 + spreadR * 0.4), 30, world.settings.worldHeight - 30)
          : clamp(pool.centroidY + Math.sin(angle) * spreadR, 30, world.settings.worldHeight - 30);
        const org = this.instantiateOrganism(pool.genome, {
          speciesId: pool.speciesId,
          x: px,
          y: py,
          lineageId: pool.lineageId,
          expression: getPoolExpression(pool, this.poolCache, world.tick),
          initialEnergyFraction: pool.meanEnergy
        });
        org.generationIndex = pool.generation;
        world.organisms.push(org);
        pool.count -= 1;
        pool.lastPromotionTick = world.tick;
        promoted += 1;
        room -= 1;
      }
    }
    if (promoted > 0) {
      world.backgroundPools = world.backgroundPools.filter((p) => p.count > 0);
      world.stats.births += promoted;
    }
    return promoted;
  }

  private runHgtPass(dt: number): void {
    const world = this.getState();
    const list = world.organisms;
    if (list.length < 2) return;
    const sampleCount = Math.min(list.length, 120);
    const strideOffset = Math.floor(world.tick / 6) % Math.max(1, Math.floor(list.length / sampleCount) || 1);
    let hgtTransfers = 0;
    for (let k = 0; k < sampleCount && hgtTransfers < 2; k += 1) {
      const idx = (k * 2 + strideOffset) % list.length;
      const recipient = list[idx]!;
      const competence = unitTrait(recipient.expression, 'hgtCompetence');
      if (competence < 0.22) continue;
      const near = this.collectNeighborsQuick(recipient, 26, 4);
      for (const donor of near) {
        if (donor.id === recipient.id || donor.genome === recipient.genome) continue;
        if (this.rng.next() < competence * 0.03 * (dt / 1.5)) {
          transferHorizontalGene(world, donor, recipient, this.rng);
          hgtTransfers += 1;
          break;
        }
      }
    }
  }

  private applyCustomPhysicsFor(org: Organism, signals: LocalContextSignals, dt: number): void {
    const world = this.getState();
    for (const binding of this.customPhysics) {
      if (binding.organismIds && !binding.organismIds.has(org.id)) continue;
      const key = `${binding.graph.id}:${org.id}`;
      const memory = this.dslMemory.get(key) ?? {};
      try {
        const res = evaluateRuleGraph(binding.graph, {
          signals: {
            light: signals.light,
            nutrient: signals.nutrient,
            toxin: signals.toxin,
            lightLevel: signals.light,
            nutrientLevel: signals.nutrient,
            toxinLevel: signals.toxin,
            crowdDensity: signals.crowding,
            damageLevel: clamp(1 - org.health, 0, 1),
            temperature: signals.temperature,
            crowding: signals.crowding,
            energy: clamp(org.energy / Math.max(1, org.maxEnergy), 0, 1),
            health: org.health,
            y: org.y,
            x: org.x,
            heading: org.heading,
            speed: Math.hypot(org.vx, org.vy),
            time: world.simTimeSeconds,
            metabolism: unitTrait(org.expression, 'metabolism'),
            adhesion: unitTrait(org.expression, 'adhesion'),
            photosynthesis: unitTrait(org.expression, 'photosynthesis')
          },
          memory
        });
        this.dslMemory.set(key, res.memory);
        for (const out of Object.values(res.outputs)) {
          const v = Number.isFinite(out.value) ? out.value : 0;
          const factor = out.mode === 'multiply' || out.mode === 'mul' ? 1 : dt;
          const target = out.target.toLowerCase();
          if (target === 'vy' || target === 'velocityy') {
            org.vy = out.mode === 'set' ? v : org.vy + v * factor;
          } else if (target === 'vy' || target === 'velocityy') {
            org.vy = out.mode === 'set' ? v : org.vy + v * factor;
          } else if (target === 'heading' || target === 'angle') {
            org.heading = out.mode === 'set' ? v : org.heading + v * factor;
          } else if (target === 'thrust' || target === 'force') {
            org.vy += Math.cos(org.heading) * v * factor * 10;
            org.vy += Math.sin(org.heading) * v * factor * 10;
          } else if (target === 'energy') {
            org.energy = clamp(out.mode === 'set' ? v : org.energy + v * factor, 0, org.maxEnergy * 2);
          } else if (target === 'health') {
            org.health = clamp(out.mode === 'set' ? v : org.health + v * factor, 0, 1);
          } else if (target === 'toxin') {
            const eco = sampleEcology(world, org.x, org.y);
            eco.toxin = clamp01Local(eco.toxin + v * 0.01 * factor);
          } else if (target === 'turn' || target === 'angularvelocity') {
            org.angularVelocity = clamp(org.angularVelocity + v * factor, -8, 8);
          }
        }
        org.vy = clamp(org.vy, -300, 300);
        org.vy = clamp(org.vy, -300, 300);
      } catch {
        // Ignore malformed custom physics evaluations without stopping world loop.
      }
    }
  }

  private stepEmbryoCultures(dt: number): void {
    const world = this.getState();
    for (const culture of world.embryoCultures) {
      if (culture.status !== 'incubating') continue;
      culture.progress = clamp(culture.progress + dt / 14, 0, 1);

      // Prenatal expression check for lethal developmental regimes.
      if (culture.progress >= 0.35 && culture.progress < 1) {
        try {
          const expr = expressGenome(culture.initialGenome);
          const foldEff = expr.proteinProfile.averageFoldingEfficiency;
          const hasDeletedChromosome = culture.initialGenome.chromosomes.some((c) => c.homologs.length === 0 || c.homologs.every((h) => h.length < 40));
          if (culture.initialGenome.chromosomes.length === 0 || hasDeletedChromosome || (Number.isFinite(foldEff) && foldEff < 0.12)) {
            culture.status = 'failed';
            culture.notes.push('胚胎在器官发生中期出现致死性蛋白折叠障碍或染色体严重缺失，培养终止');
            continue;
          }
        } catch {
          culture.status = 'failed';
          culture.notes.push('胚胎基因组无法完成正常转录表达，判定为致死性发育失败');
          continue;
        }
      }

      if (culture.progress >= 1) {
        const related = world.organisms.find((o) => o.lineageId === culture.initialGenome.lineageId) ?? world.organisms[0];
        const px = related ? clamp(related.x + 60, 30, world.settings.worldWidth - 30) : world.settings.worldWidth * 0.5;
        const py = related ? clamp(related.y + 60, 30, world.settings.worldHeight - 30) : world.settings.worldHeight * 0.5;
        const envCtx = related ? expressGenomeEnvFor(world, related, 0) : makePresetEnvironment();
        const expr = expressGenome(culture.initialGenome, envCtx);
        const child = this.instantiateAndPlace(culture.initialGenome, expr, createInitialBody(expr, this.ids, 1), {
          speciesId: related?.speciesId,
          lineageId: culture.initialGenome.lineageId || makeLineageId(this.rng, 'emb'),
          x: px,
          y: py,
          generationIndex: (related?.generationIndex ?? 0) + 1,
          parentIds: related ? [related.id] : []
        });
        culture.status = 'completed';
        culture.organismId = child.id;
        culture.notes.push('胚胎发育完成并已移入培养海域');
      }
    }
    if (world.embryoCultures.length > MAX_EMBRYO_CULTURES) {
      const removable = world.embryoCultures.filter((c) => c.status !== 'incubating').slice(0, world.embryoCultures.length - MAX_EMBRYO_CULTURES);
      const rmIds = new Set(removable.map((c) => c.id));
      world.embryoCultures = world.embryoCultures.filter((c) => !rmIds.has(c.id));
    }
  }

  private runPeriodicCensusAndMilestones(dtWindow: number): void {
    const world = this.getState();
    const census = updateSpeciesCensus(world);

    // Advance global generation index by effective population replacement (birth-based generational clock).
    const deltaBirths = Math.max(0, world.stats.births - this.lastCountedBirths);
    this.lastCountedBirths = world.stats.births;
    this.birthsTowardNextGen += deltaBirths;
    const neff = Math.max(24, Math.min(360, world.organisms.length || 80));
    while (this.birthsTowardNextGen >= neff) {
      this.birthsTowardNextGen -= neff;
      world.generationIndex += 1;
    }


    this.rollingPeakPopulation = Math.max(this.rollingPeakPopulation * 0.995, census.totalPopulation);

    // Milestone checks (bounded O(N) scan every 20 ticks).
    let firstMulti: Organism | null = null;
    let diffMulti: { org: Organism; kinds: number } | null = null;
    let appendageOrg: Organism | null = null;
    let learner: Organism | null = null;
    let bioOrg: Organism | null = null;
    let apexOrg: Organism | null = null;
    let resistOrg: Organism | null = null;

    const wantMulti = !hasMilestone(world, 'first-multicellular') || world.stats.firstMulticellularTick === null;
    const wantDiff = !hasMilestone(world, 'cell-differentiation');
    const wantApp = !hasMilestone(world, 'first-appendage');
    const wantLearn = !hasMilestone(world, 'neural-learning');
    const wantBio = !hasMilestone(world, 'bioluminescence');
    const wantApex = !hasMilestone(world, 'apex-adaptation');
    const wantResist = !hasMilestone(world, 'viral-resistance-evolved');

    if (wantMulti || wantDiff || wantApp || wantLearn || wantBio || wantApex || wantResist) {
      for (const org of world.organisms) {
        if (org.alive === false) continue;
        if (wantMulti && !firstMulti && org.body.cells.length >= 4) firstMulti = org;
        if (wantDiff && !diffMulti && org.body.cells.length >= 6) {
          const kinds = new Set(org.body.cells.map((c) => c.kind)).size;
          if (kinds >= 3) diffMulti = { org, kinds };
        }
        if (wantApp && !appendageOrg && (org.body.flagellaCount >= 2 || org.body.appendageCount >= 1)) appendageOrg = org;
        if (wantLearn && !learner && org.brain.network.cumulativeReward >= 25) learner = org;
        if (wantBio && !bioOrg && unitTrait(org.expression, 'bioluminescence') >= 0.3) bioOrg = org;
        if (wantApex && !apexOrg && org.body.cells.length >= 24 && org.brain.network.hiddenSize >= 16) apexOrg = org;
        if (wantResist && !resistOrg && org.immuneMemory.length >= 2) resistOrg = org;
      }
    }

    if (firstMulti && world.stats.firstMulticellularTick === null) {
      world.stats.firstMulticellularTick = world.tick;
      grantMilestoneReward(world, {
        kind: 'first-multicellular',
        title: '首例多细胞集群诞生',
        detail: `黏附信号使分裂后的细胞不再彼此分离，形成了包含 ${firstMulti.body.cells.length} 个细胞的三维多细胞体。`,
        speciesId: firstMulti.speciesId,
        organismId: firstMulti.id,
        rarity: 'rare'
      }, this.rng, 3, 200);
    } else if (firstMulti && !hasMilestone(world, 'first-multicellular')) {
      grantMilestoneReward(world, {
        kind: 'first-multicellular',
        title: '首例多细胞集群诞生',
        detail: `黏附连接将分裂后的细胞维系在同一躯体中，多细胞生命正式出现。`,
        speciesId: firstMulti.speciesId,
        organismId: firstMulti.id,
        rarity: 'rare'
      }, this.rng, 3, 200);
    }

    if (diffMulti) {
      grantMilestoneReward(world, {
        kind: 'cell-differentiation',
        title: '细胞分化与组织发生',
        detail: `多细胞体（${diffMulti.org.body.cells.length} 细胞）中出现了 ${diffMulti.kinds} 种不同功能的细胞谱系，并形成早期器官结构（当前器官簇 ${diffMulti.org.body.organs.length} 个）。`,
        speciesId: diffMulti.org.speciesId,
        organismId: diffMulti.org.id,
        rarity: 'epic'
      }, this.rng, 3, 220);
    }

    if (appendageOrg) {
      addMilestone(world, {
        kind: 'first-appendage',
        title: '运动附器与鞭毛结构',
        detail: `躯体演化出 ${appendageOrg.body.flagellaCount} 条鞭毛、${appendageOrg.body.appendageCount} 个附器结构，水动力形态开始影响运动与转向。`,
        speciesId: appendageOrg.speciesId,
        organismId: appendageOrg.id,
        rarity: 'adaptive'
      }, this.rng);
      world.resources.evolutionEnergy += 60;
    }

    if (learner) {
      addMilestone(world, {
        kind: 'neural-learning',
        title: '神经系统可塑性突破',
        detail: `神经网络在 ${world.settings.environment.learningMode} 学习模式下累计正向行为回报突破阈值，突触权重发生适应性重塑。`,
        speciesId: learner.speciesId,
        organismId: learner.id,
        rarity: 'rare'
      }, this.rng);
      world.resources.evolutionEnergy += 120;
    }

    if (bioOrg) {
      addMilestone(world, {
        kind: 'bioluminescence',
        title: '生物发光现象',
        detail: '荧光素酶通路与发光色素在膜表面表达，生命第一次在黑暗中点亮冷光。',
        speciesId: bioOrg.speciesId,
        organismId: bioOrg.id,
        rarity: 'adaptive'
      }, this.rng);
    }

    if (apexOrg) {
      grantMilestoneReward(world, {
        kind: 'apex-adaptation',
        title: '顶级躯体适应',
        detail: `兼具庞大三维细胞体（${apexOrg.body.cells.length} 细胞）与复杂神经中枢（隐藏层 ${apexOrg.brain.network.hiddenSize} 单元）的优势体型占据生态位顶端。`,
        speciesId: apexOrg.speciesId,
        organismId: apexOrg.id,
        rarity: 'epic'
      }, this.rng, 3, 250);
    }

    if (resistOrg) {
      addMilestone(world, {
        kind: 'viral-resistance-evolved',
        title: '群体抗病毒免疫记忆',
        detail: `多个谱系在病毒侵袭后形成持久免疫记忆，抗病毒性状在种群中扩散。`,
        speciesId: resistOrg.speciesId,
        organismId: resistOrg.id,
        rarity: 'adaptive'
      }, this.rng);
    }

    if (world.stats.cancerCases >= 3 && !hasMilestone(world, 'cancer-outbreak')) {
      addMilestone(world, {
        kind: 'cancer-outbreak',
        title: '体细胞癌变与失控增殖',
        detail: '高频体细胞驱动突变在抑癌与凋亡薄弱的细胞群中累积，形成窃取能量的癌变细胞团。',
        rarity: 'rare'
      }, this.rng);
    }

    // Mass extinction detection (>60% drop from recent rolling peak) and catastrophe survival reward.
    if (this.rollingPeakPopulation >= 80 && census.totalPopulation < this.rollingPeakPopulation * 0.4 && world.tick - this.lastMassExtinctionTick > 300) {
      this.lastMassExtinctionTick = world.tick;
      const survivors = Object.values(world.species).filter((s) => s.extantCount > 0).sort((a, b) => b.extantCount - a.extantCount);
      addMilestone(world, {
        kind: 'mass-extinction',
        title: '大规模灭绝事件',
        detail: `世界总生物量在短期内锐减超过六成，大量物种退出舞台（现存物种 ${survivors.length} 个）。`,
        rarity: 'rare'
      }, this.rng);
      if (survivors.length > 0) {
        const survivor = survivors[0]!;
        grantMilestoneReward(world, {
          kind: 'catastrophe-survivor',
          title: '浩劫幸存者谱系',
          detail: `在大规模灭绝中幸存下来的 ${survivor.commonName} 保留了生命的火种，其抗逆遗传资源极为珍贵。`,
          speciesId: survivor.id,
          rarity: 'epic'
        }, this.rng, 3, 180);
      }
      this.rollingPeakPopulation = census.totalPopulation;
    }

    // Natural catastrophes on very rare occasions if enabled.
    if (world.settings.environment.catastrophesEnabled && world.settings.environment.disasterFrequency > 0) {
      const chance = (world.settings.environment.disasterFrequency * dtWindow) / 6000;
      if (this.rng.next() < chance) {
        const kinds = ['thermal-shock', 'toxin-bloom', 'nutrient-boom', 'uv-surge'];
        this.handleDisaster(this.rng.pick(kinds));
      }
    }

    // Diversity-driven energy income (passive discovery bonus).
    const summary = computeWorldSummary(world);
    world.resources.evolutionEnergy = Math.min(1e7, world.resources.evolutionEnergy + census.livingSpecies * 1.8 + summary.multicellularCount * 0.2);
  }

  // ---------------------------------------------------------------------------
  // Command handlers
  // ---------------------------------------------------------------------------

  private resolveSingleTarget(organismId?: string): Organism | null {
    const world = this.getState();
    if (organismId) {
      const found = world.organisms.find((o) => o.id === organismId && o.alive !== false);
      if (found) return found;
    }
    return this.getSelectedOrganism() ?? world.organisms[0] ?? null;
  }

  private resolveTargets(targetIds: string[] | 'selected' | 'species' | 'all'): Organism[] {
    const world = this.getState();
    if (targetIds === 'all') return world.organisms.filter((o) => o.alive !== false);
    if (targetIds === 'selected') {
      const sel = this.getSelectedOrganism() ?? world.organisms[0];
      return sel ? [sel] : [];
    }
    if (targetIds === 'species') {
      const sel = this.getSelectedOrganism() ?? world.organisms[0];
      if (!sel) return [];
      return world.organisms.filter((o) => o.speciesId === sel.speciesId && o.alive !== false);
    }
    const set = new Set(targetIds);
    return world.organisms.filter((o) => set.has(o.id) && o.alive !== false);
  }

  private reexpressAndRemodel(target: Organism): void {
    const world = this.getState();
    const eco = sampleEcology(world, target.x, target.y);
    target.expression = expressGenome(target.genome, expressGenomeEnvFor(world, target, 0));
    this.exprCacheByGenome.set(target.genome, target.expression);
    this.envExprCache.delete(target.genome);
    remodelBodyFromExpression(target, this.rng, this.ids, eco.light);
    target.maxEnergy = computeMaxEnergy(target.expression, target.body, world.settings.environment.divisionEnergyCost);
  }

  private handleBaseEdit(edit: BaseEdit, organismId?: string): string[] {
    const world = this.getState();
    const target = this.resolveSingleTarget(organismId);
    if (!target) return ['当前世界没有可编辑的活体生物'];

    let safeEdit = edit;
    if (target.genome.chromosomes.length > 0 && !target.genome.chromosomes.some((c) => c.id === edit.chromosomeId)) {
      safeEdit = { ...edit, chromosomeId: target.genome.chromosomes[0]!.id };
    }

    try {
      const before = snapshotTraits(target.expression);
      const result = editBaseSequence(target.genome, safeEdit);
      target.genome = result.genome;
      target.genome.lineageId = target.lineageId || target.genome.lineageId;
      // Always recompute expression via genetics engine — never hand-edit cached expression.
      this.reexpressAndRemodel(target);
      const after = snapshotTraits(target.expression);
      const diff = diffTraitSnapshots(before, after);

      world.stats.mutations += result.events.length;
      target.mutationLoad = clamp(target.mutationLoad + result.events.length * 0.004, 0, 1);
      target.lastActionLabel = diff ? `碱基编辑：${diff}` : (result.notes.join('；') || '碱基序列已修改并重新表达');
      world.selectedOrganismId = target.id;
      world.activeLineageId = target.lineageId;

      const notes = [...result.notes];
      if (diff) notes.push(`表型变化：${diff}`);
      if (result.events.length > 0) {
        notes.push(`产生 ${result.events.length} 个突变记录：${result.events.slice(0, 2).map((e) => e.summary).join('；')}`);
      }
      return notes;
    } catch (err) {
      return [`碱基编辑失败：${err instanceof Error ? err.message : '序列或参数不合法'}`];
    }
  }

  private handleMacroAdjust(input: MacroAdjustmentInput, organismId?: string): MacroCommandResult {
    const target = this.resolveSingleTarget(organismId);
    if (!target) {
      return { genome: createStarterGenomeSafe('eukaryote-generalist', this.rng), appliedEdits: [], sideEffects: [], notes: ['无可用目标生物'] };
    }
    const world = this.getState();
    const before = snapshotTraits(target.expression);
    const out = applyMacroAdjustment(target.genome, input, this.rng);
    target.genome = out.genome;
    target.genome.lineageId = target.lineageId || target.genome.lineageId;
    this.reexpressAndRemodel(target);
    const after = snapshotTraits(target.expression);
    const diff = diffTraitSnapshots(before, after);
    const notes = [...out.sideEffects];
    if (diff) notes.push(diff);

    target.lastActionLabel = diff
      ? `宏调控 ${input.kind}（${input.delta >= 0 ? '+' : ''}${input.delta}）：${diff}`
      : `宏调控 ${input.kind} 已修改 ${out.appliedEdits.length} 处碱基`;
    world.stats.mutations += out.appliedEdits.length;
    world.selectedOrganismId = target.id;
    return {
      genome: target.genome,
      appliedEdits: out.appliedEdits,
      sideEffects: out.sideEffects,
      notes
    };
  }

  private handleEpigenetic(command: { chromosomeId: string; position: number; methylation: number; activation: number; organismId?: string }): string[] {
    const target = this.resolveSingleTarget(command.organismId);
    if (!target) return ['无可用目标生物'];
    try {
      const before = snapshotTraits(target.expression);
      target.genome = editEpigeneticMark(target.genome, {
        chromosomeId: command.chromosomeId,
        position: command.position,
        methylation: clamp(command.methylation, 0, 1),
        activation: clamp(command.activation, 0, 1)
      });
      target.genome.lineageId = target.lineageId;
      this.reexpressAndRemodel(target);
      const diff = diffTraitSnapshots(before, snapshotTraits(target.expression));
      target.lastActionLabel = `表观遗传修饰（甲基化 ${command.methylation.toFixed(2)}，激活 ${command.activation.toFixed(2)}）${diff ? `：${diff}` : ''}`;
      return [target.lastActionLabel];
    } catch (err) {
      return [`表观遗传修饰失败：${err instanceof Error ? err.message : '未知错误'}`];
    }
  }

  private handleInjectCard(blueprintInput: GeneCardBlueprint, targetIds: string[] | 'selected' | 'species' | 'all', chromosomeId?: string): { injected: number; notes: string[] } {
    const world = this.getState();
    const isSpecial = world.settings.zoneMeta.zone === 'special';

    let blueprint: GeneCardBlueprint | undefined = blueprintInput;
    if (typeof blueprintInput === 'string' || (blueprintInput && !(blueprintInput as GeneCardBlueprint).dnaSegment)) {
      const id = typeof blueprintInput === 'string' ? blueprintInput : String((blueprintInput as unknown as { id?: string }).id ?? '');
      blueprint = world.geneCatalog[id]?.blueprint ?? world.customGeneCards[id];
    }
    if (!blueprint || !blueprint.dnaSegment) {
      return { injected: 0, notes: ['未找到有效的基因卡蓝图'] };
    }

    const targets = this.resolveTargets(targetIds);
    if (targets.length === 0) return { injected: 0, notes: ['没有匹配的目标生物'] };

    const complexity = Math.max(0, blueprint.summary?.complexity ?? 10);
    const rawCost = Math.round(10 + complexity * 0.8) * Math.min(targets.length, 5);
    if (!isSpecial) {
      const paid = Math.min(world.resources.evolutionEnergy, rawCost);
      world.resources.evolutionEnergy = Math.max(0, world.resources.evolutionEnergy - paid);
    }

    const notes: string[] = [];
    let injected = 0;
    for (const target of targets) {
      const res = injectBlueprintIntoTarget(world, target, blueprint, chromosomeId, this.rng);
      if (res.ok) {
        this.reexpressAndRemodel(target);
        injected += 1;
        notes.push(`${target.name}：${res.notes.join('；')}`);
      } else {
        notes.push(`${target.name} 注入失败：${res.notes.join('；')}`);
      }
    }

    const entry = world.geneCatalog[blueprint.id];
    if (entry) {
      entry.unlocked = true;
      entry.timesInjected += injected;
    } else {
      world.geneCatalog[blueprint.id] = {
        blueprint,
        unlocked: true,
        timesInjected: injected,
        source: blueprint.origin === 'custom' ? 'custom' : 'gacha'
      };
    }

    if (injected > 0) {
      addMilestone(world, {
        kind: 'gene-card-injection',
        title: `基因工程干预：${blueprint.name}`,
        detail: `将外源基因卡「${blueprint.name}」导入 ${injected} 个生物个体的染色体，表达谱已重新计算并触发生物躯体即时重塑。`,
        speciesId: targets[0]!.speciesId,
        organismId: targets[0]!.id,
        rarity: blueprint.rarity
      }, this.rng);
    }

    return { injected, notes: notes.slice(0, 40) };
  }

  private handleGacha(options: { count: 1 | 10; pool: string; useRareCurrency?: boolean; targetedKind?: string }): GachaDrawResult[] {
    const world = this.getState();
    // Invisible lineage luck from selected organism and active lineage organisms.
    let luckSum = 0;
    let luckCount = 0;
    const selected = this.getSelectedOrganism();
    if (selected) {
      luckSum += selected.hiddenLuckTrait * 2;
      luckCount += 2;
    }
    const activeLin = world.activeLineageId;
    for (let i = 0; i < world.organisms.length && luckCount < 24; i += 1) {
      const o = world.organisms[i]!;
      if (o.alive !== false && (activeLin ? o.lineageId === activeLin : i % 5 === 0)) {
        luckSum += o.hiddenLuckTrait;
        luckCount += 1;
      }
    }
    const luckBias = luckCount > 0 ? luckSum / luckCount : 0.5;
    return executeGachaDraw(world, options, this.rng, luckBias);
  }

  private handleFinalizeCustomGene(graph: DslRuleGraph, targetIds: string[] | 'selected'): {
    success: boolean;
    blueprint: GeneCardBlueprint | null;
    viability: ReturnType<typeof runCellViabilityTest> | null;
    notes: string[];
    injected: number;
  } {
    const world = this.getState();
    const isSpecial = world.settings.zoneMeta.zone === 'special';
    const notes: string[] = [];

    const compile = compileRuleGraphToGene(graph, {
      name: graph.name || '自定义基因回路',
      targetOrganismGenome: this.getSelectedOrganism()?.genome
    });
    notes.push(...compile.result.issues);
    notes.push(compile.result.summary);

    if (!compile.result.success && !isSpecial) {
      return { success: false, blueprint: null, viability: null, notes: [...notes, '基因编译未成功，无法进入正常世界合成流程'], injected: 0 };
    }

    const segment = compile.blueprint?.dnaSegment || compile.result.dnaSequence || 'ATGGCATCTGAA';
    const viability = runCellViabilityTest(segment, this.getSelectedOrganism()?.genome, 30, this.rng);
    notes.push(...viability.notes);

    if (!viability.viable && !isSpecial) {
      notes.push('细胞存活测试未通过：正常世界仅允许合成通过生存门控的基因卡（特殊沙盒可绕过）。');
      return { success: false, blueprint: null, viability, notes, injected: 0 };
    }

    const cost = Math.round(120 + Math.max(0, compile.result.expressionCost) * 2 + compile.instructions.length * 4);
    if (!isSpecial) {
      if (world.resources.evolutionEnergy < cost) {
        notes.push(`进化能量不足（需要 ${cost}），合成取消。`);
        return { success: false, blueprint: null, viability, notes, injected: 0 };
      }
      world.resources.evolutionEnergy = Math.max(0, world.resources.evolutionEnergy - cost);
    } else if (!viability.viable) {
      notes.push('特殊沙盒模式：跳过严格存活门控，已生成带有 originZone=special 标记的自定义基因卡。');
    }

    let bp: GeneCardBlueprint;
    if (compile.blueprint) {
      bp = compile.blueprint;
      bp.origin = 'custom';
      bp.originZone = isSpecial ? 'special' : 'normal';
      bp.customGraphId = graph.id;
      bp.rarity = isSpecial && !viability.viable ? 'common' : bp.rarity;
    } else {
      bp = programBlueprintFromSequence(
        graph.name || '自定义基因回路',
        graph.description || '由玩家规则图编译生成的自定义基因片段',
        segment,
        'adaptive',
        'custom',
        isSpecial ? 'special' : 'normal'
      );
      bp.customGraphId = graph.id;
    }
    if (world.geneCatalog[bp.id] || world.customGeneCards[bp.id]) {
      bp.id = `${bp.id}_f${world.resources.totalFinalizations + 1}`;
    }
    world.customGeneCards[bp.id] = bp;
    world.geneCatalog[bp.id] = { blueprint: bp, unlocked: true, timesInjected: 0, source: 'custom' };
    world.resources.totalFinalizations += 1;

    addMilestone(world, {
      kind: 'custom-gene-synthesized',
      title: `自定义基因回路合成：${bp.name}`,
      detail: `规则图编译为 ${compile.result.instructionCount} 条基因指令，通过细胞存活测试并成功封装入基因库。`,
      rarity: bp.rarity
    }, this.rng);

    let injected = 0;
    if (targetIds === 'selected' || (Array.isArray(targetIds) && targetIds.length > 0)) {
      const targets = this.resolveTargets(targetIds === 'selected' ? 'selected' : targetIds);
      for (const t of targets) {
        const res = injectBlueprintIntoTarget(world, t, bp, undefined, this.rng);
        if (res.ok) {
          this.reexpressAndRemodel(t);
          injected += 1;
          notes.push(...res.notes.slice(0, 1));
        }
      }
      world.geneCatalog[bp.id]!.timesInjected += injected;
    }

    return { success: true, blueprint: bp, viability, notes, injected };
  }

  private handleCustomPhysics(graph: DslRuleGraph, targetIds?: string[]): { success: boolean; errors: string[]; warnings: string[] } {
    const validation = validateRuleGraph(graph);
    if (!validation.valid) return { success: false, errors: validation.errors, warnings: validation.warnings };
    if (this.customPhysics.length >= 12) this.customPhysics.shift();
    this.customPhysics.push({
      graph: structuredOrJsonClone(graph),
      organismIds: targetIds && targetIds.length > 0 ? new Set(targetIds) : null,
      speciesIds: null
    });
    return { success: true, errors: [], warnings: validation.warnings };
  }

  private recordSexualMilestone(a: Organism, b: Organism): void {
    const world = this.getState();
    if (!hasMilestone(world, 'first-sexual-fertilization')) {
      grantMilestoneReward(world, {
        kind: 'first-sexual-fertilization',
        title: '首次有性生殖结合',
        detail: `${a.name} 与 ${b.name} 的遗传物质通过减数分裂与受精重组，后代获得双亲各半的遗传贡献。`,
        speciesId: a.speciesId,
        organismId: a.id,
        rarity: 'rare'
      }, this.rng, 2, 120);
    }
  }

  private handleMate(parentAId: string, parentBId: string, artificial: boolean): { success: boolean; organism: Organism | null; organismId: string | null; notes: string[] } {
    const world = this.getState();
    const a = world.organisms.find((o) => o.id === parentAId && o.alive !== false);
    const b = world.organisms.find((o) => o.id === parentBId && o.alive !== false);
    if (!a || !b) return { success: false, organism: null, organismId: null, notes: ['找不到指定亲本或亲本已死亡'] };
    if (a.id === b.id) return { success: false, organism: null, organismId: null, notes: ['有性配对需要两个不同的亲本个体'] };

    if (!artificial) {
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const maxD = organismRadius(a.body) + organismRadius(b.body) + 40;
      if (d > maxD) return { success: false, organism: null, organismId: null, notes: [`自然交配要求亲本相距小于 ${Math.round(maxD)}（当前距离 ${Math.round(d)}），可使用人工授精` ] };
    }

    const compat = checkMateCompatibility(a.genome, b.genome);
    const outcome = fertilizeTwoGenomes(a.genome, b.genome, world, this.rng, false);
    const notes = [...outcome.notes];
    if (!compat.compatible && !outcome.compatible) {
      notes.push('亲本间存在明显生殖隔离，无法产生可育后代');
    }
    if (!outcome.genome) {
      return { success: false, organism: null, organismId: null, notes };
    }

    const symbionts: Organism['symbionts'] = [];
    for (const parent of [a, b]) {
      for (const s of parent.symbionts) {
        if (s.count >= 2) symbionts.push({ kind: s.kind, efficiency: s.efficiency, count: Math.max(1, Math.floor(s.count / 2)) });
      }
    }
    const child = this.instantiateAndPlace(outcome.genome, expressGenome(outcome.genome, makePresetEnvironment()), createInitialBody(expressGenome(outcome.genome, makePresetEnvironment()), this.ids, 1), {
      speciesId: a.speciesId,
      lineageId: a.lineageId,
      x: artificial ? clamp((a.x + b.y) * 0.5, 30, world.settings.worldWidth - 30) : a.x + 35,
      y: artificial ? clamp((a.y + b.y) * 0.5, 30, world.settings.worldHeight - 30) : a.y + 35,
      generationIndex: Math.max(a.generationIndex, b.generationIndex) + 1,
      parentIds: [a.id, b.id],
      parentBrains: [a.brain, b.brain],
      hiddenLuck: inheritHiddenLuck(a.hiddenLuckTrait, b.hiddenLuckTrait, this.rng)
    });
    // Inherit symbionts on child.
    if (symbionts.length > 0 && world.organisms.includes(child)) {
      child.symbionts = symbionts.slice(0, 4);
      recomputeMorphology(child.body, child.expression, symbiontChlBoost(child));
    }
    this.recordSexualMilestone(a, b);
    world.selectedOrganismId = child.id;
    notes.push(`${artificial ? '人工授精' : '自然交配'}成功，后代 ${child.id} 已诞生`);
    return { success: true, organism: child, organismId: child.id, notes };
  }

  private handleCollectGamete(organismId: string): GameteSample | null {
    const world = this.getState();
    const org = world.organisms.find((o) => o.id === organismId && o.alive !== false);
    if (!org) return null;
    let sample: GameteSample | undefined;
    if (org.gametes.length > 0) {
      sample = org.gametes.shift();
    } else {
      try {
        sample = buildGameteSample(org, this.rng.next() < 0.5 ? 'sperm' : 'ovum', world, this.rng, this.ids);
      } catch {
        return null;
      }
    }
    if (!sample) return null;
    sample.sourceOrganismId = org.id;
    world.gameteBank.push(sample);
    while (world.gameteBank.length > MAX_GAMETE_BANK) world.gameteBank.shift();
    org.lastActionLabel = `采集了 ${sample.kind === 'sperm' ? '精子' : '卵细胞'} 样本并放入配子库`;
    return sample;
  }

  private handleFertilizeBank(spermId: string, ovumId?: string, eggId?: string): { success: boolean; organism: Organism | null; organismId: string | null; notes: string[] } {
    const world = this.getState();
    const spermIdx = world.gameteBank.findIndex((g) => g.id === spermId && g.kind === 'sperm');
    const notes: string[] = [];
    if (spermIdx < 0) {
      return { success: false, organism: null, organismId: null, notes: ['配子库中未找到指定精子样本'] };
    }
    const spermSample = world.gameteBank[spermIdx]!;

    const wantedOvumId = ovumId ?? eggId;
    let ovumSample: GameteSample | undefined;
    let ovumBankIdx = -1;
    if (wantedOvumId) {
      ovumBankIdx = world.gameteBank.findIndex((g) => g.id === wantedOvumId && g.kind === 'ovum');
      if (ovumBankIdx >= 0) ovumSample = world.gameteBank[ovumBankIdx];
    } else {
      ovumBankIdx = world.gameteBank.findLastIndex((g) => g.kind === 'ovum');
      if (ovumBankIdx >= 0) ovumSample = world.gameteBank[ovumBankIdx];
    }

    if (!ovumSample) {
      // Synthesize an ovum from the donor organism (if alive) or another living donor to enable single-sample fertilization.
      const donor = world.organisms.find((o) => o.id === spermSample.sourceOrganismId) ?? world.organisms[0];
      if (!donor) return { success: false, organism: null, organismId: null, notes: ['缺少卵细胞样本且无活体供体可补充'] };
      try {
        ovumSample = buildGameteSample(donor, 'ovum', world, this.rng, this.ids);
        notes.push('未指定卵细胞 ID，已从活体供体即时诱导产生卵细胞完成体外受精');
      } catch {
        return { success: false, organism: null, organismId: null, notes: ['无法制备卵细胞样本'] };
      }
    }

    const outcome = combineGameteGenomes(spermSample.genome, ovumSample.genome, world, this.rng, false, spermSample.genome.generation, ovumSample.genome.generation);
    notes.push(...outcome.notes);
    if (!outcome.genome) {
      return { success: false, organism: null, organismId: null, notes };
    }

    // Consume banked gametes.
    world.gameteBank = world.gameteBank.filter((g, idx) => idx !== spermIdx && idx !== ovumBankIdx);

    const expr = expressGenome(outcome.genome, makePresetEnvironment());
    const body = createInitialBody(expr, this.ids, 1);
    const donorA = world.organisms.find((o) => o.id === spermSample.sourceOrganismId);
    const donorB = world.organisms.find((o) => o.id === ovumSample.sourceOrganismId);
    const child = this.instantiateAndPlace(outcome.genome, expr, body, {
      speciesId: donorA && world.species[donorA.speciesId] ? donorA.speciesId : undefined,
      lineageId: spermSample.genome.lineageId || makeLineageId(this.rng, 'bank'),
      x: clamp(world.settings.worldWidth * 0.5 + (this.rng.next() - 0.5) * 200, 30, world.settings.worldWidth - 30),
      y: clamp(world.settings.worldHeight * 0.5 + (this.rng.next() - 0.5) * 200, 30, world.settings.worldHeight - 30),
      generationIndex: Math.max(donorA?.generationIndex ?? 0, donorB?.generationIndex ?? 0) + 1,
      parentIds: [spermSample.sourceOrganismId, ovumSample.sourceOrganismId],
      hiddenLuck: inheritHiddenLuck(donorA?.hiddenLuckTrait ?? 0.5, donorB?.hiddenLuckTrait ?? 0.5, this.rng)
    });
    if (world.organisms.includes(child)) {
      child.hiddenLuckTrait = inheritHiddenLuck(donorA?.hiddenLuckTrait ?? 0.5, donorB?.hiddenLuckTrait ?? 0.5, this.rng);
      if (donorA) this.recordSexualMilestone(donorA, donorB ?? donorA);
    }
    notes.push('体外受精成功，合子已发育为新生个体');
    world.selectedOrganismId = child.id;
    return { success: true, organism: child, organismId: child.id, notes };
  }

  private handleEmbryoCulture(parentAId: string, parentBId: string | null, label: string): WorldState['embryoCultures'][number] {
    const world = this.getState();
    const a = world.organisms.find((o) => o.id === parentAId) ?? this.getSelectedOrganism() ?? world.organisms[0];
    const b = parentBId ? world.organisms.find((o) => o.id === parentBId) ?? null : null;

    const id = this.ids.next('emb');
    if (!a) {
      const dummyGenome = createStarterGenomeSafe('eukaryote-generalist', this.rng);
      const failed = { id, label: label || '胚胎培养', organismId: null, initialGenome: dummyGenome, startedAtTick: world.tick, status: 'failed' as const, progress: 0, notes: ['找不到亲本个体，培养失败'] };
      world.embryoCultures.push(failed);
      return failed;
    }

    let genome: Genome | null = null;
    let notes: string[] = [`培养标签：${label || '体外胚胎培养'}`];
    if (b) {
      const outcome = fertilizeTwoGenomes(a.genome, b.genome, world, this.rng, false);
      genome = outcome.genome;
      notes = [...notes, ...outcome.notes];
    } else {
      genome = asexualOffspringGenome(a, world, this.rng).genome;
      genome.epigenetics = advanceEpigeneticGeneration(genome).epigenetics;
      notes.push('采用单性孤雌/体细胞核重编程胚胎基因组');
    }

    if (!genome) {
      const culture = { id, label: label || '胚胎培养', organismId: null, initialGenome: a.genome, startedAtTick: world.tick, status: 'failed' as const, progress: 0, notes: [...notes, '亲本染色体无法形成可育合子'] };
      world.embryoCultures.push(culture);
      return culture;
    }

    // Ensure initial genome is a clean deep clone so later parent changes never mutate the embryo.
    const initialGenome = structuredOrJsonClone(genome);
    const culture = {
      id,
      label: label || `${a.name} 胚胎培养`,
      organismId: null,
      initialGenome,
      startedAtTick: world.tick,
      status: 'incubating' as const,
      progress: 0,
      notes
    };
    world.embryoCultures.push(culture);
    if (world.embryoCultures.length > MAX_EMBRYO_CULTURES) {
      const idx = world.embryoCultures.findIndex((c) => c.status !== 'incubating');
      world.embryoCultures.splice(idx >= 0 ? idx : 0, 1);
    }
    return culture;
  }

  private handleClone(organismId: string): Organism | null {
    const world = this.getState();
    const parent = world.organisms.find((o) => o.id === organismId) ?? this.getSelectedOrganism();
    if (!parent) return null;

    // Exact genome copy preserves genomeFingerprint; brain inherited at near-1 ratio.
    const clonedGenome = structuredOrJsonClone(parent.genome);
    const expr = expressGenome(clonedGenome, expressGenomeEnvFor(world, parent, 0));
    const clonedCells = structuredOrJsonClone(parent.body.cells);
    const child = this.instantiateOrganism(clonedGenome, {
      speciesId: parent.speciesId,
      x: clamp(parent.x + 45, 24, world.settings.worldWidth - 24),
      y: clamp(parent.y + 35, 24, world.settings.worldHeight - 24),
      lineageId: parent.lineageId,
      name: `${parent.name} 克隆`,
      expression: expr,
      body: adoptBudCellsIntoNewBody(clonedCells, expr, this.ids),
      parentBrains: [parent.brain],
      exactCloneBrain: true,
      hiddenLuck: parent.hiddenLuckTrait,
      generationIndex: parent.generationIndex,
      parentIds: [parent.id],
      symbionts: parent.symbionts
    });
    child.brain = structuredOrJsonClone(parent.brain);
    child.brain.config.lamarckianInheritanceRatio = 1;
    child.lastActionLabel = '体细胞克隆完成：基因组指纹与母体完全一致';
    child.parentIds = [parent.id];

    const budget = Math.max(50, Math.round(world.targetDetailBudget));
    if (world.organisms.length < budget || world.organisms.length === 0) {
      world.organisms.push(child);
    } else {
      addToBackgroundPool(world, child.genome, child.speciesId, child.lineageId, child.x, child.y, child.generationIndex, 0.8, 1, this.ids, this.poolCache);
    }
    world.stats.births += 1;
    world.selectedOrganismId = child.id;
    return child;
  }

  private handleDisaster(kind: string): { kind: string; notes: string[]; infected?: number } {
    const world = this.getState();
    const env = world.settings.environment;
    const notes: string[] = [];
    const validKinds = new Set(['uv-surge', 'thermal-shock', 'ice-age', 'toxin-bloom', 'viral-outbreak', 'nutrient-boom', 'ocean-anoxia']);
    if (!validKinds.has(kind)) {
      return { kind, notes: [`未知灾难类型 ${kind}`] };
    }

    const active = seedDisaster(kind, env, world.ecology, world, this.rng);
    const existingIdx = this.activeDisasters.findIndex((d) => d.kind === kind);
    if (existingIdx >= 0) this.activeDisasters[existingIdx] = active;
    else this.activeDisasters.push(active);

    const titles: Record<string, string> = {
      'uv-surge': '强紫外线暴',
      'thermal-shock': '热冲击事件',
      'ice-age': '冰期降临',
      'toxin-bloom': '有毒藻华与毒素污染',
      'viral-outbreak': '病毒大流行',
      'nutrient-boom': '富营养化爆发',
      'ocean-anoxia': '海洋缺氧事件'
    };

    let infected = 0;
    if (kind === 'viral-outbreak') {
      while (world.viruses.length < 2) world.viruses.push(createVirusStrain(this.ids, this.rng, world.tick, world.viruses.length));
      for (const v of world.viruses) {
        v.infectivity = clamp(v.infectivity + 0.22, 0.05, 0.95);
        v.prevalence = Math.max(v.prevalence, 0.28);
        v.virulence = clamp(v.virulence + 0.06, 0.05, 0.85);
      }
      const mainStrain = world.viruses[0]!;
      for (const org of world.organisms) {
        if (org.alive !== false && this.rng.next() < 0.24) {
          if (infectOrganismWithVirus(world, org, mainStrain, this.rng, true)) infected += 1;
        }
      }
      notes.push(`病毒大流行爆发：${infected} 个详细模拟个体被感染，全海域病毒流行率上升`);
    } else {
      notes.push(`发生灾难「${titles[kind]}」，生态网格参数已剧烈扰动，将在后续周期持续影响存活选择`);
      // Immediate acute physiological hit on non-adapted organisms for catastrophes.
      if (kind === 'toxin-bloom' || kind === 'ocean-anoxia' || kind === 'thermal-shock' || kind === 'ice-age') {
        for (const org of world.organisms) {
          const eco = sampleEcology(world, org.x, org.y);
          const stress = kind === 'toxin-bloom'
            ? eco.toxin * (1 - unitTrait(org.expression, 'antitoxin') * 0.7 - unitTrait(org.expression, 'detox') * 0.4) * 0.25
            : kind === 'ocean-anoxia'
              ? (1 - unitTrait(org.expression, 'anaerobicCapacity')) * 0.18
              : 0.16 * (1 - unitTrait(org.expression, kind === 'ice-age' ? 'coldTolerance' : 'heatTolerance') * 0.7);
          org.health -= Math.max(0.01, stress);
        }
      }
    }

    addMilestone(world, {
      kind: `disaster-${kind}`,
      title: `灾难事件：${titles[kind]}`,
      detail: notes[0]!,
      rarity: 'rare'
    }, this.rng);

    return { kind, notes, ...(kind === 'viral-outbreak' ? { infected } : {}) };
  }

  private handleSandboxTweak(kind: string, payload: Record<string, unknown>): { success: boolean; kind: string; notes: string[] } {
    const world = this.getState();
    const notes: string[] = [];
    const num = (keys: string[], fallback: number) => {
      for (const k of keys) {
        const v = Number(payload[k]);
        if (Number.isFinite(v)) return v;
      }
      return fallback;
    };

    switch (kind) {
      case 'grant-currency': {
        const energy = num(['evolutionEnergy', 'amount', 'value'], 2000);
        const rare = num(['targetedCurrency', 'rareCurrency', 'targeted'], 0);
        world.resources.evolutionEnergy = Math.max(0, Math.min(1e8, world.resources.evolutionEnergy + energy));
        world.resources.targetedCurrency = Math.max(0, Math.min(1e6, world.resources.targetedCurrency + rare));
        notes.push(`沙盒货币注入：进化能量 +${Math.round(energy)}，定向货币 +${Math.round(rare)}`);
        break;
      }
      case 'set-physics': {
        this.physicsOverrides.dragMultiplier = clamp(num(['dragMultiplier', 'drag'], this.physicsOverrides.dragMultiplier), 0.05, 10);
        this.physicsOverrides.speedMultiplier = clamp(num(['speedMultiplier', 'speed'], this.physicsOverrides.speedMultiplier), 0.1, 20);
        this.physicsOverrides.gravityY = clamp(num(['gravityY', 'gravity'], 0), -100, 100);
        if (payload.flowStrength !== undefined) {
          world.settings.environment.flowStrength = clamp(num(['flowStrength'], 0.3), 0, 5);
        }
        notes.push(`物理参数覆写：阻力倍率 ${this.physicsOverrides.dragMultiplier.toFixed(2)}，速度倍率 ${this.physicsOverrides.speedMultiplier.toFixed(2)}`);
        break;
      }
      case 'instant-evolve': {
        const targetIds = Array.isArray(payload.organismIds) ? (payload.organismIds as string[]) : undefined;
        const targets = targetIds ? this.resolveTargets(targetIds) : (this.getSelectedOrganism() ? [this.getSelectedOrganism()!] : world.organisms.slice(0, 20));
        for (const t of targets.slice(0, 30)) {
          const g = mutateGenome(t.genome, {
            baseRate: 0.008,
            uvIntensity: 0.3,
            radiationLevel: 0.3,
            chemicalMutagenLevel: 0.3,
            viralLoad: 0,
            generation: t.genome.generation + 3
          }, this.rng).genome;
          t.genome = g;
          this.reexpressAndRemodel(t);
          t.energy = t.maxEnergy;
        }
        notes.push(`沙盒瞬时演化：对 ${Math.min(targets.length, 30)} 个目标施加了高强度诱变并立即重塑`);
        break;
      }
      case 'force-divide': {
        const target = this.resolveSingleTarget(typeof payload.organismId === 'string' ? payload.organismId : undefined);
        if (target) {
          target.energy = target.maxEnergy;
          for (let i = 0; i < 3; i += 1) {
            target.energy = target.maxEnergy;
            const g = asexualOffspringGenome(target, world, this.rng).genome;
            this.instantiateAndPlace(g, expressGenome(g), createInitialBody(expressGenome(g), this.ids, 1), {
              speciesId: target.speciesId,
              lineageId: target.lineageId,
              x: clamp(target.x + (this.rng.next() - 0.5) * 80, 30, world.settings.worldWidth - 30),
              y: clamp(target.y + (this.rng.next() - 0.5) * 80, 30, world.settings.worldHeight - 30),
              generationIndex: target.generationIndex + 1,
              parentIds: [target.id],
              parentBrains: [target.brain]
            });
          }
          notes.push(`强制分裂：${target.name} 立即释放 3 个子代个体`);
        }
        break;
      }
      case 'inject-unverified-graph': {
        const graph = (payload.graph ?? payload) as DslRuleGraph;
        if (graph && Array.isArray(graph.nodes)) {
          const compile = compileRuleGraphToGene(graph, { name: graph.name || '未验证沙盒基因' });
          const seg = compile.blueprint?.dnaSegment || compile.result.dnaSequence || 'ATGGCCATGAA';
          const bp = compile.blueprint ?? programBlueprintFromSequence(graph.name || '未验证沙盒基因', '由沙盒未验证规则图直接注入的基因片段', seg, 'adaptive', 'custom', 'special');
          bp.origin = 'custom';
          bp.originZone = 'special';
          if (world.geneCatalog[bp.id]) bp.id = `${bp.id}_raw${world.tick}`;
          world.customGeneCards[bp.id] = bp;
          world.geneCatalog[bp.id] = { blueprint: bp, unlocked: true, timesInjected: 0, source: 'custom' };
          const targets = this.resolveTargets('selected');
          for (const t of targets) {
            injectBlueprintIntoTarget(world, t, bp, undefined, this.rng);
            this.reexpressAndRemodel(t);
          }
          notes.push(`沙盒绕过存活验证直接注入未验证规则图（originZone=special）：${bp.name}`);
        } else {
          notes.push('未提供有效的规则图 graph');
        }
        break;
      }
      case 'set-mutation-rate': {
        world.settings.environment.mutationMultiplier = clamp(num(['multiplier', 'rate', 'value'], 10), 0, 1000);
        notes.push(`突变倍率设为 ${world.settings.environment.mutationMultiplier}`);
        break;
      }
      default:
        notes.push(`已记录未分类沙盒调整 ${kind}，世界已被标记为沙盒修改`);
        break;
    }

    // Every raw sandbox tweak quarantines the local world into special zone metadata.
    world.settings.zoneMeta.sandboxModified = true;
    world.settings.zoneMeta.origin = 'sandbox';
    world.settings.zoneMeta.zone = 'special';
    return { success: true, kind, notes };
  }

  private handleEnvironmentPatch(patch: Partial<EnvironmentSettings>): EnvironmentSettings {
    const world = this.getState();
    const prevMode = world.settings.environment.learningMode;
    world.settings.environment = patchEnvironment(world.settings.environment, patch);
    const nextMode = world.settings.environment.learningMode;
    if (prevMode !== nextMode) {
      for (const org of world.organisms) {
        org.brain.config.mode = nextMode;
      }
    }
    return world.settings.environment;
  }

  private handleSavePreset(name: string, description: string, organismId?: string): OrganismPreset {
    const world = this.getState();
    const org = this.resolveSingleTarget(organismId);
    if (!org) throw new Error('没有可保存为预设的生物个体');
    const preset: OrganismPreset = {
      id: this.ids.next('preset'),
      name: name || org.name,
      description: description || `从个体 ${org.name} 保存的生命蓝图预设`,
      category: 'custom',
      organism: structuredOrJsonClone(org),
      builtIn: false,
      createdAt: new Date(world.tick * 1000).toISOString()
    };
    world.savedPresets.push(preset);
    if (world.savedPresets.length > 60) world.savedPresets.shift();
    return preset;
  }

  private handleSpawnPreset(presetId: string): Organism | null {
    const world = this.getState();
    const saved = world.savedPresets.find((p) => p.id === presetId);
    let genome: Genome | null = saved ? structuredOrJsonClone(saved.organism.genome) : null;
    let parentBrain: BrainSnapshot | undefined = saved ? saved.organism.brain : undefined;
    let label = saved?.name ?? presetId;

    if (!genome) {
      const builtIn = listStarterPresets().find((p) => p.id === presetId);
      if (builtIn) {
        genome = structuredOrJsonClone(builtIn.organism.genome);
        parentBrain = builtIn.organism.brain;
        label = builtIn.name;
      }
    }
    if (!genome) {
      genome = createStarterGenomeSafe(presetId, this.rng);
    }

    const lineage = makeLineageId(this.rng, 'lin');
    genome.lineageId = lineage;
    const expr = expressGenome(genome, makePresetEnvironment());
    const body = createInitialBody(expr, this.ids, 1);
    const x = world.settings.worldWidth * 0.5 + (this.rng.next() - 0.5) * 300;
    const y = world.settings.worldHeight * 0.5 + (this.rng.next() - 0.5) * 300;

    const org = this.instantiateOrganism(genome, {
      speciesId: Object.keys(world.species)[0]!,
      x,
      y,
      lineageId: lineage,
      name: label,
      expression: expr,
      body,
      parentBrains: parentBrain ? [parentBrain] : undefined
    });
    if (parentBrain) {
      // Preserve saved phenotype memory according to lamarckian blend.
      org.brain = createBrain(org.expression, world.settings.environment.learningMode, this.rng, {
        parentBrains: [parentBrain],
        lamarckianBlend: world.settings.environment.lamarckianRatio
      });
    }
    const speciesId = assignSpeciesOnBirth(world, genome, org.expression, org.body, {
      parentSpeciesIds: [org.speciesId],
      notableMutations: [],
      forceEvaluate: true
    }, this.rng);
    org.speciesId = speciesId;
    org.name = world.species[speciesId]?.commonName ?? label;
    this.instantiatePlaceExisting(org);
    world.selectedOrganismId = org.id;
    return org;
  }

  private instantiatePlaceExisting(org: Organism): void {
    const world = this.getState();
    const budget = Math.max(50, Math.round(world.targetDetailBudget));
    if (world.organisms.length < budget) {
      world.organisms.push(org);
      world.stats.births += 1;
    } else {
      addToBackgroundPool(world, org.genome, org.speciesId, org.lineageId, org.x, org.y, org.generationIndex, 0.7, 1, this.ids, this.poolCache);
      world.stats.births += 1;
    }
  }

  private handleSpawnImported(incoming: Organism): Organism {
    const world = this.getState();
    const org = structuredOrJsonClone(incoming);
    org.id = this.ids.next('org');
    org.alive = true;
    org.deathCause = null;
    org.y = clamp(Number.isFinite(org.y) ? org.y : world.settings.worldWidth * 0.5, 30, world.settings.worldWidth - 30);
    org.y = clamp(Number.isFinite(org.y) ? org.y : world.settings.worldHeight * 0.5, 30, world.settings.worldHeight - 30);
    org.vy = Number.isFinite(org.vy) ? org.vy : 0;
    org.vy = Number.isFinite(org.vy) ? org.vy : 0;
    org.health = clamp(Number.isFinite(org.health) ? org.health : 1, 0.1, 1);
    org.gametes = org.gametes ?? [];
    org.immuneMemory = org.immuneMemory ?? [];
    org.symbionts = org.symbionts ?? [];
    if (!org.expression || !org.body) {
      org.expression = expressGenome(org.genome, makePresetEnvironment());
      org.body = createInitialBody(org.expression, this.ids, 1);
      org.maxEnergy = computeMaxEnergy(org.expression, org.body, world.settings.environment.divisionEnergyCost);
      org.energy = org.maxEnergy * 0.75;
    }
    if (!org.brain || !org.brain.network) {
      org.brain = createBrain(org.expression, world.settings.environment.learningMode, this.rng);
    }
    org.brain.config.mode = world.settings.environment.learningMode;
    org.lastActionLabel = `外部导入个体（原 ID: ${incoming.id}）`;

    if (!world.species[org.speciesId]) {
      const oldId = incoming.speciesId;
      const rec = createRootSpecies(world, org.genome, org.expression, org.body, this.rng);
      if (oldId && !world.species[oldId]) {
        delete world.species[rec.id];
        const oldPhylo = world.phylogeny[rec.id];
        delete world.phylogeny[rec.id];
        rec.id = oldId;
        world.species[oldId] = rec;
        if (oldPhylo) {
          oldPhylo.speciesId = oldId;
          world.phylogeny[oldId] = oldPhylo;
        }
      }
      org.speciesId = rec.id;
    }

    world.settings.zoneMeta.externalImportCount += 1;
    world.settings.zoneMeta.origin = 'imported';
    this.instantiatePlaceExisting(org);
    updateSpeciesCensus(world);
    world.selectedOrganismId = org.id;
    return org;
  }
}

function clamp01Local(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function photoTOf(prey: Organism): number {
  return unitTrait(prey.expression, 'photosynthesis');
}

function lightHereForEnv(light: number, depthLayer: number): number {
  return clamp01Local(light * (1 - depthLayer * 0.28));
}

function symbiontChlBoostFromArray(symbionts: Organism['symbionts']): number {
  let sum = 0;
  for (const s of symbionts) if (s.kind === 'chloroplast') sum += s.count * s.efficiency * 14;
  return sum;
}

const SUMMARY_TRAITS: Array<['photosynthesis' | 'adhesion' | 'division' | 'motilityFlagella' | 'motilityMuscle' | 'lightSensitivity' | 'toxin' | 'armor' | 'differentiation' | 'bioluminescence' | 'growth' | 'memoryPlasticity', string]> = [
  ['photosynthesis', '光合'],
  ['adhesion', '黏附'],
  ['division', '分裂'],
  ['motilityFlagella', '鞭毛'],
  ['motilityMuscle', '肌肉'],
  ['lightSensitivity', '感光'],
  ['toxin', '毒素'],
  ['armor', '甲壳'],
  ['differentiation', '分化'],
  ['bioluminescence', '发光'],
  ['growth', '生长'],
  ['memoryPlasticity', '可塑性']
];

function snapshotTraits(expr: Organism['expression']): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, label] of SUMMARY_TRAITS) out[label] = unitTrait(expr, key);
  return out;
}

function diffTraitSnapshots(before: Record<string, number>, after: Record<string, number>): string {
  const diffs: Array<{ delta: number; text: string }> = [];
  for (const label of Object.keys(before)) {
    const b = before[label]!;
    const a = after[label]!;
    if (Math.abs(a - b) >= 0.008) {
      diffs.push({ delta: Math.abs(a - b), text: `${label} ${b.toFixed(2)}->${a.toFixed(2)}` });
    }
  }
  diffs.sort((a, b) => b.delta - a.delta);
  return diffs.slice(0, 4).map((d) => d.text).join('，');
}

// ---------------------------------------------------------------------------
// Demo world builders (natural/sandbox initial states with real genomes & bodies)
// ---------------------------------------------------------------------------

export function createDemoWorld(
  kind: 'differentiation' | 'crisis-multicellular' | 'hypermutation',
  rng: RandomSource = createCryptoRandom()
): WorldState {
  const engine = new SimulationEngine(rng);

  if (kind === 'differentiation') {
    const infos = listStarterGenomePresets();
    const colonial = infos.find((p) => /colony|adhes|cooperat/i.test(`${p.id} ${p.tags.join(' ')}`))?.id;
    const presetId = colonial || infos[0]?.id || 'eukaryote-generalist';
    const world = engine.start({
      presetId,
      templateId: 'sunlit-reef',
      zoneMode: 'normal',
      worldName: '多细胞分化演示：黏附集群的崛起'
    });

    // Genetically boost adhesion and differentiation on initial founders via real genome edits and a differentiation cassette.
    const baseGenome = structuredOrJsonClone(world.organisms[0]!.genome);
    let adhesiveGenome = applyMacroAdjustment(baseGenome, { kind: 'adhesion', delta: 0.85 }, rng).genome;
    adhesiveGenome = applyMacroAdjustment(adhesiveGenome, { kind: 'adhesion', delta: 0.75 }, rng).genome;
    adhesiveGenome = applyMacroAdjustment(adhesiveGenome, { kind: 'division', delta: 0.6 }, rng).genome;
    const diffBlueprint = createBlueprintFromInstructions({
      name: '形态发生信号梯度诱导盒',
      description: '诱导细胞位置依赖的细胞命运分化与感觉/肌肉谱系特化',
      instructions: [
        { opcode: GENE_OPCODES.DIFFERENTIATE, target: 0, operand: 0.85 },
        { opcode: GENE_OPCODES.ADD_TRAIT, target: T.differentiation, operand: 0.9 },
        { opcode: GENE_OPCODES.ADD_TRAIT, target: T.motilityMuscle, operand: 0.55 },
        { opcode: GENE_OPCODES.ADD_TRAIT, target: T.lightSensitivity, operand: 0.6 }
      ],
      rarity: 'adaptive',
      origin: 'natural',
      originZone: 'normal'
    });
    const firstChrId = adhesiveGenome.chromosomes[0]?.id;
    if (firstChrId) {
      adhesiveGenome = injectBlueprintIntoGenome(adhesiveGenome, diffBlueprint, firstChrId).genome;
    }

    // Replace most founders with adhesive lineage individuals placed in coastal clusters.
    world.organisms = [];
    const spId = Object.keys(world.species)[0]!;
    for (let i = 0; i < 24; i += 1) {
      const g = i < 18
        ? (i % 3 === 0 ? structuredOrJsonClone(adhesiveGenome) : mutateGenome(adhesiveGenome, { baseRate: 0.0008, uvIntensity: 0.05, radiationLevel: 0, chemicalMutagenLevel: 0, viralLoad: 0, generation: adhesiveGenome.generation + 1 }, rng).genome)
        : createStarterGenomeSafe(infos[i % infos.length]?.id ?? presetId, rng);
      engine.spawnGenomeForSetup(g, {
        speciesId: spId,
        x: 200 + (i % 6) * 360 + rng.next() * 60,
        y: 220 + Math.floor(i / 6) * 380 + rng.next() * 60,
        lineageId: g.lineageId || makeLineageId(rng, 'adh'),
        initialEnergyFraction: 0.85
      });
    }
    engine.stepTicks(1);
    // Run natural adhesive growth until differentiated multicellular bodies appear (bounded).
    let best: Organism | null = null;
    for (let round = 0; round < 30; round += 1) {
      engine.stepTicks(20);
      let found = 0;
      for (const o of world.organisms) {
        const kinds = new Set(o.body.cells.map((c) => c.kind)).size;
        if (o.body.cells.length >= 6 && kinds >= 2) found += 1;
        if (!best || o.body.cells.length * kinds > best.body.cells.length * new Set(best.body.cells.map((c) => c.kind)).size) {
          best = o;
        }
      }
      if (found >= 4 && best && best.body.cells.length >= 8) break;
    }
    if (best) {
      world.selectedOrganismId = best.id;
      world.activeLineageId = best.lineageId;
    }
    addMilestone(world, {
      kind: 'demo-differentiation-ready',
      title: '演示世界已就绪：黏附与分化涌现现场',
      detail: '初始细胞经基因组层面的黏附与分化通路改造后自然分裂增殖，已形成具有多种局部细胞表型的三维细胞团。',
      organismId: world.selectedOrganismId ?? undefined,
      rarity: 'rare'
    }, rng);
    updateSpeciesCensus(world);
    return world;
  }

  if (kind === 'crisis-multicellular') {
    const world = engine.start({
      presetId: 'eukaryote-generalist',
      templateId: 'sunlit-reef',
      zoneMode: 'normal',
      worldName: '多细胞危机：毒素阴影下的脆弱躯体'
    });

    const baseGenome = structuredOrJsonClone(world.organisms[0]!.genome);
    let colonial = applyMacroAdjustment(baseGenome, { kind: 'adhesion', delta: 0.85 }, rng).genome;
    colonial = applyMacroAdjustment(colonial, { kind: 'adhesion', delta: 0.65 }, rng).genome;
    colonial = applyMacroAdjustment(colonial, { kind: 'size', delta: 0.5 }, rng).genome;

    // Half of founders carry detoy/antitoxin resistance alleles for viable genetic diversity.
    const resistant = applyMacroAdjustment(colonial, { kind: 'defense', delta: 0.65 }, rng).genome;

    world.organisms = [];
    const spId = Object.keys(world.species)[0]!;
    for (let i = 0; i < 26; i += 1) {
      const src = i % 2 === 0 ? resistant : colonial;
      const g = structuredOrJsonClone(src);
      engine.spawnGenomeForSetup(g, {
        speciesId: spId,
        x: 200 + (i % 7) * 320,
        y: 200 + Math.floor(i / 7) * 360,
        initialCells: 4,
        lineageId: i % 2 === 0 ? 'lin_tolerant' : 'lin_fragile',
        initialEnergyFraction: 0.85
      });
    }

    // Grow bodies under normal light before triggering toxin catastrophe.
    engine.stepTicks(120);
    engine.execute({ type: 'disaster', kind: 'toxin-bloom' });
    engine.execute({ type: 'environment', patch: { toxinBackground: 0.34 } });
    engine.stepTicks(35);

    // Ensure the selected organism is a stressed multicellular survivor.
    const stressed = world.organisms
      .filter((o) => o.body.cells.length >= 3)
      .sort((a, b) => (a.health - b.health))[0] ?? world.organisms[0] ?? null;
    if (stressed) {
      world.selectedOrganismId = stressed.id;
      world.activeLineageId = stressed.lineageId;
    }
    addMilestone(world, {
      kind: 'demo-crisis-ready',
      title: '危机演示现场：多细胞躯体的生死筛选',
      detail: '毒素背景升高后，缺乏解毒与抗毒等位基因的脆弱多细胞体健康受损，而携带抗性变异的谱系展现出存活优势。',
      organismId: world.selectedOrganismId ?? undefined,
      rarity: 'epic'
    }, rng);
    updateSpeciesCensus(world);
    return world;
  }

  // hypermutation
  const infos = listStarterGenomePresets();
  const world = engine.start({
    presetId: infos[0]?.id || 'eukaryote-generalist',
    templateId: 'primordial-soup',
    zoneMode: 'normal',
    worldName: '超突变熔炉：多重谱系爆发分化'
  });
  engine.execute({
    type: 'environment',
    patch: { mutationMultiplier: 16, uvIntensity: 0.48, toxinBackground: 0.08, lamarckianRatio: 0.45, learningMode: 'hybrid' }
  });

  // Seed multiple distinct genetic lineages into the hypermutating environment.
  const W = world.settings.worldWidth;
  const H = world.settings.worldHeight;
  for (let i = 0; i < Math.min(4, Math.max(2, infos.length)); i += 1) {
    const g = createStarterGenomeSafe(infos[i]?.id ?? 'eukaryote-generalist', rng, `lin_hyper_${i}`);
    engine.spawnGenomeForSetup(g, {
      speciesId: Object.keys(world.species)[i % Object.keys(world.species).length],
      x: W * (0.2 + 0.2 * i),
      y: H * (0.3 + 0.1 * (i % 2)),
      lineageId: `lin_hyper_${i}`
    });
  }
  engine.stepTicks(200);
  // Keep strong ongoing mutation pressure at an instructive level.
  engine.execute({ type: 'environment', patch: { mutationMultiplier: 10 } });
  addMilestone(world, {
    kind: 'demo-hypermutation-ready',
    title: '超突变环境演示：谱系快速辐射中',
    detail: '原始热汤紫外与化学诱变增强，基因组突变与表观遗传重组加速，多个谱系在突变压力下迅速分化。',
    rarity: 'rare'
  }, rng);
  updateSpeciesCensus(world);
  return world;
}
