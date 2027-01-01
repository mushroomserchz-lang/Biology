import { describe, expect, it, vi } from 'vitest';
import { GENE_OPCODES, RARITY_LEVELS, STANDARD_CODON_TABLE, TRAIT_NAMES } from '@biology/shared';
import type { DslRuleGraph, GeneInstruction, Genome, MutationOptions, RandomSource } from '@biology/shared';
import {
  CODING_SEQUENCE_OFFSET,
  applyInstructionProgram,
  applyMacroAdjustment,
  compileRuleGraphToGene,
  createBlueprintFromInstructions,
  createBuiltinGeneLibrary,
  createGameteFromGenome,
  createStarterGenome,
  editBaseSequence,
  encodeGeneSegment,
  estimateReproductiveIsolation,
  expressGenome,
  fertilizeGametes,
  findAndDecodeGenes,
  generateMutantGeneCard,
  genomeFingerprint,
  injectBlueprintIntoGenome,
  listStarterGenomePresets,
  measureGeneticDistance,
  mutateGenome,
  programBlueprintFromSequence,
  runCellViabilityTest,
  validateBaseSequence
} from '../index';
import { createTestRng } from './testRng';

const PRESET_IDS = [
  'archaea-extremophile',
  'bacteria-rapid',
  'eukaryote-generalist',
  'cyanobacteria-photon',
  'protozoa-predator',
  'colonial-progenitor'
];

function l1Diff(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) sum += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return sum;
}

function silentOptions(generation: number): MutationOptions {
  return { baseRate: 0.0002, uvIntensity: 0, radiationLevel: 0, chemicalMutagenLevel: 0, viralLoad: 0, generation };
}

function buildRuleGraph(signal = 'nutrientLevel', target = 'metabolism'): DslRuleGraph {
  return {
    id: `graph_${signal}_${target}`,
    name: `${signal} to ${target}`,
    version: 1,
    description: 'Test rule mapping signal to trait',
    nodes: [
      { id: 's1', kind: 'signal', label: signal, position: { x: 0, y: 0 }, config: { signal } },
      { id: 'c1', kind: 'constant', label: 'scale', position: { x: 0, y: 80 }, config: { value: 2 } },
      { id: 'm1', kind: 'math', label: 'multiply', position: { x: 150, y: 0 }, config: { op: 'mul' } },
      { id: 'cmp', kind: 'compare', label: 'gt', position: { x: 150, y: 120 }, config: { op: 'gt' } },
      { id: 'o1', kind: 'output', label: 'trait out', position: { x: 300, y: 0 }, config: { target, mode: 'add', scale: 1 } },
      { id: 'o2', kind: 'output', label: 'cond out', position: { x: 300, y: 120 }, config: { target: 'repair', mode: 'add', scale: 0.2 } }
    ],
    edges: [
      { id: 'e1', source: 's1', target: 'm1' },
      { id: 'e2', source: 'c1', target: 'm1' },
      { id: 'e3', source: 'm1', target: 'o1' },
      { id: 'e4', source: 's1', target: 'cmp' },
      { id: 'e5', source: 'c1', target: 'cmp' },
      { id: 'e6', source: 'cmp', target: 'o2' }
    ]
  };
}

describe('Starter genome presets and fingerprints', () => {
  it('lists the six required preset IDs', () => {
    const ids = listStarterGenomePresets().map((p) => p.id);
    for (const id of PRESET_IDS) expect(ids).toContain(id);
    expect(ids.length).toBe(6);
  });

  it('generates 2..6 chromosomes, 6000..18000bp on homolog 0, and 5..16 cassettes per preset', () => {
    for (const preset of listStarterGenomePresets()) {
      for (let seed = 1; seed <= 4; seed += 1) {
        const genome = createStarterGenome(preset.id, createTestRng(seed * 977), `lineage-${preset.id}-${seed}`);
        expect(genome.chromosomes.length).toBeGreaterThanOrEqual(2);
        expect(genome.chromosomes.length).toBeLessThanOrEqual(6);
        for (const chrom of genome.chromosomes) {
          expect(chrom.homologs.length).toBeGreaterThanOrEqual(1);
          expect(chrom.homologs.length).toBeLessThanOrEqual(8);
          expect(chrom.homologs[0]).toMatch(/^[ATCG]+$/);
        }
        const homolog0Bp = genome.chromosomes.reduce((sum, c) => sum + c.homologs[0]!.length, 0);
        expect(homolog0Bp).toBeGreaterThanOrEqual(6000);
        expect(homolog0Bp).toBeLessThanOrEqual(18000);
        expect(homolog0Bp).toBeGreaterThanOrEqual(preset.basePairRange[0]);
        expect(homolog0Bp).toBeLessThanOrEqual(preset.basePairRange[1]);

        const homolog0Genes = genome.chromosomes.reduce(
          (sum, c) => sum + findAndDecodeGenes(c.homologs[0]!, c.id).length,
          0
        );
        expect(homolog0Genes).toBeGreaterThanOrEqual(5);
        expect(homolog0Genes).toBeLessThanOrEqual(16);
        expect(genome.lineageId).toBe(`lineage-${preset.id}-${seed}`);
        expect(genome.replicationFidelity).toBeGreaterThan(0.95);

        const expr = expressGenome(genome);
        expect(expr.dnaLength).toBeGreaterThanOrEqual(homolog0Bp);
        expect(expr.genes.length).toBeGreaterThanOrEqual(5);
        expect(Number.isFinite(expr.proteinProfile.averageFoldingEfficiency)).toBe(true);
        expect(Number.isFinite(expr.expressionCost)).toBe(true);
      }
    }
  });

  it('produces deterministic 16-char hex FNV-1a fingerprints sensitive to sequence and order', () => {
    const a = createStarterGenome('bacteria-rapid', createTestRng(12), 'lin');
    const a2 = createStarterGenome('bacteria-rapid', createTestRng(12), 'lin');
    expect(genomeFingerprint(a)).toMatch(/^[0-9a-f]{16}$/);
    expect(genomeFingerprint(a)).toBe(genomeFingerprint(a2));

    const edited = editBaseSequence(a, {
      type: 'set-base',
      chromosomeId: a.chromosomes[0]!.id,
      position: 10,
      value: a.chromosomes[0]!.homologs[0]![10] === 'A' ? 'T' : 'A'
    }).genome;
    expect(genomeFingerprint(edited)).not.toBe(genomeFingerprint(a));

    const reordered: Genome = { ...a, chromosomes: [...a.chromosomes].reverse() };
    if (a.chromosomes.length > 1) expect(genomeFingerprint(reordered)).not.toBe(genomeFingerprint(a));
  });
});

describe('Mutations, direct base editing, and macro adjustments', () => {
  it('mutates with mostly neutral or mildly deleterious outcomes and bounded fidelity/generation updates', () => {
    const base = createStarterGenome('bacteria-rapid', createTestRng(44), 'mut-lineage');
    const beforeFingerprint = genomeFingerprint(base);
    const events = [];
    let lethalCount = 0;
    let positiveFitness = 0;
    for (let seed = 1; seed <= 25; seed += 1) {
      const res = mutateGenome(
        base,
        { baseRate: 0.0006, uvIntensity: 0.3, radiationLevel: 0.15, chemicalMutagenLevel: 0.2, viralLoad: 0.2, generation: 4 },
        createTestRng(seed * 31)
      );
      events.push(...res.events);
      lethalCount += res.events.filter((e) => e.lethal).length;
      if (res.fitnessDeltaEstimate > 0) positiveFitness += 1;
      expect(res.genome.generation).toBe(4);
      expect(res.genome.replicationFidelity).toBeGreaterThan(0.8);
      expect(res.genome.replicationFidelity).toBeLessThanOrEqual(0.9999);
      expect(Math.abs(res.fitnessDeltaEstimate)).toBeLessThanOrEqual(1);
    }
    expect(events.length).toBeGreaterThan(20);
    const neutralFraction = events.filter((e) => e.neutral).length / events.length;
    expect(neutralFraction).toBeGreaterThan(0.4);
    expect(lethalCount / events.length).toBeLessThan(0.4);
    expect(genomeFingerprint(base)).toBe(beforeFingerprint);
  });

  it('applies biochemical mutagen biases: UV transitions, chemical transversions, radiation indels, rare aneuploidy', () => {
    const base = createStarterGenome('bacteria-rapid', createTestRng(91), 'bias');
    let uvTransitions = 0;
    let uvSubTotal = 0;
    let chemTransversions = 0;
    let chemSubTotal = 0;
    let radIndels = 0;

    for (let seed = 1; seed <= 20; seed += 1) {
      const uv = mutateGenome(base, { ...silentOptions(1), baseRate: 0, uvIntensity: 6 }, createTestRng(seed));
      for (const ev of uv.events) {
        if (ev.cause !== 'uv' || ev.type !== 'substitution') continue;
        const match = ev.summary.match(/Base substitution ([ACGT])->([ACGT])/);
        if (!match) continue;
        uvSubTotal += 1;
        const from = match[1]!;
        const to = match[2]!;
        const isTransition = (from === 'C' && to === 'T') || (from === 'T' && to === 'C') || (from === 'A' && to === 'G') || (from === 'G' && to === 'A');
        if (isTransition) uvTransitions += 1;
      }

      const chem = mutateGenome(base, { ...silentOptions(1), baseRate: 0, chemicalMutagenLevel: 6 }, createTestRng(seed + 100));
      for (const ev of chem.events) {
        if (ev.cause !== 'chemical' || ev.type !== 'substitution') continue;
        const match = ev.summary.match(/Base substitution ([ACGT])->([ACGT])/);
        if (!match) continue;
        chemSubTotal += 1;
        const pyr = (b: string) => b === 'C' || b === 'T';
        if (pyr(match[1]!) !== pyr(match[2]!)) chemTransversions += 1;
      }

      const rad = mutateGenome(base, { ...silentOptions(1), baseRate: 0, radiationLevel: 3 }, createTestRng(seed + 200));
      radIndels += rad.events.filter((e) => e.type === 'insertion' || e.type === 'deletion').length;
    }

    expect(uvSubTotal).toBeGreaterThan(20);
    expect(uvTransitions / uvSubTotal).toBeGreaterThan(0.6);
    expect(chemSubTotal).toBeGreaterThan(20);
    expect(chemTransversions / chemSubTotal).toBeGreaterThan(0.85);
    expect(radIndels).toBeGreaterThan(5);

    let aneuploidyEvents = 0;
    for (let seed = 0; seed < 120; seed += 1) {
      const lowFidelity = { ...base, replicationFidelity: 0.7 };
      const res = mutateGenome(lowFidelity, { ...silentOptions(2), baseRate: 0.0001, radiationLevel: 4 }, createTestRng(seed + 10));
      aneuploidyEvents += res.events.filter((e) => e.type === 'aneuploidy').length;
      for (const chrom of res.genome.chromosomes) expect(chrom.homologs.length).toBeLessThanOrEqual(8);
    }
    expect(aneuploidyEvents).toBeGreaterThan(0);
  });

  it('distinguishes coding substitutions, synonymous silent changes, missense changes, and frameshifts via re-expression', () => {
    const instructions: GeneInstruction[] = [
      { opcode: GENE_OPCODES.METABOLIZE, target: 0, operand: 0.4 },
      { opcode: GENE_OPCODES.ADD_TRAIT, target: 6, operand: 0.6 },
      { opcode: GENE_OPCODES.ADD_TRAIT, target: 12, operand: 0.2 }
    ];
    const cassette = encodeGeneSegment({ instructions, promoterStrength: 1.0, trigger: 'constitutive' });
    const seq = 'GCGATCGATCG' + cassette + 'GCGCGATCGATCG';
    const genome: Genome = {
      chromosomes: [{ id: 'ch_1', label: 'c', homologs: [seq] }],
      epigenetics: [],
      replicationFidelity: 0.99,
      lineageId: 'l',
      generation: 0
    };
    const gene = findAndDecodeGenes(seq, 'ch_1')[0]!;
    const codingStart = gene.start + CODING_SEQUENCE_OFFSET;
    const originalFinger = genomeFingerprint(genome);

    // Locate a codon-A opcode substitution that changes decoded instructions and expressed traits.
    let opcodeEdit: ReturnType<typeof editBaseSequence> | null = null;
    for (let pos = codingStart; pos < codingStart + 3 && !opcodeEdit; pos += 1) {
      for (const b of ['A', 'C', 'G', 'T']) {
        if (b === seq[pos]) continue;
        const candidate = editBaseSequence(genome, { type: 'set-base', chromosomeId: 'ch_1', homologIndex: 0, position: pos, value: b });
        const afterGenes = findAndDecodeGenes(candidate.genome.chromosomes[0]!.homologs[0]!, 'ch_1');
        if (afterGenes.length === 1 && JSON.stringify(afterGenes[0]!.instructions) !== JSON.stringify(instructions)) {
          if (l1Diff(expressGenome(candidate.genome).traits.values, expressGenome(genome).traits.values) > 0.01) {
            opcodeEdit = candidate;
            break;
          }
        }
      }
    }
    expect(opcodeEdit).not.toBeNull();
    expect(genomeFingerprint(genome)).toBe(originalFinger);
    expect(l1Diff(expressGenome(opcodeEdit!.genome).traits.values, expressGenome(genome).traits.values)).toBeGreaterThan(0.01);

    // Find a synonymous codon-3rd-base substitution (protein amino acid unchanged) in operand codon.
    let synonymousFound = false;
    for (let instrIdx = 0; instrIdx < 3 && !synonymousFound; instrIdx += 1) {
      const thirdBasePos = codingStart + instrIdx * 9 + 8;
      const oldCodon = seq.slice(thirdBasePos - 2, thirdBasePos + 1);
      const oldAA = STANDARD_CODON_TABLE[oldCodon];
      for (const b of ['A', 'C', 'G', 'T']) {
        if (b === seq[thirdBasePos]) continue;
        const newAA = STANDARD_CODON_TABLE[oldCodon.slice(0, 2) + b];
        if (newAA === oldAA && oldAA !== '*') {
          const res = editBaseSequence(genome, { type: 'set-base', chromosomeId: 'ch_1', homologIndex: 0, position: thirdBasePos, value: b });
          const traitShift = l1Diff(expressGenome(res.genome).traits.values, expressGenome(genome).traits.values);
          expect(res.events[0]!.neutral).toBe(true);
          expect(res.events[0]!.lethal).toBe(false);
          expect(traitShift).toBeLessThan(0.15);
          synonymousFound = true;
          break;
        }
      }
    }
    expect(synonymousFound).toBe(true);

    // Non-coding intergenic substitution outside promoters is neutral with unchanged expression.
    const intergenicRes = editBaseSequence(genome, { type: 'set-base', chromosomeId: 'ch_1', homologIndex: 0, position: 1, value: seq[1] === 'A' ? 'C' : 'A' });
    expect(intergenicRes.events[0]!.neutral).toBe(true);
    expect(expressGenome(intergenicRes.genome).traits.values).toEqual(expressGenome(genome).traits.values);

    // Missense coding substitution on amino acid changing bases is non-neutral.
    let missenseFound = false;
    for (let rel = 0; rel < gene.codingSequence.length - 2 && !missenseFound; rel += 3) {
      const pos = codingStart + rel;
      const oldAA = STANDARD_CODON_TABLE[seq.slice(pos, pos + 3)];
      for (const b of ['A', 'C', 'G', 'T']) {
        if (b === seq[pos]) continue;
        const newAA = STANDARD_CODON_TABLE[b + seq.slice(pos + 1, pos + 3)];
        if (newAA && newAA !== oldAA && newAA !== '*') {
          const res = editBaseSequence(genome, { type: 'set-base', chromosomeId: 'ch_1', homologIndex: 0, position: pos, value: b });
          const changesTraitOrInstr = res.events[0]!.neutral === false;
          if (changesTraitOrInstr) {
            expect(res.notes.some((n) => n.includes('Modified gene') || n.includes('Lost gene'))).toBe(true);
            missenseFound = true;
            break;
          }
        }
      }
    }
    expect(missenseFound).toBe(true);

    // 1 bp frameshift deletion inside coding scrambles downstream reading frame severely.
    const fsRes = editBaseSequence(genome, { type: 'delete', chromosomeId: 'ch_1', homologIndex: 0, position: codingStart + 4, end: codingStart + 5 });
    expect(fsRes.events[0]!.neutral).toBe(false);
    expect(fsRes.notes.some((n) => n.toLowerCase().includes('frameshift') || n.toLowerCase().includes('reading frame'))).toBe(true);
    const fsShift = l1Diff(expressGenome(fsRes.genome).traits.values, expressGenome(genome).traits.values);
    const synRes = editBaseSequence(genome, { type: 'insert', chromosomeId: 'ch_1', homologIndex: 0, position: 1, value: 'G' });
    expect(fsShift).toBeGreaterThan(l1Diff(expressGenome(synRes.genome).traits.values, expressGenome(genome).traits.values));
  });

  it('validates/coerces invalid bases and supports all six BaseEdit types plus cassette injection', () => {
    const base = createStarterGenome('eukaryote-generalist', createTestRng(21), 'edit');
    const origFinger = genomeFingerprint(base);
    const chromId = base.chromosomes[0]!.id;
    const homLen = base.chromosomes[0]!.homologs[0]!.length;

    const invalid = editBaseSequence(base, { type: 'set-base', chromosomeId: chromId, position: 5, value: 'Z' });
    expect(invalid.events).toHaveLength(1);
    expect(invalid.notes.some((n) => n.toLowerCase().includes('coerced'))).toBe(true);
    expect(validateBaseSequence(invalid.genome.chromosomes[0]!.homologs[0]!).valid).toBe(true);

    const ops = [
      editBaseSequence(base, { type: 'replace-range', chromosomeId: chromId, position: 20, end: 30, value: 'AAAATTTT' }),
      editBaseSequence(base, { type: 'insert', chromosomeId: chromId, position: 15, value: 'ATGC' }),
      editBaseSequence(base, { type: 'delete', chromosomeId: chromId, position: 15, end: 20 }),
      editBaseSequence(base, { type: 'replace-homolog', chromosomeId: chromId, homologIndex: 1, value: base.chromosomes[0]!.homologs[1]!.slice(0, 2000) })
    ];
    for (const res of ops) {
      expect(res.events.length).toBe(1);
      expect(res.events[0]!.cause).toBe('player');
      expect(res.notes.length).toBeGreaterThan(0);
    }

    const cassette = encodeGeneSegment({
      instructions: [{ opcode: GENE_OPCODES.PHOTOSYNTHESIZE, target: 12, operand: 0.6 }],
      promoterStrength: 1.0,
      trigger: 'light'
    });
    const appended = editBaseSequence(base, { type: 'append-cassette', chromosomeId: chromId, homologIndex: 0, segment: cassette });
    expect(appended.genome.chromosomes[0]!.homologs[0]!.length).toBeGreaterThan(homLen);
    expect(appended.genome.chromosomes[0]!.homologs[0]!.endsWith(cassette)).toBe(true);
    const beforeGenes0 = findAndDecodeGenes(base.chromosomes[0]!.homologs[0]!, chromId).length;
    const afterGenes0 = findAndDecodeGenes(appended.genome.chromosomes[0]!.homologs[0]!, chromId).length;
    expect(afterGenes0).toBe(beforeGenes0 + 1);
    expect(expressGenome(appended.genome).traits.values).not.toEqual(expressGenome(base).traits.values);

    const newHomologAppend = editBaseSequence(base, { type: 'append-cassette', chromosomeId: chromId, homologIndex: 2, segment: cassette });
    expect(newHomologAppend.genome.chromosomes[0]!.homologs.length).toBe(3);
    expect(newHomologAppend.genome.chromosomes[0]!.homologs[2]!.endsWith(cassette)).toBe(true);
    expect(genomeFingerprint(base)).toBe(origFinger);

    const parentCard = createBuiltinGeneLibrary()[3]!;
    const injectedAll = injectBlueprintIntoGenome(base, parentCard, chromId);
    const chromAfterAll = injectedAll.genome.chromosomes.find((c) => c.id === chromId)!;
    expect(chromAfterAll.homologs.every((h) => h.includes(parentCard.dnaSegment))).toBe(true);
    expect(injectedAll.addedRange.end - injectedAll.addedRange.start).toBeGreaterThan(parentCard.dnaSegment.length);
    expect((injectedAll.addedRange.end - injectedAll.addedRange.start - parentCard.dnaSegment.length) % 3).toBe(0);

    const injectedSingle = injectBlueprintIntoGenome(base, parentCard, chromId, 0);
    const chromSingle = injectedSingle.genome.chromosomes.find((c) => c.id === chromId)!;
    expect(chromSingle.homologs[0]).toContain(parentCard.dnaSegment);
    expect(chromSingle.homologs[1]).toBe(base.chromosomes.find((c) => c.id === chromId)!.homologs[1]);
  });

  it('applies all 10 macro kinds via real DNA substitutions that shift re-expressed target traits', () => {
    const kinds = ['metabolism', 'size', 'division', 'adhesion', 'motility', 'defense', 'sensory', 'reproduction', 'repair', 'longevity'] as const;
    const primaryTraitByKind: Record<(typeof kinds)[number], string> = {
      metabolism: 'metabolism',
      size: 'growth',
      division: 'division',
      adhesion: 'adhesion',
      motility: 'motilityFlagella',
      defense: 'armor',
      sensory: 'lightSensitivity',
      reproduction: 'matingDrive',
      repair: 'repair',
      longevity: 'longevity'
    };
    const base = createStarterGenome('eukaryote-generalist', createTestRng(101), 'macro');
    const baseFinger = genomeFingerprint(base);
    const baseExpr = expressGenome(base);

    for (const kind of kinds) {
      for (const delta of [-0.8, 0.8]) {
        const out = applyMacroAdjustment(base, { kind, delta }, createTestRng(Math.round(Math.abs(delta) * 1000) + kind.length * 7));
        expect(out.appliedEdits.length).toBeGreaterThan(0);
        expect(out.sideEffects.length).toBeGreaterThan(0);
        expect(genomeFingerprint(out.genome)).not.toBe(baseFinger);

        for (const rec of out.appliedEdits) {
          expect(rec.before).not.toBe(rec.after);
          expect(rec.before.length).toBe(rec.after.length);
          const origSeq = base.chromosomes.find((c) => c.id === rec.chromosomeId)!.homologs.find((h) => h.slice(rec.position, rec.position + rec.before.length) === rec.before)!;
          expect(origSeq).toBeDefined();
        }

        const afterExpr = expressGenome(out.genome);
        expect(afterExpr).not.toEqual(baseExpr);
        const idx = TRAIT_NAMES.indexOf(primaryTraitByKind[kind] as (typeof TRAIT_NAMES)[number]);
        const diff = afterExpr.traits.values[idx]! - baseExpr.traits.values[idx]!;
        if (delta > 0) expect(diff).toBeGreaterThan(0.02);
        else expect(diff).toBeLessThan(-0.02);
      }
    }
    expect(genomeFingerprint(base)).toBe(baseFinger);
  });
});

describe('Meiosis, fertilization, genetic distance, and reproductive isolation', () => {
  it('creates haploid gametes via crossovers and independent assortment, handling unequal homolog lengths', () => {
    const genome = createStarterGenome('eukaryote-generalist', createTestRng(55), 'repro');
    const noRecomb = createGameteFromGenome(genome, 'sperm', createTestRng(1), 0);
    expect(noRecomb.crossovers).toBe(0);
    expect(noRecomb.gameteGenome.chromosomes.every((c) => c.homologs.length === 1)).toBe(true);

    const withRecomb = createGameteFromGenome(genome, 'ovum', createTestRng(77), 1);
    expect(withRecomb.crossovers).toBeGreaterThan(0);
    expect(withRecomb.gameteGenome.chromosomes.every((c) => c.homologs.length === 1)).toBe(true);
    expect(withRecomb.gameteGenome.generation).toBe(genome.generation + 1);

    const mosaicFound = genome.chromosomes.some((c, i) => {
      const g = withRecomb.gameteGenome.chromosomes[i]!.homologs[0]!;
      return g !== c.homologs[0] && g !== c.homologs[1];
    });
    expect(mosaicFound).toBe(true);

    const uneven: Genome = {
      ...genome,
      chromosomes: [{ id: 'u1', label: 'u', homologs: ['ATCG'.repeat(50), 'CGTA'.repeat(120)] }]
    };
    const uGamete = createGameteFromGenome(uneven, 'sperm', createTestRng(3), 1);
    expect(uGamete.gameteGenome.chromosomes[0]!.homologs[0]!.length).toBeGreaterThan(50);
  });

  it('combines homologs in fertilization, handles polyploidy and mismatch reporting honestly', () => {
    const g = createStarterGenome('eukaryote-generalist', createTestRng(56), 'fert');
    const sperm = createGameteFromGenome(g, 'sperm', createTestRng(11), 1).gameteGenome;
    const ovum = createGameteFromGenome(g, 'ovum', createTestRng(12), 1).gameteGenome;
    const zygote = fertilizeGametes(sperm, ovum, createTestRng(13));
    expect(zygote.compatible).toBe(true);
    expect(zygote.chromosomeMismatches).toBe(0);
    expect(zygote.genome.chromosomes.every((c) => c.homologs.length === 2)).toBe(true);
    expect(zygote.genome.generation).toBe(Math.max(sperm.generation, ovum.generation) + 1);

    const polyploid = fertilizeGametes(sperm, ovum, createTestRng(14));
    const unreducedMale: Genome = {
      ...sperm,
      chromosomes: sperm.chromosomes.map((c) => ({ ...c, homologs: [...c.homologs, ...c.homologs] }))
    };
    expect(polyploid.genome.chromosomes.every((c) => c.homologs.length === 2)).toBe(true);
    const tetraploid = fertilizeGametes(unreducedMale, { ...ovum, chromosomes: unreducedMale.chromosomes.map((c) => ({ ...c })) }, createTestRng(15));
    expect(tetraploid.genome.chromosomes.every((c) => c.homologs.length === 4)).toBe(true);

    const mismatch = fertilizeGametes(unreducedMale, ovum, createTestRng(16));
    expect(mismatch.chromosomeMismatches).toBeGreaterThan(0);

    const severe = fertilizeGametes(g, { ...sperm, chromosomes: sperm.chromosomes.slice(0, 1) }, createTestRng(17));
    expect(severe.compatible).toBe(false);
    expect(severe.chromosomeMismatches).toBeGreaterThan(0);
  });

  it('measures genetic distance in [0,2] with 0 for identical and flags isolation appropriately', () => {
    const a = createStarterGenome('eukaryote-generalist', createTestRng(71), 'a');
    const close = mutateGenome(a, silentOptions(1), createTestRng(72)).genome;
    const distant: Genome = {
      ...createStarterGenome('cyanobacteria-photon', createTestRng(73), 'b'),
      chromosomes: []
    };
    const distSelf = measureGeneticDistance(a, a);
    const distClose = measureGeneticDistance(a, close);
    const distFar = measureGeneticDistance(a, distant);
    expect(distSelf).toBe(0);
    expect(distClose).toBeLessThan(distFar);
    for (const d of [distSelf, distClose, distFar]) {
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(2);
    }

    const isoClose = estimateReproductiveIsolation(a, close);
    expect(isoClose.reproductivelyIsolated).toBe(false);
    expect(isoClose.compatibilityScore).toBeGreaterThan(0.5);

    const isoFar = estimateReproductiveIsolation(a, distant);
    expect(isoFar.reproductivelyIsolated).toBe(true);
    expect(isoFar.compatibilityScore).toBeLessThan(0.25);
  });
});

describe('Gene cards, built-in library, and custom rule DSL compilation', () => {
  it('keeps blueprint DNA and summaries consistent from instructions and raw sequences', () => {
    const instructions = [
      { opcode: GENE_OPCODES.FLAGELLA_FORCE, target: 6, operand: 0.5 },
      { opcode: GENE_OPCODES.SENSE_LIGHT, target: 24, operand: 0.25 }
    ];
    const card = createBlueprintFromInstructions({
      name: 'Flagellar Phototaxis',
      description: 'Swim toward light',
      instructions,
      rarity: 'adaptive',
      origin: 'custom',
      originZone: 'special',
      promoterStrength: 0.75,
      trigger: 'light'
    });
    expect(card.dnaSegment).toMatch(/^[ATCG]+$/);
    const decoded = findAndDecodeGenes(card.dnaSegment, 'c')[0]!;
    expect(card.summary).toEqual(decoded.summary);
    expect(decoded.instructions).toEqual(instructions);

    const partial = programBlueprintFromSequence('Raw Partial', 'partial test', 'ATGGCTTTGGGCCCAAAT', 'common', 'market', 'normal');
    expect(partial.summary.summary.length).toBeGreaterThan(10);
    expect(partial.summary.tags).toContain('partial-cassette');
    expect(partial.summary.expressionCost).toBeGreaterThan(0);
  });

  it('provides >= 28 distinct built-in gene cards spanning rarities and biological roles', () => {
    const lib = createBuiltinGeneLibrary();
    expect(lib.length).toBeGreaterThanOrEqual(28);
    expect(new Set(lib.map((b) => b.id)).size).toBe(lib.length);
    expect(new Set(lib.map((b) => b.dnaSegment)).size).toBe(lib.length);

    const rarities = new Set(lib.map((b) => b.rarity));
    for (const r of RARITY_LEVELS) expect(rarities.has(r)).toBe(true);

    const allTags = new Set(lib.flatMap((b) => b.summary.tags));
    for (const expectedTag of ['photosynthesis', 'motility', 'armor', 'toxin', 'neural', 'sensory', 'repair', 'hgt', 'symbiosis', 'camouflage', 'bioluminescence', 'multicellular']) {
      expect(allTags.has(expectedTag)).toBe(true);
    }

    for (const card of lib) {
      expect(validateBaseSequence(card.dnaSegment).valid).toBe(true);
      const genes = findAndDecodeGenes(card.dnaSegment, 'card');
      expect(genes.length).toBeGreaterThanOrEqual(1);
      expect(card.summary.instructionCount).toBe(genes[0]!.instructions.length);
      expect(card.origin).toBe('natural');
    }
  });

  it('generates distinct mutant cards with decoded summaries and rarity escalation', () => {
    const parent = createBuiltinGeneLibrary()[0]!;
    const mutant = generateMutantGeneCard(parent, createTestRng(99));
    expect(mutant.dnaSegment).not.toBe(parent.dnaSegment);
    expect(validateBaseSequence(mutant.dnaSegment).valid).toBe(true);
    expect(mutant.summary.instructionCount).toBeGreaterThanOrEqual(0);
    expect(mutant.name).toContain(parent.name);

    const boosted = generateMutantGeneCard(parent, createTestRng(100), 5);
    expect(boosted.rarity).toBe('singularity');
  });

  it('compiles diverse custom rule graphs into valid, expressive DNA instructions approximating graph behavior', () => {
    const baseGenome = createStarterGenome('eukaryote-generalist', createTestRng(202), 'rule-target');
    const g1 = compileRuleGraphToGene(buildRuleGraph('nutrientLevel', 'metabolism'), { targetOrganismGenome: baseGenome });
    const g2 = compileRuleGraphToGene(buildRuleGraph('lightLevel', 'photosynthesis'));

    for (const out of [g1, g2]) {
      expect(out.result.success).toBe(true);
      expect(out.blueprint).not.toBeNull();
      expect(out.blueprint!.origin).toBe('custom');
      expect(validateBaseSequence(out.result.dnaSequence).valid).toBe(true);
      expect(out.result.codingSequence).toBe(out.result.dnaSequence);
      expect(out.result.codingSequence.length % 9).toBe(0);
      expect(out.result.instructionCount).toBe(out.instructions.length);
      expect(out.result.instructionCount).toBeGreaterThan(0);
      expect(out.result.instructionCount).toBeLessThanOrEqual(128);
      expect(out.result.expressionCost).toBeGreaterThan(0);
      expect(out.result.summary.length).toBeGreaterThan(0);
      expect(out.blueprint!.summary.instructionCount).toBe(out.instructions.length);

      const decodedFromBlueprint = findAndDecodeGenes(out.blueprint!.dnaSegment, 'ch')[0];
      expect(decodedFromBlueprint).toBeDefined();
      expect(decodedFromBlueprint!.instructions).toEqual(out.instructions);
      expect(out.blueprint!.summary).toEqual(decodedFromBlueprint!.summary);
    }
    expect(g1.result.codingSequence).not.toBe(g2.result.codingSequence);

    // Approximation over input conditions: metabolism graph responds to nutrientLevel but not lightLevel.
    const metabIdx = TRAIT_NAMES.indexOf('metabolism');
    const runScenario = (nutrient: number, light: number) => {
      const base = new Array(64).fill(2);
      return applyInstructionProgram(g1.instructions, base, {
        nutrientLevel: nutrient,
        lightLevel: light,
        temperature: 0.5,
        toxinLevel: 0.1,
        crowdDensity: 0.2,
        damageLevel: 0.05
      }).traits[metabIdx]!;
    };
    expect(runScenario(0.95, 0.5)).toBeGreaterThan(runScenario(0.05, 0.5));

    const viability = runCellViabilityTest(g1.blueprint!.dnaSegment, baseGenome, 160, createTestRng(5));
    expect(viability.survivedTicks).toBeGreaterThan(0);
    expect(viability.survivedTicks).toBeLessThanOrEqual(160);
    expect(viability.homeostasisScore).toBeGreaterThanOrEqual(0);
    expect(viability.homeostasisScore).toBeLessThanOrEqual(1);
    expect(Number.isFinite(viability.finalEnergy)).toBe(true);
    expect(viability.notes.length).toBeGreaterThan(1);
    expect(typeof viability.viable).toBe('boolean');

    // Invalid graph fails honestly with issues and no blueprint.
    const cyclic: DslRuleGraph = {
      ...buildRuleGraph(),
      edges: [
        ...buildRuleGraph().edges,
        { id: 'loop', source: 'o1', target: 'm1' }
      ]
    };
    const bad = compileRuleGraphToGene(cyclic);
    expect(bad.result.success).toBe(false);
    expect(bad.blueprint).toBeNull();
    expect(bad.result.issues.length).toBeGreaterThan(0);
  });

  it('runs virtual cell viability tests that pass normal segments and explain overload failures', () => {
    const goodSegment = encodeGeneSegment({
      instructions: [
        { opcode: GENE_OPCODES.METABOLIZE, target: 0, operand: 0.6 },
        { opcode: GENE_OPCODES.OSMOREGULATE, target: 58, operand: 0.4 },
        { opcode: GENE_OPCODES.REPAIR_DNA, target: 5, operand: 0.3 }
      ],
      promoterStrength: 0.5,
      trigger: 'nutrient'
    });
    const good = runCellViabilityTest(goodSegment, undefined, 160, createTestRng(123));
    expect(good.viable).toBe(true);
    expect(good.survivedTicks).toBe(160);
    expect(good.finalEnergy).toBeGreaterThan(5);

    const heavy = encodeGeneSegment({
      instructions: Array.from({ length: 200 }, (_, i) => ({ opcode: GENE_OPCODES.ARMOR, target: i % 60, operand: 0.9 })),
      promoterStrength: 1.0,
      trigger: 'constitutive'
    });
    const overloadedSegment = Array.from({ length: 4 }, () => heavy).join('GCGCGC');
    const bad = runCellViabilityTest(overloadedSegment, undefined, 160, createTestRng(123));
    expect(bad.viable).toBe(false);
    expect(bad.survivedTicks).toBeLessThan(160);
    expect(bad.notes.some((n) => /expression cost|ATP|overload/i.test(n))).toBe(true);

    const bad2 = runCellViabilityTest(overloadedSegment, undefined, 160, createTestRng(123));
    expect(bad2).toEqual(bad);
  });

  it('never uses Math.random anywhere in genetics runtime paths', () => {
    const spy = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random is forbidden');
    });
    try {
      const rng: RandomSource = createTestRng(31415);
      const genome = createStarterGenome('protozoa-predator', rng);
      const card = createBuiltinGeneLibrary()[7]!;
      const mutant = generateMutantGeneCard(card, rng, 0.5);
      const compiled = compileRuleGraphToGene(buildRuleGraph());
      mutateGenome(genome, silentOptions(1), rng);
      createGameteFromGenome(genome, 'sperm', rng);
      applyMacroAdjustment(genome, { kind: 'size', delta: 0.5 }, rng);
      runCellViabilityTest(card.dnaSegment, undefined, 20);
      runCellViabilityTest(mutant.dnaSegment, genome, 20, rng);
      runCellViabilityTest(compiled.blueprint!.dnaSegment, genome, 20);
    } finally {
      spy.mockRestore();
    }
  });
});

