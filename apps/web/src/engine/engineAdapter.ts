import * as Sim from '@biology/sim';
import * as Genetics from '@biology/genetics';
import {
  createCryptoRandom,
  evaluateRuleGraph,
  secureRandomFloat,
  TRAIT_NAMES,
  type GeneCardBlueprint,
  type Organism,
  type OrganismPreset,
  type RandomSource,
  type SpeciesRecord,
  type WorldState
} from '@biology/shared';
import { expressGenome, editBaseSequence, editEpigeneticMark, applyMacroAdjustment as geneticsMacroAdjust, injectBlueprintIntoGenome, compileRuleGraphToGene, createBuiltinGeneLibrary } from '@biology/genetics';
import type { DemoWorldKind, SimulationStartConfig, WorldCommandPayload } from './protocol';
import { buildRenderSnapshot } from './renderSnapshot';
import type { WorldRenderSnapshot } from '@biology/shared';

type AnyRecord = Record<string, any>;

const simMod = Sim as unknown as AnyRecord;
const genMod = Genetics as unknown as AnyRecord;

function cloneDeep<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

function isWorldLike(value: unknown): value is WorldState {
  return Boolean(
    value &&
    typeof value === 'object' &&
    Array.isArray((value as WorldState).organisms) &&
    (value as WorldState).settings &&
    typeof (value as WorldState).tick === 'number'
  );
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${secureRandomFloat().toString(36).slice(2, 8)}`;
}

export function normalizeWorldDefaults(world: WorldState): WorldState {
  const w = world as unknown as AnyRecord;
  w.organisms = Array.isArray(w.organisms) ? w.organisms : [];
  w.backgroundPools = Array.isArray(w.backgroundPools) ? w.backgroundPools : [];
  w.ecology = Array.isArray(w.ecology) ? w.ecology : [];
  w.biomes = Array.isArray(w.biomes) ? w.biomes : [];
  w.species = w.species && typeof w.species === 'object' ? w.species : {};
  w.phylogeny = w.phylogeny && typeof w.phylogeny === 'object' ? w.phylogeny : {};
  w.milestones = Array.isArray(w.milestones) ? w.milestones : [];
  w.viruses = Array.isArray(w.viruses) ? w.viruses : [];
  w.gameteBank = Array.isArray(w.gameteBank) ? w.gameteBank : [];
  w.embryoCultures = Array.isArray(w.embryoCultures) ? w.embryoCultures : [];
  w.geneCatalog = w.geneCatalog && typeof w.geneCatalog === 'object' ? w.geneCatalog : {};
  w.customGeneCards = w.customGeneCards && typeof w.customGeneCards === 'object' ? w.customGeneCards : {};
  w.savedPresets = Array.isArray(w.savedPresets) ? w.savedPresets : [];
  w.resources = w.resources && typeof w.resources === 'object'
    ? { evolutionEnergy: 1200, targetedCurrency: 12, totalDraws: 0, totalFinalizations: 0, lastLuckHint: '', ...w.resources }
    : { evolutionEnergy: 1200, targetedCurrency: 12, totalDraws: 0, totalFinalizations: 0, lastLuckHint: '' };
  w.stats = w.stats && typeof w.stats === 'object'
    ? w.stats
    : {
        births: 0,
        deaths: 0,
        mutations: 0,
        speciations: 0,
        extinctions: 0,
        firstMulticellularTick: null,
        endosymbiosisCount: 0,
        hgtEvents: 0,
        cancerCases: 0
      };
  w.tick = Number.isFinite(w.tick) ? w.tick : 0;
  w.simTimeSeconds = Number.isFinite(w.simTimeSeconds) ? w.simTimeSeconds : 0;
  w.geologicalYears = Number.isFinite(w.geologicalYears) ? w.geologicalYears : 0;
  w.generationIndex = Number.isFinite(w.generationIndex) ? w.generationIndex : 0;
  if (typeof w.paused !== 'boolean') w.paused = false;
  if (!Number.isFinite(w.speedMultiplier) || w.speedMultiplier <= 0) w.speedMultiplier = 1;
  if (!Number.isFinite(w.formatVersion)) w.formatVersion = 1;
  if (typeof w.id !== 'string' || !w.id) w.id = makeId('world');
  if (typeof w.name !== 'string' || !w.name) w.name = '未命名生态缸';

  if (!w.settings || typeof w.settings !== 'object') {
    throw new Error('世界状态缺少 settings 配置，无法载入模拟引擎');
  }
  const s = w.settings as AnyRecord;
  if (!s.zoneMeta || typeof s.zoneMeta !== 'object') {
    s.zoneMeta = {
      zone: 'normal',
      origin: 'native',
      externalImportCount: 0,
      sandboxModified: false,
      strictQuarantineLocked: false
    };
  } else {
    s.zoneMeta = {
      zone: s.zoneMeta.zone === 'special' ? 'special' : 'normal',
      origin: ['native', 'imported', 'sandbox'].includes(s.zoneMeta.origin) ? s.zoneMeta.origin : 'native',
      externalImportCount: Number(s.zoneMeta.externalImportCount ?? 0) || 0,
      sandboxModified: Boolean(s.zoneMeta.sandboxModified),
      strictQuarantineLocked: Boolean(s.zoneMeta.strictQuarantineLocked)
    };
  }
  if (typeof s.worldWidth !== 'number' || s.worldWidth <= 0) s.worldWidth = 1200;
  if (typeof s.worldHeight !== 'number' || s.worldHeight <= 0) s.worldHeight = 1200;
  if (typeof w.worldHeight !== 'number') w.worldHeight = s.worldHeight;
  if (typeof w.worldWidth !== 'number') w.worldWidth = s.worldWidth;
  return world;
}

function markExternalImport(world: WorldState, sandbox = false): void {
  const zm = world.settings.zoneMeta;
  zm.externalImportCount = (zm.externalImportCount ?? 0) + 1;
  if (sandbox) {
    zm.sandboxModified = true;
    zm.origin = 'sandbox';
  } else if (zm.origin === 'native') {
    zm.origin = 'imported';
  }
}

function ensureSpeciesRecord(world: WorldState, org: Organism): void {
  const existingRec = world.species[org.speciesId];
  if (existingRec) {
    existingRec.extantCount = (existingRec.extantCount ?? 0) + 1;
    return;
  }
  const hue = Math.floor(secureRandomFloat() * 360);
  const rec: SpeciesRecord = {
    id: org.speciesId || `sp_imp_${secureRandomFloat().toString(36).slice(2, 8)}`,
    scientificName: `Species incognita ${Math.floor(secureRandomFloat() * 900 + 100)}`,
    commonName: org.name || '导入生命物种',
    parentSpeciesId: null,
    originGeneration: org.generationIndex ?? 0,
    extinctionGeneration: null,
    extantCount: 1,
    peakPopulation: 1,
    chromosomeCount: org.genome?.chromosomes?.length ?? 1,
    meanPloidy: 2,
    representativeGenome: cloneDeep(org.genome),
    meanMorphology: {
      length: Math.max(1, Math.cbrt(org.body?.estimatedVolume || 1)),
      appendages: org.body?.appendageCount ?? 0,
      flagella: org.body?.flagellaCount ?? 0,
      multicellularityIndex: Math.cbrt(Math.max(1, org.body?.cells?.length ?? 1)) - 1
    },
    traitsSummary: {},
    reproductiveIsolationFromParent: false,
    colorHue: hue,
    milestoneTags: []
  };
  world.species[rec.id] = rec;
  org.speciesId = rec.id;
}

function insertOrganismDirect(world: WorldState, source: Organism, newId = true): Organism {
  const org = cloneDeep(source);
  const existingIds = new Set(world.organisms.map((o) => o.id));
  if (newId || existingIds.has(org.id)) org.id = makeId('org');
  const width = world.settings.worldWidth || 1200;
  const height = world.settings.worldHeight || 1200;
  const jitter = Math.min(width, height) * 0.03;
  org.x = Math.max(0, Math.min(width, (org.x || width / 2) + (secureRandomFloat() - 0.5) * jitter));
  org.y = Math.max(0, Math.min(height, (org.y || height / 2) + (secureRandomFloat() - 0.5) * jitter));
  org.alive = true;
  org.deathCause = null;
  ensureSpeciesRecord(world, org);
  world.organisms.push(org);
  return org;
}

function targetOrganismsFor(world: WorldState, targetIds: string[] | 'selected' | 'species' | 'all'): Organism[] {
  if (Array.isArray(targetIds)) {
    const ids = new Set(targetIds);
    return world.organisms.filter((o) => ids.has(o.id));
  }
  if (targetIds === 'all') return world.organisms.filter((o) => o.alive !== false);
  const selected =
    world.organisms.find((o) => o.id === world.selectedOrganismId) ??
    world.organisms.find((o) => o.alive !== false) ??
    world.organisms[0];
  if (!selected) return [];
  if (targetIds === 'species') {
    return world.organisms.filter((o) => o.speciesId === selected.speciesId && o.alive !== false);
  }
  return [selected];
}

function refreshOrganismExpression(world: WorldState, org: Organism): void {
  if (typeof expressGenome !== 'function') return;
  try {
    const env = world.settings.environment;
    org.expression = expressGenome(org.genome, {
      nutrientLevel: env?.nutrientRichness ?? 0.6,
      lightLevel: env?.lightLevel ?? 0.5,
      temperature: env?.temperatureBase ?? 26,
      toxinLevel: env?.toxinBackground ?? 0.05
    });
  } catch {
    // Keep prior expression when expression environment is incomplete.
  }
}

function findFn(obj: AnyRecord | null, names: string[]): ((...args: any[]) => any) | null {
  if (!obj) return null;
  for (const name of names) {
    if (typeof obj[name] === 'function') return (obj[name] as (...args: any[]) => any).bind(obj);
  }
  return null;
}

export class SimulationEngineHost {
  private engine: AnyRecord | null = null;
  private readonly rng: RandomSource = createCryptoRandom();
  private worldMirror: WorldState | null = null;

  private createEngineInstance(): AnyRecord {
    const Ctor = simMod.SimulationEngine;
    if (!Ctor) throw new Error('@biology/sim 未导出 SimulationEngine');
    const attempts: Array<() => AnyRecord> = [
      () => new Ctor(this.rng),
      () => new Ctor(),
      () => new Ctor({ rng: this.rng })
    ];
    let lastErr: unknown;
    for (const make of attempts) {
      try {
        const instance = make();
        if (instance && typeof instance === 'object') return instance;
      } catch (err) {
        lastErr = err;
      }
    }
    throw new Error(`无法实例化 SimulationEngine：${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
  }

  private extractEngineWorld(): WorldState | null {
    const engine = this.engine;
    if (!engine) return null;
    for (const fnName of ['getWorld', 'getState', 'getSnapshot', 'worldSnapshot', 'exportWorld']) {
      const fn = typeof engine[fnName] === 'function' ? engine[fnName].bind(engine) : null;
      if (!fn) continue;
      try {
        const val = fn();
        if (isWorldLike(val)) return val;
        if (val && isWorldLike(val.world)) return val.world;
      } catch {
        // Try next accessor.
      }
    }
    const candidates = [engine.world, engine.state, engine.worldState, engine.currentWorld, engine.world?.world, engine.state?.world];
    for (const c of candidates) {
      if (isWorldLike(c)) return c;
    }
    return null;
  }

  getWorld(): WorldState {
    const live = this.extractEngineWorld();
    if (live) {
      normalizeWorldDefaults(live);
      this.worldMirror = live;
      return live;
    }
    if (this.worldMirror) return normalizeWorldDefaults(this.worldMirror);
    throw new Error('模拟引擎中尚未存在世界，请先创建或载入世界');
  }

  hasWorld(): boolean {
    try {
      return Boolean(this.extractEngineWorld() ?? this.worldMirror);
    } catch {
      return false;
    }
  }

  async start(config: SimulationStartConfig): Promise<WorldState> {
    this.engine = this.createEngineInstance();
    this.worldMirror = null;
    const errors: string[] = [];

    const instanceMethods = ['start', 'startWorld', 'createWorld', 'initializeWorld', 'initWorld', 'newWorld', 'resetWorld'];
    const variants: any[][] = [
      [config],
      [config, this.rng],
      [{ ...config, rng: this.rng }],
      [config.presetId, config.templateId, config.zoneMode, config.worldName]
    ];

    for (const name of instanceMethods) {
      const fn = findFn(this.engine, [name]);
      if (!fn) continue;
      for (const args of variants) {
        try {
          const out = fn(...args);
          if (out && typeof out.then === 'function') await out;
          const w = this.getWorld();
          return normalizeWorldDefaults(w);
        } catch (err) {
          errors.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    const staticStart = findFn(simMod, ['createWorld', 'startWorld', 'createSimulation', 'startSimulation']) ??
      findFn(simMod.SimulationEngine ?? null, ['create', 'start', 'fromConfig']);
    if (staticStart) {
      for (const args of variants) {
        try {
          const out = staticStart(...args);
          const resolved = out && typeof out.then === 'function' ? await out : out;
          if (isWorldLike(resolved)) {
            await this.loadWorld(resolved);
            return this.getWorld();
          }
          if (resolved && typeof resolved === 'object') {
            this.engine = resolved as AnyRecord;
            const w = this.getWorld();
            return normalizeWorldDefaults(w);
          }
        } catch (err) {
          errors.push(`static: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    throw new Error(`启动世界失败：${errors.slice(0, 2).join('；') || '模拟引擎未提供 start 方法'}`);
  }

  async loadWorld(input: WorldState): Promise<WorldState> {
    const clone = normalizeWorldDefaults(cloneDeep(input));
    this.engine = this.createEngineInstance();
    this.worldMirror = null;
    const errors: string[] = [];

    const loaderNames = ['loadWorld', 'loadState', 'restoreWorld', 'restore', 'deserialize', 'importWorld', 'setWorld', 'setState', 'load'];
    for (const name of loaderNames) {
      const fn = findFn(this.engine, [name]);
      if (!fn) continue;
      try {
        const out = fn(clone);
        const resolved = out && typeof out.then === 'function' ? await out : out;
        if (resolved && typeof resolved === 'object' && !isWorldLike(resolved) && isWorldLike(this.extractEngineWorldFrom(resolved))) {
          this.engine = resolved;
        }
        const w = this.extractEngineWorld() ?? clone;
        this.worldMirror = normalizeWorldDefaults(w);
        return this.getWorld();
      } catch (err) {
        errors.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const staticLoad = findFn(simMod.SimulationEngine ?? null, ['fromState', 'fromWorld', 'deserialize', 'load', 'fromSnapshot']);
    if (staticLoad) {
      try {
        const out = staticLoad(clone, this.rng);
        const resolved = out && typeof out.then === 'function' ? await out : out;
        if (resolved && typeof resolved === 'object' && this.extractEngineWorldFrom(resolved)) {
          this.engine = resolved;
          this.worldMirror = normalizeWorldDefaults(clone);
          return this.getWorld();
        }
      } catch (err) {
        errors.push(`static: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const targetEngine = this.engine;
    if (!targetEngine) throw new Error('无法实例化模拟引擎以载入世界');
    targetEngine.world = clone;
    if ('state' in targetEngine && targetEngine.state && typeof targetEngine.state === 'object') {
      targetEngine.state = clone;
    }
    this.worldMirror = clone;
    return clone;
  }

  private extractEngineWorldFrom(obj: AnyRecord): WorldState | null {
    if (isWorldLike(obj)) return obj;
    for (const key of ['world', 'state', 'worldState']) {
      if (isWorldLike(obj[key])) return obj[key];
    }
    return null;
  }

  async loadDemo(kind: DemoWorldKind): Promise<WorldState> {
    const fn = findFn(simMod, ['createDemoWorld']);
    const engineFn = findFn(this.engine, ['loadDemoWorld', 'loadDemo', 'startDemo']);
    if (engineFn) {
      try {
        const out = await engineFn(kind);
        if (isWorldLike(out)) {
          await this.loadWorld(out);
          return this.getWorld();
        }
        if (this.extractEngineWorld()) return this.getWorld();
      } catch {
        // Fall through to createDemoWorld export.
      }
    }
    if (fn) {
      const variants = [[kind, this.rng], [kind], [{ kind, preset: kind }, this.rng]];
      for (const args of variants) {
        try {
          const out = fn(...args);
          const resolved = out && typeof out.then === 'function' ? await out : out;
          if (isWorldLike(resolved)) {
            await this.loadWorld(resolved);
            return this.getWorld();
          }
          if (resolved && typeof resolved === 'object' && this.extractEngineWorldFrom(resolved)) {
            this.engine = resolved;
            return this.getWorld();
          }
        } catch {
          // Try next signature.
        }
      }
    }
    throw new Error(`无法载入演示世界「${kind}」：模拟引擎未提供 createDemoWorld 支持`);
  }

  pause(paused: boolean): void {
    const engine = this.engine;
    const fn = findFn(engine, [paused ? 'pause' : 'resume', 'setPaused']);
    try {
      if (fn) fn(paused);
    } catch {
      // World flag below remains authoritative for the worker loop.
    }
    if (engine) {
      try {
        const w = this.extractEngineWorld();
        if (w) w.paused = paused;
        if (typeof engine.paused === 'boolean') engine.paused = paused;
      } catch {
        // Ignore accessor side effects.
      }
    }
    if (this.worldMirror) this.worldMirror.paused = paused;
  }

  setSpeed(speed: number): void {
    const safe = Math.max(0.05, Math.min(100, Number.isFinite(speed) ? speed : 1));
    const fn = findFn(this.engine, ['setSpeed', 'setSpeedMultiplier']);
    try {
      if (fn) fn(safe);
    } catch {
      // Fallback below.
    }
    if (this.engine && typeof this.engine.speedMultiplier === 'number') this.engine.speedMultiplier = safe;
    try {
      this.getWorld().speedMultiplier = safe;
    } catch {
      // Ignore when world absent.
    }
  }

  stepSync(ticks: number): WorldState {
    const count = Math.max(1, Math.min(500, Math.floor(ticks)));
    const engine = this.engine;
    if (!engine) throw new Error('引擎尚未初始化');

    const stepTicksFn = findFn(engine, ['stepTicks', 'advanceTicks']);
    if (stepTicksFn) {
      try {
        const out = stepTicksFn(count);
        if (!out || typeof out.then !== 'function') {
          return this.getWorld();
        }
      } catch {
        // Try per-step methods below.
      }
    }

    const single = findFn(engine, ['step', 'tickOnce', 'stepTick', 'advanceOneTick', 'tick', 'advance']);
    if (!single) throw new Error('模拟引擎未提供单步推进方法（step/tick）');
    for (let i = 0; i < count; i += 1) single();
    const w = this.getWorld();
    return w;
  }

  async stepTicks(ticks: number): Promise<WorldState> {
    const count = Math.max(1, Math.min(100_000, Math.floor(ticks)));
    const engine = this.engine;
    if (!engine) throw new Error('引擎尚未初始化');

    const stepTicksFn = findFn(engine, ['stepTicks', 'advanceTicks']);
    if (stepTicksFn) {
      try {
        await stepTicksFn(count);
        const w = this.getWorld();
        return w;
      } catch {
        // Loop step below.
      }
    }

    for (let done = 0; done < count; done += 200) {
      const batch = Math.min(200, count - done);
      this.stepSync(batch);
      if (count > 500) await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    return this.getWorld();
  }

  async advanceGenerations(generations: number): Promise<{ completedGenerations: number; summary: string }> {
    const targetCount = Math.max(1, Math.min(1000, Math.floor(generations)));
    const startWorld = this.getWorld();
    const startGen = startWorld.generationIndex ?? 0;
    const startTick = startWorld.tick ?? 0;

    const direct = findFn(this.engine, ['advanceGenerations', 'fastForwardGenerations', 'runGenerations']);
    if (direct) {
      try {
        const out = await direct(targetCount);
        const w = this.getWorld();
        if (out && typeof out === 'object') {
          const completed = Number(out.completedGenerations ?? out.generationsCompleted ?? out.completed ?? w.generationIndex - startGen);
          const summary = typeof out.summary === 'string' ? out.summary : `已快进 ${completed} 代，当前第 ${w.generationIndex} 代`;
          return { completedGenerations: Math.max(0, Math.round(completed)), summary };
        }
        if (typeof out === 'number') {
          return { completedGenerations: out, summary: `已完成 ${out} 代快进，当前第 ${w.generationIndex} 代` };
        }
        return {
          completedGenerations: Math.max(0, w.generationIndex - startGen),
          summary: `已完成 ${targetCount} 代快进，当前第 ${w.generationIndex} 代（物种 ${Object.keys(w.species).length}）`
        };
      } catch {
        // Manual tick loop below.
      }
    }

    const maxTicks = Math.max(2000, targetCount * 5000);
    let stepped = 0;
    while (stepped < maxTicks) {
      const w = this.getWorld();
      if ((w.generationIndex ?? 0) - startGen >= targetCount) break;
      this.stepSync(50);
      stepped += 50;
      if (stepped % 250 === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    }
    const w = this.getWorld();
    const completed = Math.max(0, (w.generationIndex ?? 0) - startGen);
    const note = completed < targetCount ? `（达到快进安全步数上限，已推进 ${w.tick - startTick} 刻度）` : '';
    return {
      completedGenerations: completed,
      summary: `已快进 ${completed}/${targetCount} 代，当前第 ${w.generationIndex} 代、现存物种 ${Object.keys(w.species ?? {}).length} 个 ${note}`.trim()
    };
  }

  getRenderSnapshot(): WorldRenderSnapshot {
    const fn = findFn(this.engine, ['getRenderSnapshot']);
    if (fn) {
      try {
        const out = fn();
        if (out && Array.isArray(out.organisms) && out.ecologyStats) return out as WorldRenderSnapshot;
      } catch {
        // Fallback to pure builder below.
      }
    }
    return buildRenderSnapshot(this.getWorld());
  }

  private ensureSingleTraitRecompute(world: WorldState, org: Organism): void {
    refreshOrganismExpression(world, org);
  }

  async executeCommand(cmd: WorldCommandPayload): Promise<unknown> {
    switch (cmd.type) {
      case 'pause':
        this.pause(cmd.paused);
        return { paused: cmd.paused };
      case 'set-speed':
        this.setSpeed(cmd.speed);
        return { speedMultiplier: this.getWorld().speedMultiplier };
      case 'step-ticks':
        return this.stepTicks(cmd.ticks);
      case 'advance-generations':
        return this.advanceGenerations(cmd.generations);
      case 'select-organism': {
        const w = this.getWorld();
        const found = cmd.id ? (w.organisms.find((o) => o.id === cmd.id) ?? null) : null;
        w.selectedOrganismId = found ? found.id : null;
        if (found) w.activeLineageId = found.lineageId;
        const fn = findFn(this.engine, ['selectOrganism', 'setSelectedOrganism']);
        if (fn) {
          try {
            fn(cmd.id);
          } catch {
            // Direct field assignment above suffices.
          }
        }
        return { selectedOrganismId: cmd.id };
      }
      default:
        break;
    }

    // Pure local state commands that must never depend on optional engine helpers.
    switch (cmd.type) {
      case 'unlock-blueprint':
        return this.applyUnlockBlueprint(cmd.blueprint, cmd.source ?? (cmd.blueprint.origin === 'market' ? 'market' : 'custom'));
      case 'mark-provenance':
        return this.applyMarkProvenance(cmd);
      case 'merge-world':
        return this.applyMergeWorld(cmd.importedWorld);
      case 'merge-backup-meta':
        return this.applyMergeBackupMeta(cmd);
      case 'replace-organism-genome':
        return this.applyReplaceOrganismGenome(cmd.organismId, cmd.sourceOrganism);
      default:
        break;
    }

    const world = this.getWorld();
    const generic = findFn(this.engine, ['executeCommand', 'applyCommand', 'handleCommand', 'dispatchCommand', 'dispatch', 'runCommand', 'execute', 'command']);
    let genericError: unknown = null;
    if (generic) {
      try {
        const out = await generic(cmd);
        // Verify critical side effects before trusting an engine that might ignore unknown commands.
        if (cmd.type === 'draw-gacha') {
          if (Array.isArray(out) || (out && typeof out === 'object' && (Array.isArray(out.draws) || Array.isArray(out.results)))) {
            return Array.isArray(out) ? out : (out.draws ?? out.results);
          }
        } else if (cmd.type === 'spawn-imported-organism' || cmd.type === 'spawn-preset') {
          // Engine may handle spawn itself; if world organism count changed or returned organism, accept.
          if (isOrganismLikeSimple(out)) return out;
          if (out === undefined || out === null || typeof out !== 'object' || 'id' in (out as AnyRecord)) {
            return out ?? { ok: true };
          }
        }
        return out;
      } catch (err) {
        genericError = err;
      }
    }

    try {
      const specific = await this.runSpecificOrFallback(cmd, world);
      if (specific !== undefined) return specific;
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const prefix = genericError ? `（引擎通用命令接口亦报错：${genericError instanceof Error ? genericError.message : String(genericError)}）` : '';
      throw new Error(`执行操作「${cmd.type}」失败：${message}${prefix}`);
    }
  }

  private applyUnlockBlueprint(blueprint: GeneCardBlueprint, source: OrganismPreset['category'] | 'starter' | 'natural' | 'gacha' | 'market' | 'custom' = 'custom'): unknown {
    const w = this.getWorld();
    const normalizedBp: GeneCardBlueprint =
      blueprint.origin === 'market'
        ? { ...blueprint, origin: 'market', originZone: 'normal' }
        : blueprint;
    const prev = w.geneCatalog[normalizedBp.id];
    w.geneCatalog[normalizedBp.id] = {
      blueprint: normalizedBp,
      unlocked: true,
      timesInjected: prev?.timesInjected ?? 0,
      source: source === 'market' || source === 'gacha' || source === 'natural' || source === 'starter' ? source : prev?.source ?? (normalizedBp.origin === 'custom' ? 'custom' : 'gacha')
    };
    if (normalizedBp.origin === 'custom') w.customGeneCards[normalizedBp.id] = normalizedBp;
    return { blueprint: normalizedBp };
  }

  private applyMarkProvenance(cmd: Extract<WorldCommandPayload, { type: 'mark-provenance' }>): unknown {
    const zm = this.getWorld().settings.zoneMeta;
    if (cmd.zone !== undefined) zm.zone = cmd.zone;
    if (cmd.origin !== undefined) zm.origin = cmd.origin;
    if (cmd.sandboxModified !== undefined) zm.sandboxModified = cmd.sandboxModified;
    if (cmd.externalImportIncrement) zm.externalImportCount = (zm.externalImportCount ?? 0) + cmd.externalImportIncrement;
    return { ...zm };
  }

  private applyMergeBackupMeta(cmd: Extract<WorldCommandPayload, { type: 'merge-backup-meta' }>): unknown {
    const w = this.getWorld();
    const rawCards = cmd.customGeneCards
      ? Array.isArray(cmd.customGeneCards)
        ? cmd.customGeneCards
        : Object.values(cmd.customGeneCards)
      : [];
    let mergedBlueprints = 0;
    for (const bp of rawCards) {
      if (!bp || typeof bp.id !== 'string') continue;
      w.customGeneCards[bp.id] = bp;
      const prev = w.geneCatalog[bp.id];
      w.geneCatalog[bp.id] = {
        blueprint: bp,
        unlocked: true,
        timesInjected: prev?.timesInjected ?? 0,
        source: prev?.source ?? (bp.origin === 'market' ? 'market' : bp.origin === 'natural' ? 'natural' : 'custom')
      };
      mergedBlueprints += 1;
    }
    let mergedPresets = 0;
    for (const preset of cmd.savedPresets ?? []) {
      if (!preset || typeof preset.id !== 'string') continue;
      if (!w.savedPresets.some((p) => p.id === preset.id)) {
        w.savedPresets.push(cloneDeep(preset));
        mergedPresets += 1;
      }
    }
    let mergedMilestones = 0;
    for (const m of cmd.milestones ?? []) {
      if (!m || typeof m.id !== 'string') continue;
      if (!w.milestones.some((existing) => existing.id === m.id)) {
        w.milestones.push(cloneDeep(m));
        mergedMilestones += 1;
      }
    }
    w.milestones.sort((a, b) => (a.tick ?? 0) - (b.tick ?? 0));
    markExternalImport(w);
    return { mergedBlueprints, mergedPresets, mergedMilestones };
  }

  private applyMergeWorld(imported: WorldState): unknown {
    const w = this.getWorld();
    if (!isWorldLike(imported)) throw new Error('待合并的外部世界数据无效');

    let mergedBlueprints = 0;
    for (const bp of Object.values(imported.customGeneCards ?? {})) {
      if (!w.customGeneCards[bp.id]) {
        w.customGeneCards[bp.id] = cloneDeep(bp);
        mergedBlueprints += 1;
      }
    }
    for (const entry of Object.values(imported.geneCatalog ?? {})) {
      if (!entry?.blueprint || !w.geneCatalog[entry.blueprint.id]) {
        w.geneCatalog[entry.blueprint.id] = cloneDeep(entry);
        mergedBlueprints += 1;
      }
    }

    const speciesIdMap = new Map<string, string>();
    let mergedSpecies = 0;
    for (const sp of Object.values(imported.species ?? {})) {
      let targetSpeciesId = sp.id;
      const existingSlot = w.species[targetSpeciesId];
      if (existingSlot) {
        // Reuse species slot if it represents the same lineage root; otherwise create a distinct imported species slot.
        if (existingSlot.representativeGenome?.lineageId !== sp.representativeGenome?.lineageId) {
          targetSpeciesId = `${sp.id}~imp`;
          let counter = 1;
          while (w.species[targetSpeciesId]) {
            targetSpeciesId = `${sp.id}~imp${++counter}`;
          }
        }
      }
      speciesIdMap.set(sp.id, targetSpeciesId);
      if (!w.species[targetSpeciesId]) {
        const copy = cloneDeep(sp);
        copy.id = targetSpeciesId;
        copy.extantCount = 0;
        w.species[targetSpeciesId] = copy;
        mergedSpecies += 1;
      }
    }

    const maxToAdd = Math.max(0, 1000 - w.organisms.length);
    const aliveFirst = [...imported.organisms].sort((a, b) => Number(b.alive !== false) - Number(a.alive !== false));
    const toInsert = aliveFirst.slice(0, maxToAdd);
    const width = w.settings.worldWidth || 1200;
    const height = w.settings.worldHeight || 1200;
    for (const org of toInsert) {
      const copy = cloneDeep(org);
      copy.speciesId = speciesIdMap.get(org.speciesId) ?? org.speciesId;
      if (!w.species[copy.speciesId]) {
        copy.speciesId = makeId('sp_imp');
      }
      const inserted = insertOrganismDirect(w, copy, true);
      inserted.x = Math.max(0, Math.min(width, org.x * 0.7 + width * 0.15));
      inserted.y = Math.max(0, Math.min(height, org.y * 0.7 + height * 0.15));
      const insertedSpecies = w.species[inserted.speciesId];
      if (insertedSpecies) {
        insertedSpecies.extantCount = (insertedSpecies.extantCount ?? 0) + 1;
      }
    }

    for (const preset of imported.savedPresets ?? []) {
      if (!w.savedPresets.some((p) => p.id === preset.id)) w.savedPresets.push(cloneDeep(preset));
    }
    markExternalImport(w);
    return {
      mergedOrganisms: toInsert.length,
      skippedOrganisms: Math.max(0, imported.organisms.length - toInsert.length),
      mergedSpecies,
      mergedBlueprints
    };
  }

  private applyReplaceOrganismGenome(organismId: string, sourceOrganism: Organism): unknown {
    const w = this.getWorld();
    const target =
      w.organisms.find((o) => o.id === organismId) ??
      w.organisms.find((o) => o.id === w.selectedOrganismId) ??
      null;
    if (!target) {
      const spawned = insertOrganismDirect(w, sourceOrganism, true);
      markExternalImport(w);
      return { notes: ['当前没有可替换的目标生物，已将导入生物作为新个体加入世界'], organism: spawned };
    }

    target.genome = cloneDeep(sourceOrganism.genome);
    target.body = cloneDeep(sourceOrganism.body);
    target.brain = cloneDeep(sourceOrganism.brain);
    target.symbionts = cloneDeep(sourceOrganism.symbionts ?? []);
    this.ensureSingleTraitRecompute(w, target);
    // Keep target id, x, y, speciesId unchanged so position & identity are preserved.
    markExternalImport(w);
    return {
      notes: [`已用导入生物「${sourceOrganism.name}」替换目标个体的基因组、三维身体和脑结构，保留原编号 ${target.id} 与位置`],
      organism: target
    };
  }

  private async runSpecificOrFallback(cmd: WorldCommandPayload, world: WorldState): Promise<unknown> {
    const engine = this.engine;
    switch (cmd.type) {
      case 'base-edit': {
        const fn = findFn(engine, ['applyBaseEdit', 'baseEdit', 'editBase', 'performBaseEdit']);
        if (fn) {
          for (const args of [
            cmd.organismId ? [cmd.edit, cmd.organismId] : [cmd.edit],
            cmd.organismId ? [cmd.organismId, cmd.edit] : [cmd.edit],
            [cmd]
          ]) {
            try {
              return await fn(...args);
            } catch {
              // Try next variant.
            }
          }
        }
        const org =
          (cmd.organismId && world.organisms.find((o) => o.id === cmd.organismId)) ||
          world.organisms.find((o) => o.id === world.selectedOrganismId) ||
          world.organisms[0];
        if (!org) throw new Error('当前世界没有可编辑的生物');
        const result = editBaseSequence(org.genome, cmd.edit);
        org.genome = result.genome;
        this.ensureSingleTraitRecompute(world, org);
        return { notes: result.notes ?? [], events: result.events ?? [], organismId: org.id };
      }

      case 'macro-adjust': {
        const fn = findFn(engine, ['applyMacroAdjustment', 'macroAdjust', 'adjustMacro']);
        if (fn) {
          for (const args of [
            cmd.organismId ? [cmd.input, cmd.organismId] : [cmd.input],
            cmd.organismId ? [cmd.organismId, cmd.input] : [cmd.input],
            [cmd]
          ]) {
            try {
              return await fn(...args);
            } catch {
              // Try next variant.
            }
          }
        }
        const org =
          (cmd.organismId && world.organisms.find((o) => o.id === cmd.organismId)) ||
          world.organisms.find((o) => o.id === world.selectedOrganismId) ||
          world.organisms[0];
        if (!org) throw new Error('当前世界没有可调整的生物');
        const out = geneticsMacroAdjust(org.genome, cmd.input, this.rng);
        org.genome = out.genome;
        this.ensureSingleTraitRecompute(world, org);
        return { notes: out.sideEffects ?? [], appliedEdits: out.appliedEdits, organismId: org.id };
      }

      case 'epigenetic': {
        const fn = findFn(engine, ['applyEpigenetic', 'editEpigenetic', 'setEpigenetic']);
        if (fn) {
          try {
            return await fn(cmd.chromosomeId, cmd.position, cmd.methylation, cmd.activation, cmd.organismId);
          } catch {
            // Fallback below.
          }
        }
        const org =
          (cmd.organismId && world.organisms.find((o) => o.id === cmd.organismId)) ||
          world.organisms.find((o) => o.id === world.selectedOrganismId) ||
          world.organisms[0];
        if (!org) throw new Error('当前世界没有可编辑表观遗传的生物');
        org.genome = editEpigeneticMark(org.genome, {
          chromosomeId: cmd.chromosomeId,
          position: cmd.position,
          methylation: cmd.methylation,
          activation: cmd.activation
        });
        this.ensureSingleTraitRecompute(world, org);
        return { notes: [`已调整表观遗传标记：${cmd.chromosomeId}@${cmd.position}`] };
      }

      case 'inject-card': {
        const fn = findFn(engine, ['injectGeneCard', 'injectCard', 'applyGeneCard', 'injectBlueprint']);
        if (fn) {
          for (const args of [
            [cmd.blueprint, cmd.targetIds, cmd.chromosomeId],
            [cmd]
          ]) {
            try {
              return await fn(...args);
            } catch {
              // Try next variant.
            }
          }
        }
        const targets = targetOrganismsFor(world, cmd.targetIds);
        if (!targets.length) throw new Error('未找到基因卡注入目标生物');
        const chromosomeId = cmd.chromosomeId ?? targets[0]!.genome.chromosomes[0]?.id;
        if (!chromosomeId) throw new Error('目标生物缺少染色体');
        for (const org of targets) {
          const out = injectBlueprintIntoGenome(org.genome, cmd.blueprint, chromosomeId, 'all');
          org.genome = out.genome;
          this.ensureSingleTraitRecompute(world, org);
        }
        const prev = world.geneCatalog[cmd.blueprint.id];
        world.geneCatalog[cmd.blueprint.id] = {
          blueprint: cmd.blueprint,
          unlocked: true,
          timesInjected: (prev?.timesInjected ?? 0) + 1,
          source: prev?.source ?? 'custom'
        };
        return { notes: [`已向 ${targets.length} 个目标注入基因卡「${cmd.blueprint.name}」`], injectedCount: targets.length };
      }

      case 'draw-gacha': {
        const fn = findFn(engine, ['drawGacha', 'drawCards', 'rollGacha', 'executeGachaDraw']);
        if (fn) {
          for (const args of [[cmd.options, this.rng], [cmd.options], [world, cmd.options, this.rng, 0]]) {
            try {
              const out = await fn(...args);
              if (Array.isArray(out)) return out;
              if (out && Array.isArray(out.draws)) return out.draws;
              if (Array.isArray(out)) return out;
            } catch {
              // Try next variant.
            }
          }
        }
        const simDraw = findFn(simMod, ['executeGachaDraw']);
        if (simDraw) {
          try {
            return simDraw(world, cmd.options, this.rng, 0);
          } catch {
            // Builtin fallback below.
          }
        }
        const catalogBlueprints = Object.values(world.geneCatalog ?? {}).map((e) => e.blueprint).filter(Boolean);
        const builtin = typeof createBuiltinGeneLibrary === 'function' ? createBuiltinGeneLibrary() : [];
        const pool = catalogBlueprints.length >= 10 ? catalogBlueprints : [...catalogBlueprints, ...builtin];
        const uniqueMap = new Map(pool.map((bp) => [bp.id, bp]));
        const allBp = [...uniqueMap.values()];
        if (!allBp.length) throw new Error('基因卡池为空，无法抽卡');
        const results: Array<{ rarity: GeneCardBlueprint['rarity']; blueprint: GeneCardBlueprint; isNewUnlock: boolean }> = [];
        for (let i = 0; i < cmd.options.count; i += 1) {
          const bp = allBp[Math.floor(this.rng.next() * allBp.length)]!;
          const prevUnlocked = Boolean(world.geneCatalog[bp.id]?.unlocked);
          world.geneCatalog[bp.id] = {
            blueprint: bp,
            unlocked: true,
            timesInjected: world.geneCatalog[bp.id]?.timesInjected ?? 0,
            source: 'gacha'
          };
          results.push({ rarity: bp.rarity, blueprint: bp, isNewUnlock: !prevUnlocked });
        }
        world.resources.totalDraws = (world.resources.totalDraws ?? 0) + cmd.options.count;
        return results;
      }

      case 'finalize-custom-gene': {
        const fn = findFn(engine, ['finalizeCustomGeneGraph', 'finalizeCustomGene', 'compileAndInjectGene']);
        if (fn) {
          try {
            return await fn(cmd.graph, cmd.targetIds);
          } catch {
            // Fallback below.
          }
        }
        const compiled = compileRuleGraphToGene(cmd.graph);
        const bp = compiled.blueprint;
        if (!bp) throw new Error(`自定义基因规则编译未生成蓝图：${compiled.result?.summary ?? ''}`);
        bp.originZone = world.settings.zoneMeta.zone;
        const targets = targetOrganismsFor(world, cmd.targetIds);
        const chromId = targets[0]?.genome.chromosomes[0]?.id;
        if (chromId) {
          for (const org of targets) {
            org.genome = injectBlueprintIntoGenome(org.genome, bp, chromId, 'all').genome;
            this.ensureSingleTraitRecompute(world, org);
          }
        }
        this.applyUnlockBlueprint(bp, 'custom');
        world.resources.totalFinalizations = (world.resources.totalFinalizations ?? 0) + 1;
        return { blueprint: bp, notes: [compiled.result?.summary ?? `已编译并注入自定义基因「${bp.name}」`], summary: compiled.result?.summary };
      }

      case 'custom-physics': {
        const fn = findFn(engine, ['runCustomPhysicsRule', 'applyCustomRule', 'runRuleGraph']);
        if (fn) {
          try {
            return await fn(cmd.graph, cmd.targetIds);
          } catch {
            // Evaluate graph directly below.
          }
        }
        const targets = cmd.targetIds ? targetOrganismsFor(world, cmd.targetIds) : world.organisms.filter((o) => o.alive !== false);
        const sample = targets.slice(0, 200);
        const signals = { nutrient: 0.6, light: world.settings.environment?.lightLevel ?? 0.5, temperature: 26, toxin: 0.05, crowding: 0.2, damage: 0 };
        for (const org of sample) {
          const evaluated = evaluateRuleGraph(cmd.graph, { signals });
          for (const out of Object.values(evaluated.outputs)) {
            const traitIdx = (TRAIT_NAMES as readonly string[]).indexOf(out.target);
            if (traitIdx >= 0 && org.expression?.traits?.values) {
              const cur = org.expression.traits.values[traitIdx] ?? 0;
              org.expression.traits.values[traitIdx] = out.mode === 'multiply' ? cur * out.value : cur + out.value;
            }
          }
        }
        return { notes: [`自定义物理规则「${cmd.graph.name}」已在 ${sample.length} 个目标生物上完成计算评估`], evaluatedCount: sample.length };
      }

      case 'mate': {
        const fn = findFn(engine, ['mateOrganisms', 'mate', 'breedOrganisms']);
        if (!fn) throw new Error('引擎不支持 mateOrganisms 有性生殖接口');
        return fn(cmd.parentAId, cmd.parentBId, cmd.artificial);
      }
      case 'collect-gamete': {
        const fn = findFn(engine, ['collectGamete', 'collectGametes']);
        if (!fn) throw new Error('引擎不支持 collectGamete 配子采集接口');
        return fn(cmd.organismId);
      }
      case 'fertilize-bank': {
        const fn = findFn(engine, ['fertilizeFromBank', 'fertilizeGametes']);
        if (!fn) throw new Error('引擎不支持 fertilizeFromBank 受精接口');
        try {
          return await fn(cmd.spermId, cmd.ovumId);
        } catch {
          return fn(cmd.spermId, cmd.ovumId, cmd.ovumId);
        }
      }
      case 'embryo-culture': {
        const fn = findFn(engine, ['startEmbryoCulture', 'startEmbryo', 'cultureEmbryo']);
        if (!fn) throw new Error('引擎不支持 startEmbryoCulture 胚胎培养接口');
        return fn(cmd.parentAId, cmd.parentBId, cmd.label);
      }
      case 'clone': {
        const fn = findFn(engine, ['cloneOrganism', 'clone']);
        if (fn) {
          try {
            const beforeIds = new Set(world.organisms.map((o) => o.id));
            const out = await fn(cmd.organismId);
            const added = world.organisms.some((o) => !beforeIds.has(o.id));
            if (added || isOrganismLikeSimple(out)) return out;
          } catch {
            // Direct clone below.
          }
        }
        const org = world.organisms.find((o) => o.id === cmd.organismId);
        if (!org) throw new Error('未找到要克隆的生物');
        const spawned = insertOrganismDirect(world, org, true);
        spawned.name = `${org.name}（克隆）`;
        return spawned;
      }
      case 'disaster': {
        const fn = findFn(engine, ['triggerDisaster', 'disaster', 'applyDisaster']);
        if (fn) {
          try {
            return await fn(cmd.kind);
          } catch {
            // Apply basic environment shock below.
          }
        }
        const env = world.settings.environment;
        if (env) {
          if (/heat|thermal|高温/i.test(cmd.kind)) env.temperatureBase = Math.min(95, env.temperatureBase + 18);
          else if (/cold|ice|低温/i.test(cmd.kind)) env.temperatureBase = Math.max(-2, env.temperatureBase - 18);
          else if (/uv|uv_burst|辐射/i.test(cmd.kind)) env.uvIntensity = Math.min(1, (env.uvIntensity ?? 0) + 0.6);
          else if (/toxin|pollution|毒/i.test(cmd.kind)) env.toxinBackground = Math.min(1, (env.toxinBackground ?? 0) + 0.5);
          else if (/anoxia|oxygen|缺氧/i.test(cmd.kind)) env.oxygenLevel = Math.max(0.02, (env.oxygenLevel ?? 0.5) * 0.25);
        }
        world.milestones.push({
          id: makeId('ms_disaster'),
          kind: 'disaster',
          title: '人为环境灾变干预',
          detail: `用户触发灾变类型：${cmd.kind}`,
          tick: world.tick,
          simTimeSeconds: world.simTimeSeconds
        });
        return { notes: [`已触发环境灾变「${cmd.kind}」并写入环境参数`] };
      }
      case 'sandbox-tweak': {
        const fn = findFn(engine, ['applySandboxTweak', 'sandboxTweak', 'tweakSandbox']);
        if (fn) {
          try {
            const out = await fn(cmd.kind, cmd.payload);
            markExternalImport(world, true);
            return out;
          } catch {
            // Direct fallback below.
          }
        }
        markExternalImport(world, true);
        if (cmd.payload && typeof cmd.payload === 'object') {
          const env = world.settings.environment as unknown as Record<string, unknown>;
          for (const [key, value] of Object.entries(cmd.payload)) {
            if (typeof value === 'number' && key in env) env[key] = value;
          }
        }
        if (cmd.kind === 'force-multicellularity' && world.organisms[0]) {
          const org = world.organisms[0];
          org.expression.traits.values[4] = Math.min(1, (org.expression.traits.values[4] ?? 0) + 0.3);
        }
        return { notes: [`沙盒干预「${cmd.kind}」已应用；世界已标记为沙盒修改并将进入特殊隔离区`] };
      }
      case 'environment': {
        const fn = findFn(engine, ['updateEnvironment', 'setEnvironment', 'updateEnvironmentSettings']);
        if (fn) {
          try {
            return await fn(cmd.patch);
          } catch {
            // Merge into environment below.
          }
        }
        world.settings.environment = { ...world.settings.environment, ...cmd.patch };
        return { notes: ['环境参数已更新'] };
      }
      case 'save-preset': {
        const fn = findFn(engine, ['saveCustomPreset', 'savePreset']);
        if (fn) {
          try {
            return await fn(cmd.name, cmd.description, cmd.organismId);
          } catch {
            // Save directly below.
          }
        }
        const org =
          (cmd.organismId && world.organisms.find((o) => o.id === cmd.organismId)) ||
          world.organisms.find((o) => o.id === world.selectedOrganismId) ||
          world.organisms[0];
        if (!org) throw new Error('当前世界没有可保存为预设的生物');
        const preset: OrganismPreset = {
          id: makeId('preset_custom'),
          name: cmd.name || org.name,
          description: cmd.description || '用户保存的生物预设',
          category: 'custom',
          organism: cloneDeep(org),
          builtIn: false,
          createdAt: new Date().toISOString()
        };
        world.savedPresets.push(preset);
        return preset;
      }
      case 'spawn-preset': {
        const fn = findFn(engine, ['spawnPresetOrganism', 'spawnFromPreset', 'spawnPreset']);
        if (fn) {
          try {
            return await fn(cmd.presetId);
          } catch {
            // Fallback below.
          }
        }
        const customPreset =
          world.savedPresets.find((p) => p.id === cmd.presetId) ??
          world.savedPresets.find((p) => p.name === cmd.presetId);
        if (customPreset) {
          return insertOrganismDirect(world, customPreset.organism, true);
        }
        const starterFn = findFn(simMod, ['listStarterPresets']);
        const starters: OrganismPreset[] = starterFn ? starterFn() : [];
        const starter = starters.find((p) => p.id === cmd.presetId) ?? starters.find((p) => p.id.includes(cmd.presetId));
        if (starter) {
          const spawned = insertOrganismDirect(world, starter.organism, true);
          spawned.name = starter.name;
          return spawned;
        }
        throw new Error(`未找到预设「${cmd.presetId}」对应的生物蓝图`);
      }
      case 'spawn-imported-organism': {
        const beforeIds = new Set(world.organisms.map((o) => o.id));
        const fn = findFn(engine, ['spawnImportedOrganism', 'spawnOrganism', 'addOrganism']);
        if (fn) {
          for (const args of [[cmd.organism], [cloneDeep(cmd.organism), true]]) {
            try {
              const out = await fn(...args);
              const added = world.organisms.filter((o) => !beforeIds.has(o.id));
              if (added.length) return out ?? added[0];
              if (isOrganismLikeSimple(out)) {
                const inserted = insertOrganismDirect(world, out as Organism, true);
                return inserted;
              }
              break;
            } catch {
              // Fallback below.
            }
          }
        }
        const inserted = insertOrganismDirect(world, cmd.organism, true);
        markExternalImport(world);
        return inserted;
      }
      default:
        throw new Error('暂不支持该命令类型');
    }
  }
}

function isOrganismLikeSimple(value: unknown): boolean {
  return Boolean(value && typeof value === 'object' && typeof (value as Organism).id === 'string' && (value as Organism).genome);
}

export { genMod };
