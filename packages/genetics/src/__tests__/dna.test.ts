import { describe, expect, it } from 'vitest';
import { GENE_OPCODES, TRAIT_NAMES } from '@biology/shared';
import type { GeneInstruction, Genome, TriggerKind } from '@biology/shared';
import {
  CODING_SEQUENCE_OFFSET,
  GENE_PREFIX_LENGTH,
  INSTRUCTION_BASE_LENGTH,
  START_CODON_OFFSET,
  STOP_CODON_LENGTH,
  advanceEpigeneticGeneration,
  analyzeProtein,
  applyInstructionProgram,
  decodeCodingSequenceToInstructions,
  editEpigeneticMark,
  encodeGeneSegment,
  encodeInstructionsToCodingSequence,
  encodeProtein,
  expressGenome,
  findAndDecodeGenes,
  reverseComplement,
  summarizeInstructions,
  validateBaseSequence
} from '../index';
import { createTestRng } from './testRng';

function assertAllFiniteJson(value: unknown): void {
  const serialized = JSON.stringify(value);
  expect(serialized).not.toContain('null');
  const parsed = JSON.parse(serialized) as unknown;
  const walk = (node: unknown): void => {
    if (typeof node === 'number') {
      expect(Number.isFinite(node)).toBe(true);
    } else if (Array.isArray(node)) {
      for (const child of node) walk(child);
    } else if (node && typeof node === 'object') {
      for (const child of Object.values(node)) walk(child);
    }
  };
  walk(parsed);
}

function makeGenomeWithSequence(sequence: string): Genome {
  return {
    chromosomes: [{ id: 'ch_1', label: 'Test chromosome', homologs: [sequence] }],
    epigenetics: [],
    replicationFidelity: 0.99,
    lineageId: 'test-lineage',
    generation: 0
  };
}

describe('DNA sequence primitives and grammar', () => {
  it('validates and normalizes base sequences strictly after trimming', () => {
    expect(validateBaseSequence('  atcg\n')).toEqual({ valid: true, normalized: 'ATCG', error: null });
    expect(validateBaseSequence('').valid).toBe(true);
    const bad = validateBaseSequence('ATXG');
    expect(bad.valid).toBe(false);
    expect(bad.error).toBeTruthy();
    expect(validateBaseSequence('AT CG').valid).toBe(false);
  });

  it('computes exact reverse complements', () => {
    expect(reverseComplement('ATCG')).toBe('CGAT');
    expect(reverseComplement('ttagcg')).toBe('CGCTAA');
    const seq = 'TATACGTAGCTAGTAA';
    expect(reverseComplement(reverseComplement(seq))).toBe(seq);
  });

  it('encodes proteins with the standard codon table and analyzes residue chemistry', () => {
    expect(encodeProtein('ATGGCTTAA')).toBe('MA*');
    expect(encodeProtein('TTT')).toBe('F');
    const hydrophobic = analyzeProtein('ILVFMFWY');
    const charged = analyzeProtein('DEKRHDEK');
    expect(hydrophobic.length).toBe(8);
    expect(hydrophobic.hydrophobicFraction).toBe(1);
    expect(charged.chargedFraction).toBe(1);
    expect(hydrophobic.stability).toBeGreaterThan(0);
    expect(hydrophobic.foldingEfficiency).toBeGreaterThan(0);
    expect(hydrophobic.foldingEfficiency).toBeLessThanOrEqual(1);
    expect(analyzeProtein('')).toEqual(expect.objectContaining({ length: 0 }));
    assertAllFiniteJson(hydrophobic);
  });

  it('uses exact codon-aligned gene prefix offsets summing to 18 bp', () => {
    expect(START_CODON_OFFSET).toBe(15);
    expect(GENE_PREFIX_LENGTH).toBe(18);
    expect(CODING_SEQUENCE_OFFSET).toBe(18);
    expect(INSTRUCTION_BASE_LENGTH).toBe(9);
    expect(STOP_CODON_LENGTH).toBe(3);
  });
});

describe('18-bit 3-codon instruction encoding', () => {
  it('round-trips every opcode and target with positive and negative quantized operands', () => {
    const all: GeneInstruction[] = [];
    for (let opcode = 0; opcode < 64; opcode += 1) {
      for (let t = 0; t < 64; t += 7) {
        const k = ((opcode + t) % 64) - 32;
        all.push({ opcode, target: t, operand: k / 32 });
      }
    }
    for (const operand of [-1, -0.5, -0.25, -1 / 32, 0, 1 / 32, 0.25, 0.5, 0.96875]) {
      for (let opcode = 0; opcode < 64; opcode += 1) {
        all.push({ opcode, target: (opcode * 13) % 64, operand });
      }
    }

    const coding = encodeInstructionsToCodingSequence(all);
    expect(coding).toMatch(/^[ATCG]+$/);
    expect(coding.length).toBe(all.length * 9);
    const decoded = decodeCodingSequenceToInstructions(coding);
    expect(decoded).toHaveLength(all.length);
    expect(decoded).toEqual(all);
  });

  it('quantizes arbitrary operands deterministically with idempotent re-encoding', () => {
    const inputs: GeneInstruction[] = [
      { opcode: 2, target: 5, operand: 1.0 },
      { opcode: 2, target: 5, operand: -1.0 },
      { opcode: 11, target: 0, operand: 0.123 },
      { opcode: 22, target: 63, operand: -0.777 }
    ];
    const first = decodeCodingSequenceToInstructions(encodeInstructionsToCodingSequence(inputs));
    const second = decodeCodingSequenceToInstructions(encodeInstructionsToCodingSequence(first));
    expect(second).toEqual(first);
    expect(first[0]!.operand).toBe(31 / 32);
    expect(first[1]!.operand).toBe(-1);
  });

  it('round-trips gene segments across all triggers, strengths, and stop-codon-mapped opcodes', () => {
    const triggers: TriggerKind[] = ['constitutive', 'nutrient', 'light', 'temperature', 'toxin', 'crowding', 'damage'];
    const strengths = [1.0, 0.75, 0.5, 0.28];
    let index = 0;
    for (const trigger of triggers) {
      for (const promoterStrength of strengths) {
        const instructions: GeneInstruction[] = [
          { opcode: 48, target: 62, operand: 0.5 },
          { opcode: 50, target: 12, operand: -0.5 },
          { opcode: 56, target: 0, operand: 0.25 },
          { opcode: GENE_OPCODES.ADD_TRAIT, target: index % 63, operand: -0.375 }
        ];
        const dna = encodeGeneSegment({ instructions, promoterStrength, trigger });
        const seq = 'GGAGGC' + dna + 'TTGCAGGA';
        const genes = findAndDecodeGenes(seq, 'ch_1');
        expect(genes).toHaveLength(1);
        const g = genes[0]!;
        expect(g.chromosomeId).toBe('ch_1');
        expect(g.start).toBe(6);
        expect(g.promoterStrength).toBe(promoterStrength);
        expect(g.trigger).toBe(trigger);
        expect(g.instructions).toEqual(instructions);
        expect(g.codingSequence.length).toBe(instructions.length * 9);
        expect(g.aminoAcids.length).toBe(instructions.length * 3);
        expect(g.id).toContain('ch_1:6:');
        expect(g.summary.instructionCount).toBe(instructions.length);
        index += 1;
      }
    }
  });

  it('finds adjacent cassettes separated by spacers without overlap and handles offset positions', () => {
    const a = [{ opcode: 11, target: 0, operand: 0.25 }, { opcode: 13, target: 5, operand: -0.5 }];
    const b = [{ opcode: 12, target: 12, operand: 0.375 }, { opcode: 22, target: 6, operand: 0.625 }, { opcode: 32, target: 24, operand: 0.125 }];
    const c1 = encodeGeneSegment({ instructions: a, promoterStrength: 1.0, trigger: 'nutrient' });
    const c2 = encodeGeneSegment({ instructions: b, promoterStrength: 0.5, trigger: 'light' });
    const seq = 'CGATC' + c1 + 'GCGATCGATCGATC' + c2 + 'ACGTA';
    const genes = findAndDecodeGenes(seq, 'chrX');
    expect(genes).toHaveLength(2);
    expect(genes[0]!.start).toBe(5);
    expect(genes[1]!.start).toBe(5 + c1.length + 14);
    expect(genes[0]!.end).toBeLessThanOrEqual(genes[1]!.start);
    expect(genes[0]!.instructions).toEqual(a);
    expect(genes[1]!.instructions).toEqual(b);
    expect(genes[0]!.id).not.toBe(genes[1]!.id);
  });

  it('naturally loses genes when promoter or start/stop motifs mutate', () => {
    const cassette = encodeGeneSegment({
      instructions: [{ opcode: 11, target: 0, operand: 0.3 }, { opcode: 13, target: 5, operand: 0.4 }],
      promoterStrength: 0.75,
      trigger: 'constitutive'
    });
    const baseSeq = 'ACGTACGT' + cassette + 'ACGTACGTACGT';
    expect(findAndDecodeGenes(baseSeq, 'c')).toHaveLength(1);

    const promoterBroken = 'ACGTACGTG' + cassette.slice(1) + 'ACGTACGTACGT';
    expect(findAndDecodeGenes(promoterBroken, 'c')).toHaveLength(0);

    const atgPos = 8 + START_CODON_OFFSET;
    const atgBroken = baseSeq.slice(0, atgPos) + 'CCC' + baseSeq.slice(atgPos + 3);
    expect(findAndDecodeGenes(atgBroken, 'c')).toHaveLength(0);

    const stopPos = 8 + GENE_PREFIX_LENGTH + 2 * 9;
    const stopBroken = baseSeq.slice(0, stopPos) + 'CAA' + baseSeq.slice(stopPos + 3);
    const afterStop = findAndDecodeGenes(stopBroken, 'c');
    expect(afterStop.length === 0 || afterStop[0]!.end > 8 + cassette.length - 8).toBe(true);
  });
});

describe('Instruction VM, summaries, and expression', () => {
  it('applies SET/ADD/MUL/MAX/MIN trait ops with target modulo 64 and clamps finite outputs', () => {
    const base = new Array(64).fill(1);
    const res = applyInstructionProgram(
      [
        { opcode: GENE_OPCODES.ADD_TRAIT, target: 64, operand: 1 },
        { opcode: GENE_OPCODES.MUL_TRAIT, target: 64, operand: 1 },
        { opcode: GENE_OPCODES.MAX_TRAIT, target: 0, operand: 0.5 },
        { opcode: GENE_OPCODES.MIN_TRAIT, target: 0, operand: 0.8 },
        { opcode: GENE_OPCODES.SET_TRAIT, target: 5, operand: 0.75 }
      ],
      base
    );
    expect(base[0]).toBe(1);
    expect(res.traits[0]).toBeCloseTo(0.8, 3);
    expect(res.traits[5]).toBeCloseTo(0.75, 3);
    for (const v of res.traits) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
    }
  });

  it('handles signal slots, conditional gates, and bounded program counter steps', () => {
    const gated = applyInstructionProgram(
      [
        { opcode: GENE_OPCODES.ADD_SIGNAL, target: 0, operand: 0.8 },
        { opcode: GENE_OPCODES.IF_SIGNAL_GT, target: 0, operand: 0.5 },
        { opcode: GENE_OPCODES.ADD_TRAIT, target: 10, operand: 1 },
        { opcode: GENE_OPCODES.IF_SIGNAL_GT, target: 1, operand: 0.5 },
        { opcode: GENE_OPCODES.ADD_TRAIT, target: 11, operand: 1 }
      ],
      new Array(64).fill(0.2),
      { s1: 0.1 }
    );
    expect(gated.traits[10]).toBeCloseTo(0.7, 3);
    expect(gated.traits[11]).toBeCloseTo(0.2, 3);
    expect(gated.signals.s0).toBeCloseTo(0.8, 5);

    const runaway = Array.from({ length: 2000 }, () => ({ opcode: GENE_OPCODES.ADD_SIGNAL, target: 0, operand: 1 }));
    const limited = applyInstructionProgram(runaway, new Array(64).fill(0));
    expect(limited.signals.s0).toBe(128);

    const loopSafe = applyInstructionProgram(
      [{ opcode: GENE_OPCODES.REGULATORY_GATE, target: 2, operand: 0 }, { opcode: GENE_OPCODES.ADD_TRAIT, target: 1, operand: 1 }],
      new Array(64).fill(0)
    );
    expect(Number.isFinite(loopSafe.traits[1])).toBe(true);
  });

  it('maps metabolic, motility, defense, sensory, and neural opcodes onto real TRAIT_NAMES channels', () => {
    const cases: Array<[number, string]> = [
      [GENE_OPCODES.METABOLIZE, 'metabolism'],
      [GENE_OPCODES.PHOTOSYNTHESIZE, 'photosynthesis'],
      [GENE_OPCODES.FLAGELLA_FORCE, 'motilityFlagella'],
      [GENE_OPCODES.CILIA_FORCE, 'motilityCilia'],
      [GENE_OPCODES.MUSCLE_CONTRACT, 'motilityMuscle'],
      [GENE_OPCODES.ARMOR, 'armor'],
      [GENE_OPCODES.TOXIN, 'toxin'],
      [GENE_OPCODES.SENSE_LIGHT, 'lightSensitivity'],
      [GENE_OPCODES.PLASTICITY, 'memoryPlasticity'],
      [GENE_OPCODES.LEARN_RATE, 'learnRate'],
      [GENE_OPCODES.REPAIR_DNA, 'repair']
    ];
    for (const [opcode, traitName] of cases) {
      const idx = TRAIT_NAMES.indexOf(traitName as (typeof TRAIT_NAMES)[number]);
      expect(idx).toBeGreaterThanOrEqual(0);
      const res = applyInstructionProgram([{ opcode, target: 0, operand: 0.5 }], new Array(64).fill(0.3));
      expect(res.traits[idx]!).toBeGreaterThan(0.3);
    }
  });

  it('summarizes dominant trait names from TRAIT_NAMES and scales cost with count and target diversity', () => {
    const small = summarizeInstructions([{ opcode: GENE_OPCODES.ADD_TRAIT, target: 12, operand: 0.5 }]);
    const large = summarizeInstructions(
      Array.from({ length: 20 }, (_, i) => ({ opcode: GENE_OPCODES.ADD_TRAIT, target: (i * 3) % 40, operand: 0.5 }))
    );
    for (const name of large.dominantTraits) expect(TRAIT_NAMES).toContain(name);
    expect(large.expressionCost).toBeGreaterThan(small.expressionCost);
    expect(large.complexity).toBeGreaterThan(small.complexity);
    expect(large.tags.length).toBeGreaterThan(0);
    expect(large.summary.length).toBeGreaterThan(5);
  });

  it('expresses baseline traits for blank genomes and responds to triggers, environment, and epigenetics', () => {
    const blank = makeGenomeWithSequence('GCGCGCGCGATCAGCTGAC');
    const blankExpr = expressGenome(blank);
    expect(blankExpr.genes).toHaveLength(0);
    expect(blankExpr.traits.values).toHaveLength(64);
    expect(blankExpr.traits.values[0]).toBeGreaterThanOrEqual(0.2);
    assertAllFiniteJson(blankExpr);

    const lightGene = encodeGeneSegment({
      instructions: [{ opcode: GENE_OPCODES.PHOTOSYNTHESIZE, target: 12, operand: 0.4 }],
      promoterStrength: 0.75,
      trigger: 'light'
    });
    const seq = lightGene + 'GCGCGC';
    const genome = makeGenomeWithSequence(seq);
    const dark = expressGenome(genome, { lightLevel: 0.02 });
    const bright = expressGenome(genome, { lightLevel: 1.0 });
    expect(bright.genes[0]!.expressionLevel).toBeGreaterThan(dark.genes[0]!.expressionLevel);
    expect(bright.traits.values[12]).toBeGreaterThan(dark.traits.values[12]!);
    expect(bright.proteinProfile.metabolicCapacity).toBeGreaterThanOrEqual(dark.proteinProfile.metabolicCapacity);

    const toxinGene = encodeGeneSegment({
      instructions: [{ opcode: GENE_OPCODES.DETOX, target: 16, operand: 0.4 }],
      promoterStrength: 0.75,
      trigger: 'toxin'
    });
    const tg = makeGenomeWithSequence(toxinGene);
    expect(expressGenome(tg, { toxinLevel: 0.95 }).genes[0]!.expressionLevel).toBeGreaterThan(
      expressGenome(tg, { toxinLevel: 0.0 }).genes[0]!.expressionLevel
    );

    const geneStart = bright.genes[0]!.start;
    const methylated = editEpigeneticMark(genome, { chromosomeId: 'ch_1', position: geneStart, methylation: 1, activation: 0 });
    const activated = editEpigeneticMark(genome, { chromosomeId: 'ch_1', position: geneStart, methylation: 0, activation: 1 });
    expect(genome.epigenetics).toHaveLength(0);
    const mLevel = expressGenome(methylated, { lightLevel: 1 }).genes[0]!.expressionLevel;
    const aLevel = expressGenome(activated, { lightLevel: 1 }).genes[0]!.expressionLevel;
    const bLevel = expressGenome(genome, { lightLevel: 1 }).genes[0]!.expressionLevel;
    expect(mLevel).toBeLessThan(bLevel * 0.5);
    expect(aLevel).toBeGreaterThan(bLevel);

    const advanced = advanceEpigeneticGeneration(methylated);
    expect(advanced.epigenetics[0]!.methylation).toBeLessThan(1);
    expect(advanced.epigenetics[0]!.stabilityGenerations).toBeLessThan(methylated.epigenetics[0]!.stabilityGenerations);
    assertAllFiniteJson(bright);
  });
});
