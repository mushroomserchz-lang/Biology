import { describe, expect, it } from 'vitest';
import {
  findAndDecodeGenes,
  genomeFingerprint,
  listStarterGenomePresets
} from '@biology/genetics';
import { STANDARD_CODON_TABLE } from '@biology/shared';
import type { DslRuleGraph, Organism, RandomSource, WorldState } from '@biology/shared';
import {
  SimulationEngine,
  attemptEndosymbiosis,
  cloneWorld,
  computeWorldSummary,
  createDemoWorld,
  createNewWorld,
  deserializeWorld,
  infectOrganismWithVirus,
  integrateVirusIntoGenome,
  listStarterPresets,
  listWorldTemplates,
  serializeWorld,
  transferHorizontalGene
} from '../index';
import { Mulberry32 } from '../testing';

function makeGraph(): DslRuleGraph {
  return {
    id: 'test_rule_graph_1',
    name: '营养诱导代谢回路',
    version: 1,
    description: '高营养低毒素时促进代谢表达',
    nodes: [
      { id: 's1', kind: 'signal', label: '营养', position: { x: 0, y: 0 }, config: { signal: 'nutrientLevel' } },
      { id: 's2', kind: 'signal', label: '毒素', position: { x: 0, y: 100 }, config: { signal: 'toxinLevel' } },
      { id: 'm1', kind: 'math', label: '净营养', position: { x: 200, y: 50 }, config: { op: 'sub' } },
      { id: 'o1', kind: 'output', label: '代谢输出', position: { x: 400, y: 50 }, config: { key: 'meta_out', target: 'metabolism', mode: 'add', scale: 1 } }
    ],
    edges: [
      { id: 'e1', source: 's1', target: 'm1' },
      { id: 'e2', source: 's2', target: 'm1' },
      { id: 'e3', source: 'm1', target: 'o1' }
    ]
  };
}

function homologStrings(w: WorldState, org: Organism): string {
  void w;
  return org.genome.chromosomes.map((c) => `${c.id}:${c.homologs.join('|')}`).join(';;');
}

describe('SimulationEngine core', () => {
  it('1. creates valid single-cell organisms for every starter genome preset within genome base-pair ranges', () => {
    const infos = listStarterGenomePresets();
    expect(infos.length).toBeGreaterThanOrEqual(5);

    const presets = listStarterPresets();
    expect(presets.length).toBe(infos.length);
    for (const p of presets) {
      expect(p.builtIn).toBe(true);
      expect(p.category).toBe('single-cell');
      expect(p.description.length).toBeGreaterThan(10);
      expect((p as typeof p & { notes?: string }).notes?.length ?? 0).toBeGreaterThan(5);
      expect(p.organism.alive).toBe(true);
    }

    const templates = listWorldTemplates();
    for (const required of ['hydrothermal-vent', 'sunlit-reef', 'hypersaline-pool', 'primordial-soup', 'open-ocean']) {
      const t = templates.find((x) => x.id === required);
      expect(t, `missing template ${required}`).toBeTruthy();
      expect(t!.name.length).toBeGreaterThan(1);
      expect(Object.keys(t!.environment).length).toBeGreaterThan(5);
    }

    infos.forEach((info, idx) => {
      const rng: RandomSource = new Mulberry32(1000 + idx * 37);
      const world = createNewWorld({ presetId: info.id, templateId: 'sunlit-reef', zoneMode: 'normal' }, rng);
      expect(world.organisms.length).toBeGreaterThan(0);
      expect(world.settings.zoneMeta.sandboxModified).toBe(false);
      expect(world.settings.zoneMeta.zone).toBe('normal');

      const primaryOrg = world.organisms.find((o) => o.lineageId === world.activeLineageId) ?? world.organisms[0]!;
      const primaryFounders = world.organisms.filter((o) => o.lineageId === primaryOrg.lineageId);
      for (const org of primaryFounders) {
        expect(org.body.cells.length).toBeGreaterThanOrEqual(1);
        expect(org.body.cells.length).toBeLessThanOrEqual(3);
        for (const c of org.body.cells) {
          expect(Number.isInteger(c.ix)).toBe(true);
          expect(Number.isInteger(c.iy)).toBe(true);
          expect(Number.isInteger(c.iz)).toBe(true);
        }
        const bp = org.genome.chromosomes.reduce((sum, c) => sum + (c.homologs[0]?.length ?? 0), 0);
        expect(bp).toBeGreaterThanOrEqual(info.basePairRange[0]);
        expect(bp).toBeLessThanOrEqual(info.basePairRange[1]);
        expect(org.expression.traits.values.some((v) => v > 0)).toBe(true);
        expect(org.expression.traits.values.every((v) => Number.isFinite(v))).toBe(true);
      }
    });
  });

  it('2. stepping 200+ ticks keeps finite positions and energy, consumes and regenerates nutrients, and grows population from single cells', () => {
    const rng = new Mulberry32(2027);
    const engine = new SimulationEngine(rng);
    const world = engine.start({ presetId: 'cyanobacteria-photon', templateId: 'sunlit-reef', zoneMode: 'normal' });
    const initialDetailed = world.organisms.length;
    const initialTotal = initialDetailed + world.backgroundPools.reduce((a, p) => a + p.count, 0);

    engine.stepTicks(220);

    for (const org of world.organisms) {
      expect(Number.isFinite(org.x)).toBe(true);
      expect(Number.isFinite(org.y)).toBe(true);
      expect(Number.isFinite(org.energy)).toBe(true);
      expect(org.energy).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(org.health)).toBe(true);
    }
    const finalTotal = world.organisms.length + world.backgroundPools.reduce((a, p) => a + p.count, 0);
    expect(world.organisms.length).toBeGreaterThan(initialDetailed);
    expect(finalTotal).toBeGreaterThan(initialTotal);
    expect(world.stats.births).toBeGreaterThan(initialDetailed);

    // Direct consumption vs regeneration test using paired worlds from same seed.
    const a = new SimulationEngine(new Mulberry32(77));
    const b = new SimulationEngine(new Mulberry32(77));
    const wa = a.start({ presetId: 'bacteria-rapid', templateId: 'sunlit-reef', zoneMode: 'normal' });
    const wb = b.start({ presetId: 'bacteria-rapid', templateId: 'sunlit-reef', zoneMode: 'normal' });
    wb.organisms = [];
    wb.backgroundPools = [];
    a.execute({ type: 'environment', patch: { nutrientRichness: 0.1 } });
    b.execute({ type: 'environment', patch: { nutrientRichness: 0.1 } });
    a.stepTicks(60);
    b.stepTicks(60);
    const meanN = (w: WorldState) => w.ecology.flat().reduce((s, c) => s + c.nutrients, 0) / w.ecology.flat().length;
    expect(meanN(wa)).toBeLessThan(meanN(wb) + 1e-6);

    // Regeneration: deplete a grid patch, then let geochemical/biome replenishment refill it with nutrient-boom.
    const row = 0;
    const col = 0;
    wa.ecology[row]![col]!.nutrients = 0.02;
    wa.ecology[row]![col]!.organicMatter = 0.01;
    a.execute({ type: 'disaster', kind: 'nutrient-boom' });
    a.stepTicks(20);
    expect(wa.ecology[row]![col]!.nutrients).toBeGreaterThan(0.02);
  });

  it('3. high adhesion produces stable 3D voxel multicellular clusters with >1 differentiated cell type and integer non-overlapping coords', () => {
    const world = createDemoWorld('differentiation', new Mulberry32(7));
    const engine = new SimulationEngine(new Mulberry32(7));
    engine.loadWorld(world);

    engine.execute({ type: 'macro-adjust', input: { kind: 'adhesion', delta: 0.9 } });
    engine.stepTicks(90);

    const multis = engine.world!.organisms.filter((o) => o.body.cells.length >= 4);
    expect(multis.length).toBeGreaterThan(0);
    expect(engine.world!.stats.firstMulticellularTick).not.toBeNull();

    let best = multis[0]!;
    for (const org of multis) {
      if (new Set(org.body.cells.map((c) => c.kind)).size > new Set(best.body.cells.map((c) => c.kind)).size) best = org;
    }
    const keys = new Set(best.body.cells.map((c) => `${c.ix},${c.iy},${c.iz}`));
    expect(keys.size).toBe(best.body.cells.length);
    for (const c of best.body.cells) {
      expect(Number.isInteger(c.ix)).toBe(true);
      expect(Number.isInteger(c.iy)).toBe(true);
      expect(Number.isInteger(c.iz)).toBe(true);
    }
    expect(new Set(best.body.cells.map((c) => c.kind)).size).toBeGreaterThan(1);
    expect(engine.world!.settings.zoneMeta.sandboxModified).toBe(false);
  });

  it('4. base edit on an existing gene codon via applyCommand({ type: edit-base }) changes expression/program without touching others', () => {
    const engine = new SimulationEngine(new Mulberry32(42));
    const world = engine.start({ presetId: 'eukaryote-generalist', templateId: 'sunlit-reef', zoneMode: 'normal' });
    const target = world.organisms[0]!;
    world.selectedOrganismId = target.id;

    const others = world.organisms.slice(1, 8);
    const othersBefore = others.map((o) => ({
      genome: JSON.stringify(o.genome),
      expression: JSON.stringify(o.expression),
      pos: `${o.x},${o.y}`
    }));

    // Locate a real coding codon inside a decoded gene.
    let chosenEdit: { chromosomeId: string; position: number; value: string } | null = null;
    for (const chr of target.genome.chromosomes) {
      const hom = chr.homologs[0]!;
      const genes = findAndDecodeGenes(hom, chr.id);
      for (const g of genes) {
        if (g.codingSequence.length < 9) continue;
        const rel = hom.indexOf(g.codingSequence.slice(0, 6), g.start);
        if (rel < 0) continue;
        const codonPos = rel + 3;
        const current = hom.slice(codonPos, codonPos + 3);
        const alt = current === 'GCG' ? 'TTT' : 'GCG';
        chosenEdit = { chromosomeId: chr.id, position: codonPos, value: alt };
        break;
      }
      if (chosenEdit) break;
    }
    expect(chosenEdit).not.toBeNull();

    const beforeTraits = JSON.stringify(target.expression.traits.values);
    const beforeGenes = JSON.stringify(target.expression.genes.map((g) => [g.id, g.codingSequence, g.summary.instructionCount]));
    const notes = engine.applyCommand({ type: 'edit-base', edit: { type: 'set-base', ...chosenEdit! } }) as string[];
    expect(Array.isArray(notes)).toBe(true);

    // If first codon substitution is synonymous or non-instruction, apply adjacent codon change too.
    const changedAlready = beforeTraits !== JSON.stringify(target.expression.traits.values) || beforeGenes !== JSON.stringify(target.expression.genes.map((g) => [g.id, g.codingSequence, g.summary.instructionCount]));
    if (!changedAlready) {
      engine.applyCommand({
        type: 'edit-base',
        edit: { type: 'replace-range', chromosomeId: chosenEdit!.chromosomeId, position: chosenEdit!.position - 3, end: chosenEdit!.position, value: 'TAA' }
      });
    }

    const afterTraits = JSON.stringify(target.expression.traits.values);
    const afterGenes = JSON.stringify(target.expression.genes.map((g) => [g.id, g.codingSequence, g.summary.instructionCount]));
    expect(beforeTraits !== afterTraits || beforeGenes !== afterGenes).toBe(true);
    expect(STANDARD_CODON_TABLE['GCG']).toBe('A');

    others.forEach((o, idx) => {
      expect(JSON.stringify(o.genome)).toBe(othersBefore[idx]!.genome);
      expect(JSON.stringify(o.expression)).toBe(othersBefore[idx]!.expression);
      expect(`${o.x},${o.y}`).toBe(othersBefore[idx]!.pos);
    });
    expect(world.settings.zoneMeta.sandboxModified).toBe(false);
  });

  it('5. macro adjustment rewrites genome bases and returns applied edits and side effects', () => {
    const engine = new SimulationEngine(new Mulberry32(91));
    const world = engine.start({ presetId: 'eukaryote-generalist', templateId: 'sunlit-reef', zoneMode: 'normal' });
    const sel = world.organisms[0]!;
    world.selectedOrganismId = sel.id;
    const beforeSeq = homologStrings(world, sel);

    const res = engine.execute({ type: 'macro-adjust', input: { kind: 'motility', delta: 0.75 } }) as {
      appliedEdits: Array<{ position: number; before: string; after: string }>;
      sideEffects: string[];
      notes: string[];
    };

    expect(res.appliedEdits.length).toBeGreaterThan(0);
    expect(res.sideEffects.length).toBeGreaterThan(0);
    expect(homologStrings(world, sel)).not.toBe(beforeSeq);
    expect(res.appliedEdits.some((e) => e.before !== e.after)).toBe(true);
    expect(sel.lastActionLabel.length).toBeGreaterThan(0);
    expect(world.settings.zoneMeta.sandboxModified).toBe(false);
  });

  it('6. gacha deducts cost in normal zone, never drives currency negative, unlocks blueprints without inventory limits, and is free in special zone', () => {
    const normalEngine = new SimulationEngine(new Mulberry32(11));
    const nw = normalEngine.start({ presetId: 'eukaryote-generalist', templateId: 'sunlit-reef', zoneMode: 'normal' });
    const starterUnlockedCount = Object.values(nw.geneCatalog).filter((e) => e.unlocked).length;
    expect(starterUnlockedCount).toBeGreaterThanOrEqual(8);

    const e0 = nw.resources.evolutionEnergy;
    const draws = normalEngine.execute({ type: 'draw-gacha', options: { count: 1, pool: 'standard' } }) as Array<{ blueprint: { id: string }; isNewUnlock: boolean }>;
    expect(draws.length).toBe(1);
    expect(nw.resources.evolutionEnergy).toBeLessThan(e0);
    expect(nw.resources.evolutionEnergy).toBe(e0 - 100);
    const catalogEntry = nw.geneCatalog[draws[0]!.blueprint.id];
    expect(catalogEntry).toBeTruthy();
    expect(catalogEntry!.unlocked).toBe(true);
    expect('stock' in catalogEntry!).toBe(false);
    expect('quantity' in catalogEntry!).toBe(false);
    expect(nw.settings.zoneMeta.sandboxModified).toBe(false);

    nw.resources.evolutionEnergy = 50;
    const singleFail = normalEngine.execute({ type: 'draw-gacha', options: { count: 1, pool: 'standard' } }) as unknown[];
    const tenFail = normalEngine.execute({ type: 'draw-gacha', options: { count: 10, pool: 'standard' } }) as unknown[];
    expect(singleFail.length).toBe(0);
    expect(tenFail.length).toBe(0);
    expect(nw.resources.evolutionEnergy).toBe(50);

    nw.resources.targetedCurrency = 1;
    normalEngine.execute({ type: 'draw-gacha', options: { count: 1, pool: 'targeted', useRareCurrency: true } });
    expect(nw.resources.targetedCurrency).toBeGreaterThanOrEqual(0);

    const specialEngine = new SimulationEngine(new Mulberry32(12));
    const sw = specialEngine.start({ presetId: 'eukaryote-generalist', templateId: 'sunlit-reef', zoneMode: 'special' });
    sw.resources.evolutionEnergy = 0;
    sw.resources.targetedCurrency = 0;
    const s10 = specialEngine.execute({ type: 'draw-gacha', options: { count: 10, pool: 'morphology' } }) as Array<{ rarity: string }>;
    const sTargeted = specialEngine.execute({ type: 'draw-gacha', options: { count: 1, pool: 'targeted', useRareCurrency: true } }) as Array<{ rarity: string }>;
    expect(s10.length).toBe(10);
    expect(sTargeted.length).toBe(1);
    expect(sw.resources.evolutionEnergy).toBe(0);
    expect(sw.resources.targetedCurrency).toBe(0);
    expect(sw.settings.zoneMeta.sandboxModified).toBe(false);
    for (const r of [...s10, ...sTargeted]) {
      expect(['common', 'adaptive', 'rare', 'epic', 'singularity']).toContain(r.rarity);
    }
    for (const r of sTargeted) {
      expect(['rare', 'epic', 'singularity']).toContain(r.rarity);
    }
  });

  it('7. asexual reproduction, artificial mating, gamete bank fertilization and cloning behave with lineage inheritance and fidelity', () => {
    const fEngine = new SimulationEngine(new Mulberry32(303));
    const fw = fEngine.start({ presetId: 'bacteria-rapid', templateId: 'sunlit-reef', zoneMode: 'normal' });
    const initialLineages = new Set(fw.organisms.map((o) => o.lineageId));
    const rootRep = JSON.stringify(fw.organisms[0]!.genome.chromosomes.map((c) => c.homologs));
    fEngine.stepTicks(140);
    const born = fw.organisms.filter((o) => o.parentIds.length > 0 && o.generationIndex >= 1);
    expect(born.length).toBeGreaterThan(0);
    expect(born.some((o) => initialLineages.has(o.lineageId))).toBe(true);
    expect(born.some((o) => JSON.stringify(o.genome.chromosomes.map((c) => c.homologs)) !== rootRep)).toBe(true);

    const engine = new SimulationEngine(new Mulberry32(404));
    const w = engine.start({ presetId: 'eukaryote-generalist', templateId: 'sunlit-reef', zoneMode: 'normal' });
    const a = w.organisms[0]!;
    const b = w.organisms[1]!;

    const clone = engine.execute({ type: 'clone', organismId: a.id }) as Organism | null;
    expect(clone).not.toBeNull();
    expect(genomeFingerprint(clone!.genome)).toBe(genomeFingerprint(a.genome));
    let wDiff = 0;
    for (let i = 0; i < clone!.brain.network.w2.length; i += 1) wDiff += Math.abs(clone!.brain.network.w2[i]! - a.brain.network.w2[i]!);
    expect(wDiff / clone!.brain.network.w2.length).toBeLessThan(0.01);

    const mateRes = engine.execute({ type: 'mate', parentAId: a.id, parentBId: b.id, artificial: true }) as { success: boolean; organism: Organism | null };
    expect(mateRes.success).toBe(true);
    expect(mateRes.organism).not.toBeNull();
    expect(mateRes.organism!.parentIds).toContain(a.id);
    expect(mateRes.organism!.parentIds).toContain(b.id);

    for (let i = 0; i < 10 && w.gameteBank.length < 6; i += 1) {
      engine.execute({ type: 'collect-gamete', organismId: w.organisms[i]!.id });
    }
    expect(w.gameteBank.length).toBeGreaterThan(0);
    let spermSample = w.gameteBank.find((g) => g.kind === 'sperm');
    if (!spermSample) {
      const sid = buildMaleViaCollect(engine, w);
      spermSample = w.gameteBank.find((g) => g.id === sid && g.kind === 'sperm');
    }
    expect(spermSample).toBeTruthy();
    if (spermSample) {
      const ovumSample = w.gameteBank.find((g) => g.kind === 'ovum' && g.id !== spermSample!.id);
      const fert1 = engine.execute(
        ovumSample
          ? { type: 'fertilize-bank', spermId: spermSample.id, eggId: ovumSample.id }
          : { type: 'fertilize-bank', spermId: spermSample.id }
      ) as { success: boolean };
      expect(fert1.success).toBe(true);

      // Also verify ovumId parameter path via fresh donor pairs.
      let sp2 = w.gameteBank.find((g) => g.kind === 'sperm');
      if (!sp2) {
        const sid2 = buildMaleViaCollect(engine, w);
        sp2 = w.gameteBank.find((g) => g.id === sid2 && g.kind === 'sperm');
      }
      if (sp2) {
        const ov2 = w.gameteBank.find((g) => g.kind === 'ovum');
        const ovId: string | undefined = ov2 ? ov2.id : undefined;
        const fert2 = engine.execute({ type: 'fertilize-bank', spermId: sp2.id, ovumId: ovId }) as { success: boolean };
        expect(fert2.success).toBe(true);
      }
    }

    // Embryo culture incubates and resolves.
    const culture = engine.execute({ type: 'embryo-culture', parentAId: a.id, parentBId: null, label: '体外孤雌培养' }) as WorldState['embryoCultures'][number];
    expect(culture.status).toBe('incubating');
    engine.stepTicks(160);
    const afterCulture = w.embryoCultures.find((c) => c.id === culture.id);
    expect(afterCulture).toBeTruthy();
    expect(afterCulture!.status).not.toBe('incubating');
    if (afterCulture!.status === 'completed') expect(afterCulture!.organismId).toBeTruthy();
  });

  it('8. all three learning modes update brain weights/rewards without NaN and lamarckian ratio controls inherited brain learning', () => {
    for (const mode of ['hebbian', 'evolutionary', 'actor-critic', 'hybrid'] as const) {
      const engine = new SimulationEngine(new Mulberry32(555));
      const w = engine.start({ presetId: 'cyanobacteria-photon', templateId: 'sunlit-reef', zoneMode: 'normal' });
      engine.execute({ type: 'environment', patch: { learningMode: mode } });
      const initialW2 = w.organisms.map((o) => o.brain.network.w2.slice());
      engine.stepTicks(80);

      expect(w.organisms.some((o) => o.brain.config.mode === mode)).toBe(true);
      const anyWeightChanged = w.organisms.some((o, i) => {
        const base = initialW2[Math.min(i, initialW2.length - 1)]!;
        return o.brain.network.w2.some((v, j) => Math.abs(v - (base[j] ?? 0)) > 1e-6);
      });
      expect(anyWeightChanged).toBe(true);

      for (const o of w.organisms) {
        expect(o.brain.network.w1.every((v) => Number.isFinite(v))).toBe(true);
        expect(o.brain.network.w2.every((v) => Number.isFinite(v))).toBe(true);
        expect(o.brain.criticWeights.every((v) => Number.isFinite(v))).toBe(true);
        expect(Number.isFinite(o.brain.network.cumulativeReward)).toBe(true);
      }
      if (mode === 'actor-critic') {
        expect(w.organisms.some((o) => o.brain.criticUpdates > 0)).toBe(true);
      }
    }

    // Lamarckian ratio inheritance comparison.
    const distForRatio = (ratio: number): number => {
      const e = new SimulationEngine(new Mulberry32(808));
      const w = e.start({ presetId: 'eukaryote-generalist', templateId: 'sunlit-reef', zoneMode: 'normal' });
      e.execute({ type: 'environment', patch: { lamarckianRatio: ratio } });
      for (const o of w.organisms) o.brain.config.lamarckianInheritanceRatio = ratio;
      // Give parents strong distinctive learned weights so inheritance direction is unambiguous.
      for (const o of w.organisms) {
        for (let k = 0; k < o.brain.network.w2.length; k += 1) o.brain.network.w2[k] = 2.2;
      }
      const a = w.organisms[0]!;
      const b = w.organisms[1]!;
      const res = e.execute({ type: 'mate', parentAId: a.id, parentBId: b.id, artificial: true }) as { success: boolean; organism: Organism | null };
      expect(res.success).toBe(true);
      const child = res.organism!;
      let meanAbs = 0;
      for (let i = 0; i < child.brain.network.w2.length; i += 1) meanAbs += Math.abs(child.brain.network.w2[i]! - 2.2);
      return meanAbs / child.brain.network.w2.length;
    };
    expect(distForRatio(1)).toBeLessThan(distForRatio(0));
  });

  it('9. serializeWorld / deserializeWorld / cloneWorld roundtrip preserves state and supports clean branching after loadWorld', () => {
    const engine = new SimulationEngine(new Mulberry32(909));
    const world = engine.start({ presetId: 'eukaryote-generalist', templateId: 'sunlit-reef', zoneMode: 'normal' });
    engine.stepTicks(80);

    const t0 = performance.now();
    const serialized = serializeWorld(world);
    const serializeMs = performance.now() - t0;
    expect(serializeMs).toBeLessThan(2000);

    const restored = deserializeWorld(serialized);
    const cloned = cloneWorld(world);
    expect(restored.tick).toBe(world.tick);
    expect(restored.simTimeSeconds).toBe(world.simTimeSeconds);
    expect(restored.generationIndex).toBe(world.generationIndex);
    expect(JSON.stringify(restored.resources)).toBe(JSON.stringify(world.resources));
    expect(JSON.stringify(restored.phylogeny)).toBe(JSON.stringify(world.phylogeny));
    expect(JSON.stringify(cloned.species)).toBe(JSON.stringify(world.species));
    expect(restored.organisms.length).toBe(world.organisms.length);
    for (let i = 0; i < Math.min(10, world.organisms.length); i += 1) {
      expect(JSON.stringify(restored.organisms[i]!.genome)).toBe(JSON.stringify(world.organisms[i]!.genome));
    }
    expect(Object.getPrototypeOf(restored)).toBe(Object.prototype);

    const branchEngine = new SimulationEngine(new Mulberry32(910));
    branchEngine.loadWorld(restored);
    const tickAtLoad = branchEngine.world!.tick;
    const tickOriginalBefore = world.tick;
    branchEngine.stepTicks(25);
    expect(branchEngine.world!.tick).toBe(tickAtLoad + 25);
    expect(world.tick).toBe(tickOriginalBefore);
    for (const o of branchEngine.world!.organisms) {
      expect(Number.isFinite(o.x)).toBe(true);
      expect(Number.isFinite(o.energy)).toBe(true);
    }
  });

  it('10. sandbox-tweak sets sandboxModified and zone=special; normal gene injection, base edits, macro and custom finalization do not', () => {
    const engine = new SimulationEngine(new Mulberry32(1010));
    const w = engine.start({ presetId: 'eukaryote-generalist', templateId: 'sunlit-reef', zoneMode: 'normal' });
    const sel = w.organisms[0]!;
    w.selectedOrganismId = sel.id;

    engine.execute({ type: 'base-edit', edit: { type: 'set-base', chromosomeId: sel.genome.chromosomes[0]!.id, position: 5, value: 'A' } });
    expect(w.settings.zoneMeta.sandboxModified).toBe(false);
    expect(w.settings.zoneMeta.zone).toBe('normal');

    const starterCard = Object.values(w.geneCatalog).find((e) => e.unlocked && /光合|鞭毛|叶绿|摆动/.test(e.blueprint.name))?.blueprint
      ?? Object.values(w.geneCatalog).find((e) => e.unlocked)!.blueprint;
    const inj = engine.execute({ type: 'inject-card', blueprint: starterCard, targetIds: 'selected' }) as { injected: number; notes: string[] };
    expect(inj.injected).toBe(1);
    expect(w.settings.zoneMeta.sandboxModified).toBe(false);
    expect(w.settings.zoneMeta.zone).toBe('normal');
    expect(sel.lastActionLabel).toContain('注入基因卡');

    engine.execute({ type: 'macro-adjust', input: { kind: 'adhesion', delta: 0.4 } });
    engine.execute({ type: 'epigenetic', chromosomeId: sel.genome.chromosomes[0]!.id, position: 10, methylation: 0.6, activation: 0.4 });
    expect(w.settings.zoneMeta.sandboxModified).toBe(false);

    const fin = engine.execute({ type: 'finalize-custom-gene', graph: makeGraph(), targetIds: [] as string[] }) as { success: boolean; blueprint: { originZone: string; origin: string } | null };
    if (fin.success) {
      expect(fin.blueprint!.origin).toBe('custom');
      expect(fin.blueprint!.originZone).toBe('normal');
    }
    expect(w.settings.zoneMeta.sandboxModified).toBe(false);
    expect(w.settings.zoneMeta.zone).toBe('normal');

    const beforeE = w.resources.evolutionEnergy;
    engine.execute({ type: 'sandbox-tweak', kind: 'grant-currency', payload: { evolutionEnergy: 500 } });
    expect(w.settings.zoneMeta.sandboxModified).toBe(true);
    expect(w.settings.zoneMeta.zone).toBe('special');
    expect(w.settings.zoneMeta.origin).toBe('sandbox');
    expect(w.resources.evolutionEnergy).toBeGreaterThan(beforeE);

    const finSpecial = engine.execute({ type: 'finalize-custom-gene', graph: makeGraph(), targetIds: [] as string[] }) as { success: boolean; blueprint: { originZone: string } | null };
    expect(finSpecial.success).toBe(true);
    expect(finSpecial.blueprint!.originZone).toBe('special');
  });

  it('11. viral infection, integration, HGT, endosymbiosis and custom physics helpers work without crashing', () => {
    const engine = new SimulationEngine(new Mulberry32(1111));
    const w = engine.start({ presetId: 'cyanobacteria-photon', templateId: 'sunlit-reef', zoneMode: 'normal' });

    const outbreak = engine.execute({ type: 'disaster', kind: 'viral-outbreak' }) as { kind: string; infected?: number };
    expect(outbreak.kind).toBe('viral-outbreak');
    expect(outbreak.infected ?? 0).toBeGreaterThan(0);
    expect(w.organisms.some((o) => o.viralInfection !== null)).toBe(true);
    engine.stepTicks(25);

    const a = w.organisms[0]!;
    const b = w.organisms.find((o) => o.id !== a.id)!;
    const strain = w.viruses[0]!;
    const infOk = infectOrganismWithVirus(w, b, strain, new Mulberry32(5), true);
    expect(infOk).toBe(true);
    expect(b.viralInfection).not.toBeNull();

    const beforeMutations = w.stats.mutations;
    const vNotes = integrateVirusIntoGenome(w, b, strain, new Mulberry32(6), { next: (p) => `${p}_vir` });
    expect(vNotes.length).toBeGreaterThan(0);
    expect(w.stats.mutations).toBeGreaterThan(beforeMutations);

    const beforeHgt = w.stats.hgtEvents;
    const hNotes = transferHorizontalGene(w, a, b, new Mulberry32(7));
    expect(hNotes.length).toBeGreaterThan(0);
    expect(w.stats.hgtEvents).toBe(beforeHgt + 1);

    const endoOk = attemptEndosymbiosis(w, a, b, new Mulberry32(8), true);
    expect(endoOk).toBe(true);
    expect(a.symbionts.length).toBeGreaterThan(0);

    // Custom physics DSL rule runs via command and modifies motion/state cleanly.
    const physicsGraph: DslRuleGraph = {
      id: 'phys_1', name: '上浮力场', version: 1, description: '持续施加向上推力',
      nodes: [
        { id: 'c1', kind: 'constant', label: '力', position: { x: 0, y: 0 }, config: { value: 0.8 } },
        { id: 'o1', kind: 'output', label: '力输出', position: { x: 100, y: 0 }, config: { key: 'up', target: 'thrust', mode: 'add' } }
      ],
      edges: [{ id: 'e1', source: 'c1', target: 'o1' }]
    };
    const phys = engine.execute({ type: 'custom-physics', graph: physicsGraph, targetIds: [a.id] }) as { success: boolean };
    expect(phys.success).toBe(true);
    expect(() => engine.stepTicks(20)).not.toThrow();

    for (const kind of ['uv-surge', 'thermal-shock', 'ice-age', 'toxin-bloom', 'ocean-anoxia', 'nutrient-boom']) {
      expect(() => engine.execute({ type: 'disaster', kind })).not.toThrow();
    }
    expect(() => engine.stepTicks(20)).not.toThrow();
  });

  it('12. computeWorldSummary returns finite non-negative numbers across worlds and demos, and LOD render snapshot conforms', () => {
    const worlds: WorldState[] = [];
    const e1 = new SimulationEngine(new Mulberry32(1));
    worlds.push(e1.start({ presetId: 'eukaryote-generalist', templateId: 'open-ocean', zoneMode: 'normal' }));
    e1.stepTicks(40);
    worlds.push(e1.getState());
    worlds.push(createDemoWorld('hypermutation', new Mulberry32(2)));
    worlds.push(createDemoWorld('crisis-multicellular', new Mulberry32(3)));

    for (const w of worlds) {
      const s = computeWorldSummary(w);
      expect(Number.isFinite(s.diversityIndex) && s.diversityIndex >= 0).toBe(true);
      expect(Number.isFinite(s.meanCells) && s.meanCells >= 0).toBe(true);
      expect(Number.isFinite(s.multicellularCount) && s.multicellularCount >= 0).toBe(true);
      expect(Number.isFinite(s.neuralComplexity) && s.neuralComplexity >= 0).toBe(true);
      expect(Number.isFinite(s.totalBiomass) && s.totalBiomass >= 0).toBe(true);

      const snap = e1.getRenderSnapshot();
      expect(snap.organisms.length).toBeLessThanOrEqual(1200);
      expect(Number.isFinite(snap.backgroundTotalCount)).toBe(true);
      expect(Number.isFinite(snap.ecologyStats.meanNutrients)).toBe(true);
    }

    // LOD budget enforces detailed cap while background pools absorb overflow lives.
    const le = new SimulationEngine(new Mulberry32(123));
    const lw = le.start({ presetId: 'bacteria-rapid', templateId: 'sunlit-reef', zoneMode: 'normal' });
    lw.targetDetailBudget = 120;
    lw.backgroundSimulationRatio = 0.8;
    le.stepTicks(80);
    expect(lw.organisms.length).toBeLessThanOrEqual(200);
    expect(Number.isFinite(computeWorldSummary(lw).totalBiomass)).toBe(true);
  });

  it('handles pause, speed, accumulator tick, selection, presets and imported organism provenance', () => {
    const engine = new SimulationEngine(new Mulberry32(2024));
    const w = engine.start({ presetId: 'eukaryote-generalist', templateId: 'open-ocean', zoneMode: 'normal' });
    const target = w.organisms[3]!;

    engine.execute({ type: 'select-organism', id: target.id });
    expect(engine.getSelectedOrganism()?.id).toBe(target.id);

    engine.execute({ type: 'pause', paused: true });
    const pausedTick = w.tick;
    engine.tick(1000);
    expect(w.tick).toBe(pausedTick);
    engine.execute({ type: 'step-ticks', ticks: 3 });
    expect(w.tick).toBe(pausedTick + 3);
    engine.execute({ type: 'pause', paused: false });

    engine.execute({ type: 'set-speed', speed: 10 });
    expect(w.speedMultiplier).toBe(10);
    const beforeTickCall = w.tick;
    engine.tick(100);
    expect(w.tick).toBeGreaterThan(beforeTickCall);
    engine.execute({ type: 'set-speed', speed: 0.5 });

    engine.execute({ type: 'environment', patch: { learningMode: 'actor-critic', nutrientRichness: 0.7 } });
    expect(w.organisms[0]!.brain.config.mode).toBe('actor-critic');
    expect(w.settings.environment.nutrientRichness).toBe(0.7);

    const saved = engine.execute({ type: 'save-preset', name: '自定义掠食者', description: '测试保存的预设', organismId: target.id }) as { id: string };
    expect(w.savedPresets.length).toBe(1);
    const spawned = engine.execute({ type: 'spawn-preset', presetId: saved.id }) as Organism | null;
    expect(spawned).not.toBeNull();

    const countBeforeImport = w.settings.zoneMeta.externalImportCount;
    const imported = engine.execute({ type: 'spawn-imported-organism', organism: structuredClone(target) }) as Organism;
    expect(imported.id).not.toBe(target.id);
    expect(w.settings.zoneMeta.externalImportCount).toBe(countBeforeImport + 1);
    expect(w.settings.zoneMeta.origin).toBe('imported');
    expect(w.settings.zoneMeta.sandboxModified).toBe(false);
    expect(computeWorldSummary(w).totalBiomass).toBeGreaterThan(0);
  });

  it('advanceGenerations returns exact property name completedGenerations and demo crises contain vulnerable and diverse multicellular life', () => {
    const engine = new SimulationEngine(new Mulberry32(14));
    engine.start({ presetId: 'bacteria-rapid', templateId: 'sunlit-reef', zoneMode: 'normal' });
    const r = engine.advanceGenerations(2);
    expect(typeof r.completedGenerations).toBe('number');
    expect(r.completedGenerations).toBe(2);
    expect(r.summary.length).toBeGreaterThan(10);

    const crisis = createDemoWorld('crisis-multicellular', new Mulberry32(15));
    const summary = computeWorldSummary(crisis);
    expect(summary.multicellularCount).toBeGreaterThan(0);
    expect(Object.keys(crisis.species).length).toBeGreaterThanOrEqual(1);
    expect(crisis.settings.zoneMeta.sandboxModified).toBe(false);
  });
});

function buildMaleViaCollect(engine: SimulationEngine, w: WorldState): string {
  for (const org of w.organisms) {
    engine.execute({ type: 'collect-gamete', organismId: org.id });
    const s = w.gameteBank.find((g) => g.kind === 'sperm');
    if (s) return s.id;
  }
  return w.gameteBank[0]?.id ?? 'missing';
}
