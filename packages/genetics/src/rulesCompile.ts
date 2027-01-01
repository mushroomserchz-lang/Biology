import { GENE_OPCODES, TRAIT_NAMES, evaluateRuleGraph, validateRuleGraph } from '@biology/shared';
import type { DslRuleGraph, GeneInstruction, Genome, RandomSource } from '@biology/shared';
import { createBlueprintFromInstructions, programBlueprintFromSequence } from './cards';
import { encodeGeneSegment, encodeInstructionsToCodingSequence, findAndDecodeGenes } from './dna';
import { injectBlueprintIntoGenome } from './mutation';
import { applyInstructionProgram, resolveSignalChannel, resolveTraitTarget, traitIndexByName, triggerKindForSignal } from './program';
import type { RuleCompileOutput, ViabilityResult } from './types';
import { clamp, cloneGenome, createDeterministicRng, finiteOr, round4 } from './utils';
import { expressGenome } from './vm';

const MAX_COMPILE_INSTRUCTIONS = 120;

function quantizeOperand(v: number): number {
  return clamp(Math.round(clamp(v, -1, 0.96875) * 32) / 32, -1, 0.96875);
}

function quantizeThreshold(v: number): number {
  return clamp(Math.round(clamp(v, -0.95, 0.95) * 32) / 32, -0.95, 0.95);
}

function defaultSignalValue(name: string): number {
  switch (name) {
    case 'toxinLevel':
      return 0.1;
    case 'crowdDensity':
      return 0.2;
    case 'damageLevel':
      return 0.05;
    default:
      return 0.5;
  }
}

interface ScenarioSpec {
  label: string;
  overrides: Record<string, number>;
}

const CORE_SCENARIOS: ScenarioSpec[] = [
  { label: 'baseline', overrides: {} },
  { label: 'high nutrient', overrides: { nutrientLevel: 1.0 } },
  { label: 'low nutrient', overrides: { nutrientLevel: 0.05 } },
  { label: 'high toxin', overrides: { toxinLevel: 0.95 } },
  { label: 'high light', overrides: { lightLevel: 1.0 } },
  { label: 'high damage', overrides: { damageLevel: 0.95 } },
  { label: 'high temperature', overrides: { temperature: 0.95 } },
  { label: 'high crowding', overrides: { crowdDensity: 0.95 } }
];

const STANDARD_SIGNAL_NAMES = [
  'nutrientLevel',
  'lightLevel',
  'temperature',
  'toxinLevel',
  'crowdDensity',
  'damageLevel',
  'energy',
  'oxygen'
];

export function compileRuleGraphToGene(
  graph: DslRuleGraph,
  options?: { name?: string; targetOrganismGenome?: Genome }
): RuleCompileOutput {
  const issues: string[] = [];
  const fail = (messages: string[]): RuleCompileOutput => ({
    result: {
      success: false,
      dnaSequence: '',
      codingSequence: '',
      summary: '',
      issues: messages,
      expressionCost: 0,
      instructionCount: 0
    },
    blueprint: null,
    instructions: []
  });

  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    return fail(['Rule graph is malformed: nodes and edges arrays are required']);
  }
  const validation = validateRuleGraph(graph);
  if (!validation.valid) return fail(validation.errors);
  for (const w of validation.warnings) issues.push(w);

  const hasOutput = graph.nodes.some((n) => n.kind === 'output');
  if (!hasOutput) {
    return fail(['Rule graph has no output nodes; add at least one output node targeting a trait']);
  }

  const signalNames = [...new Set(
    graph.nodes
      .filter((n) => n.kind === 'signal')
      .map((n) => String(n.config.signal ?? '').trim())
      .filter((s) => s.length > 0)
  )];
  const allInputKeys = [...new Set([...STANDARD_SIGNAL_NAMES, ...signalNames])];

  const buildSignals = (overrides: Record<string, number>): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const key of allInputKeys) out[key] = overrides[key] ?? defaultSignalValue(key);
    for (const [k, v] of Object.entries(overrides)) out[k] = v;
    return out;
  };

  const scenarioSignals = CORE_SCENARIOS.map((s) => buildSignals(s.overrides));
  const scenarioOutputs: Array<Record<string, { target: string; mode: string; value: number }>> = [];

  try {
    for (const signals of scenarioSignals) {
      const res = evaluateRuleGraph(graph, { signals, memory: {} });
      scenarioOutputs.push(res.outputs);
    }
  } catch (error) {
    return fail([`Rule graph evaluation failed: ${error instanceof Error ? error.message : String(error)}`]);
  }

  const outputKeys = Object.keys(scenarioOutputs[0] ?? {});
  if (outputKeys.length === 0) {
    return fail(['Rule graph produced no outputs during scenario evaluation']);
  }

  const signalChannels = new Map<string, ReturnType<typeof resolveSignalChannel>>();
  for (const name of signalNames) {
    const ch = resolveSignalChannel(name);
    signalChannels.set(name, ch);
    if (!ch.exact) {
      issues.push(`Signal '${name}' mapped to regulatory slot ${ch.key}; supply it via environment.regulatorySignals at runtime`);
    }
  }

  const evaluateWithOverride = (signalName: string, value: number): Record<string, { target: string; mode: string; value: number }> | null => {
    try {
      const signals = buildSignals({ [signalName]: value });
      return evaluateRuleGraph(graph, { signals, memory: {} }).outputs;
    } catch {
      return null;
    }
  };

  const signalSensitivityPerOutput = new Map<string, Map<string, number>>();
  for (const key of outputKeys) signalSensitivityPerOutput.set(key, new Map());
  for (const sName of signalNames) {
    const low = evaluateWithOverride(sName, 0.05);
    const high = evaluateWithOverride(sName, 0.95);
    const mid = evaluateWithOverride(sName, 0.45);
    const upper = evaluateWithOverride(sName, 0.85);
    for (const key of outputKeys) {
      const lowV = finiteOr(low?.[key]?.value, scenarioOutputs[0]![key]?.value ?? 0);
      const highV = finiteOr(high?.[key]?.value, scenarioOutputs[0]![key]?.value ?? 0);
      const midV = finiteOr(mid?.[key]?.value, lowV + (highV - lowV) * 0.4);
      const upV = finiteOr(upper?.[key]?.value, lowV + (highV - lowV) * 0.8);
      const sens = Math.abs(highV - lowV);
      signalSensitivityPerOutput.get(key)!.set(sName, sens);

      // Store sampled curve points for initialization.
      const curveKey = `${sName}::curve`;
      const curves = signalSensitivityPerOutput.get(key)!;
      curves.set(`${curveKey}::0.05`, lowV);
      curves.set(`${curveKey}::0.45`, midV);
      curves.set(`${curveKey}::0.85`, upV);
    }
  }

  const rankedOutputs = outputKeys
    .map((key) => {
      const vals = scenarioOutputs.map((o) => finiteOr(o[key]?.value, 0));
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const variance = vals.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / vals.length;
      return { key, target: scenarioOutputs[0]![key]!.target, mode: scenarioOutputs[0]![key]!.mode, vals, variance };
    })
    .sort((a, b) => b.variance - a.variance || a.key.localeCompare(b.key))
    .slice(0, 4);

  const dominantTriggerSignal = [...signalNames]
    .map((name) => {
      const avgSens = [...signalSensitivityPerOutput.values()].reduce((sum, m) => sum + (m.get(name) ?? 0), 0);
      return { name, avgSens };
    })
    .sort((a, b) => b.avgSens - a.avgSens)[0];
  const trigger = dominantTriggerSignal ? triggerKindForSignal(dominantTriggerSignal.name) : 'constitutive';

  const instructions: GeneInstruction[] = [];
  const blockParams: Array<{ paramIndices: number[]; traitIdx: number; desired: number[]; vmSignals: Array<Record<string, number>> }> = [];

  for (const entry of rankedOutputs) {
    if (instructions.length >= MAX_COMPILE_INSTRUCTIONS - 8) break;
    const tIdx = resolveTraitTarget(entry.target);
    if (!TRAIT_NAMES.includes(entry.target as (typeof TRAIT_NAMES)[number])) {
      issues.push(`Output target '${entry.target}' mapped to trait '${TRAIT_NAMES[tIdx]}'`);
    }

    const maxAbs = Math.max(...entry.vals.map((v) => Math.abs(v)), 1e-6);
    const normScale = maxAbs > 0.85 ? 0.85 / maxAbs : 1;
    const desired = entry.vals.map((v) => clamp(v * normScale, -1, 1) * 0.85);
    const targetScaleHint = entry.mode === 'mul' ? 1.3 : entry.mode === 'set' ? 1.1 : 1;

    const baseOp = quantizeOperand(clamp((desired[0]! / 0.5) * targetScaleHint, -1, 0.96875));
    instructions.push({ opcode: GENE_OPCODES.ADD_TRAIT, target: tIdx, operand: baseOp });
    const paramIndices = [instructions.length - 1];

    const topSignals = [...signalNames]
      .map((name) => ({ name, sens: signalSensitivityPerOutput.get(entry.key)!.get(name) ?? 0 }))
      .filter((s) => s.sens > 0.015)
      .sort((a, b) => b.sens - a.sens)
      .slice(0, 2);

    for (const sig of topSignals) {
      const ch = signalChannels.get(sig.name)!;
      const map = signalSensitivityPerOutput.get(entry.key)!;
      const y05 = map.get(`${sig.name}::curve::0.05`) ?? entry.vals[0]!;
      const y45 = map.get(`${sig.name}::curve::0.45`) ?? y05;
      const y85 = map.get(`${sig.name}::curve::0.85`) ?? y05;
      const step1Delta = (y45 - y05) * normScale * 0.85;
      const step2Delta = (y85 - y45) * normScale * 0.85;

      for (const [threshold, deltaVal] of [[0.3, step1Delta], [0.65, step2Delta]] as const) {
        if (instructions.length >= MAX_COMPILE_INSTRUCTIONS - 2) break;
        instructions.push({
          opcode: GENE_OPCODES.IF_SIGNAL_GT,
          target: ch.target,
          operand: quantizeThreshold(threshold)
        });
        instructions.push({
          opcode: GENE_OPCODES.ADD_TRAIT,
          target: tIdx,
          operand: quantizeOperand(clamp((deltaVal / 0.5) * targetScaleHint, -1, 0.96875))
        });
        paramIndices.push(instructions.length - 1);
      }
    }

    const vmSignals = scenarioSignals.map((baseSig) => {
      const merged = { ...baseSig };
      for (const name of signalNames) {
        const ch = signalChannels.get(name)!;
        merged[ch.key] = finiteOr(baseSig[name], 0);
      }
      return merged;
    });
    blockParams.push({ paramIndices, traitIdx: tIdx, desired, vmSignals });
  }

  while (instructions.length > 0) {
    const lastOp = instructions[instructions.length - 1]!.opcode & 63;
    if (lastOp === GENE_OPCODES.IF_SIGNAL_GT || lastOp === GENE_OPCODES.IF_SIGNAL_LT || lastOp === GENE_OPCODES.REGULATORY_GATE) {
      instructions.pop();
    } else {
      break;
    }
  }
  instructions.push({ opcode: GENE_OPCODES.END, target: 0, operand: 0 });

  // Least-squares refinement of instruction operands against scenario outputs.
  const refBase = new Array(64).fill(2);
  for (const block of blockParams) {
    const measure = (ops: GeneInstruction[]): number[] =>
      block.vmSignals.map((sig) => {
        const res = applyInstructionProgram(ops, refBase, sig);
        return (res.traits[block.traitIdx] ?? 2) - 2;
      });

    let lr = 0.12;
    for (let pass = 0; pass < 6; pass += 1) {
      const baseP = measure(instructions);
      const errorOf = (p: number[]) => p.reduce((acc, v, i) => acc + (v - block.desired[i]!) ** 2, 0);
      const baseErr = errorOf(baseP);
      if (baseErr < 1e-4) break;
      let improved = false;
      for (const j of block.paramIndices) {
        const original = instructions[j]!.operand;
        const probe = Math.abs(original + 0.03125) <= 0.96875 ? original + 0.03125 : original - 0.03125;
        instructions[j]!.operand = probe;
        const pPert = measure(instructions);
        instructions[j]!.operand = original;
        let grad = 0;
        for (let s = 0; s < baseP.length; s += 1) {
          const d = (pPert[s]! - baseP[s]!) / (probe - original);
          grad += d * (baseP[s]! - block.desired[s]!);
        }
        const candidateOp = quantizeOperand(original - lr * grad);
        if (candidateOp !== original) {
          instructions[j]!.operand = candidateOp;
          const newErr = errorOf(measure(instructions));
          if (newErr < baseErr) improved = true;
          else instructions[j]!.operand = original;
        }
      }
      lr = improved ? Math.min(0.35, lr * 1.15) : Math.max(0.01, lr * 0.5);
    }
  }

  const blueprint = createBlueprintFromInstructions({
    name: options?.name ?? `${graph.name || 'Custom Rule'} Gene`,
    description: graph.description || `Compiled from custom rule graph '${graph.name}'`,
    instructions,
    rarity: 'rare',
    origin: 'custom',
    originZone: 'normal',
    promoterStrength: 0.75,
    trigger,
    customGraphId: graph.id
  });

  let estimatedCost = blueprint.summary.expressionCost;
  if (options?.targetOrganismGenome) {
    const targetExpr = expressGenome(options.targetOrganismGenome);
    const foldingFactor = (1 - targetExpr.proteinProfile.averageFoldingEfficiency) * 0.35;
    const crowdingFactor = Math.min(0.25, targetExpr.expressionCost * 0.0006);
    const compatFactor = clamp(1 + foldingFactor + crowdingFactor, 1, 1.5);
    estimatedCost = round4(estimatedCost * compatFactor);
    if (compatFactor > 1.03) {
      issues.push(`Target genome proteome load increases estimated expression cost by ${Math.round((compatFactor - 1) * 100)}%`);
    }
  }

  const codingOnly = encodeInstructionsToCodingSequence(instructions);

  return {
    result: {
      success: true,
      dnaSequence: codingOnly,
      codingSequence: codingOnly,
      summary: blueprint.summary.summary,
      issues: [...new Set(issues)],
      expressionCost: estimatedCost,
      instructionCount: blueprint.summary.instructionCount
    },
    blueprint,
    instructions
  };
}

function createHousekeepingBaseGenome(rng: RandomSource): Genome {
  const housekeeping = [
    encodeGeneSegment({
      instructions: [
        { opcode: GENE_OPCODES.METABOLIZE, target: 0, operand: 0.65625 },
        { opcode: GENE_OPCODES.DIGEST, target: 0, operand: 0.40625 },
        { opcode: GENE_OPCODES.OXYGEN_TOLERANCE, target: 17, operand: 0.25 }
      ],
      promoterStrength: 0.75,
      trigger: 'constitutive'
    }),
    encodeGeneSegment({
      instructions: [
        { opcode: GENE_OPCODES.OSMOREGULATE, target: traitIndexByName('osmoticBalance'), operand: 0.625 },
        { opcode: GENE_OPCODES.HOMEOSTASIS, target: traitIndexByName('phTolerance'), operand: 0.5 },
        { opcode: GENE_OPCODES.ANTITOXIN, target: traitIndexByName('antitoxin'), operand: 0.4 }
      ],
      promoterStrength: 0.5,
      trigger: 'constitutive'
    }),
    encodeGeneSegment({
      instructions: [
        { opcode: GENE_OPCODES.REPAIR_DNA, target: traitIndexByName('repair'), operand: 0.625 },
        { opcode: GENE_OPCODES.DETOX, target: traitIndexByName('detox'), operand: 0.375 },
        { opcode: GENE_OPCODES.ANAEROBIC, target: traitIndexByName('anaerobicCapacity'), operand: 0.4 }
      ],
      promoterStrength: 0.5,
      trigger: 'damage'
    })
  ];
  const gap = 'ACGGCTAGCGTACGACGTAGCTAGCGATCGATGCGCTAGCAGCTGATCGTAGCTAGCTGCAACGGCTAGCGTACGACGTAGCTAGCGATCGATGCGCTAGCAGCTGATCGTAGCTAGCTGC';
  const seq = gap + [...housekeeping, ...housekeeping].join(gap) + gap;
  return {
    chromosomes: [{ id: 'ch_viab_1', label: 'Virtual housekeeping chromosome', homologs: [seq, seq] }],
    epigenetics: [],
    replicationFidelity: 0.99,
    lineageId: `viability-base-${rng.int(1, 999999)}`,
    generation: 0
  };
}

export function runCellViabilityTest(
  segment: string,
  baseGenome?: Genome,
  ticks = 160,
  rng?: RandomSource
): ViabilityResult {
  const localRng = rng ?? createDeterministicRng(0x5eed1234);
  const totalTicks = Math.max(1, Math.min(5000, Math.round(finiteOr(ticks, 160))));
  const base = baseGenome ? cloneGenome(baseGenome) : createHousekeepingBaseGenome(localRng);
  const cleanSegment = String(segment ?? '').toUpperCase().replace(/[^ATCG]/g, '');

  const notes: string[] = [];
  const probeBlueprint = programBlueprintFromSequence(
    'Viability Probe Segment',
    'Virtual cell viability test segment',
    cleanSegment,
    'common',
    'custom',
    'normal'
  );
  const chromId = base.chromosomes[0]?.id ?? 'ch_viab_1';
  const { genome: testGenome } = injectBlueprintIntoGenome(base, probeBlueprint, chromId, 'all');

  const segmentGeneCount = findAndDecodeGenes(cleanSegment, 'viability_segment').length;
  if (cleanSegment.length === 0) {
    notes.push('Tested empty segment (baseline cell only).');
  } else if (segmentGeneCount === 0) {
    notes.push('Segment contained no complete expressible gene cassettes (needs TATA promoter, ATG start, and in-frame stop/terminator); DNA replication load only.');
  } else {
    notes.push(`Segment injected ${segmentGeneCount} complete gene cassette(s) into virtual cell genome.`);
  }

  let energy = 64;
  let membraneIntegrity = 1;
  let misfoldStress = 0;
  let survivedTicks = 0;
  let homeostasisAccum = 0;
  let deathCause = '';

  let sumAtp = 0;
  let sumCost = 0;
  let sumExprLoad = 0;
  let sumMaintLoad = 0;
  let sumOsmoticLoad = 0;
  let sumToxinLoad = 0;
  let exprSamples = 0;
  let cachedExpr = expressGenome(testGenome);

  for (let t = 0; t < totalTicks; t += 1) {
    const phase = (t / Math.max(1, totalTicks)) * Math.PI * 4;
    const jitter = () => (localRng.next() - 0.5) * 0.08;
    const nutrientLevel = clamp(0.5 + 0.38 * Math.sin(phase) + jitter(), 0.05, 1.1);
    const lightLevel = clamp(0.5 + 0.45 * Math.sin(phase + 1.1) + jitter(), 0, 1.1);
    const toxinLevel = clamp(0.06 + 0.32 * Math.max(0, Math.sin(phase * 0.7 + 1.8)) + jitter() * 0.5, 0, 1.1);
    const temperature = clamp(0.5 + 0.24 * Math.sin(phase * 0.5 + 0.4), 0.05, 0.95);
    const crowdDensity = clamp(0.25 + 0.18 * Math.sin(phase * 0.3), 0, 1);
    const damageLevel = clamp(0.05 + toxinLevel * 0.35, 0, 1);

    if (t % 2 === 0 || t === totalTicks - 1) {
      cachedExpr = expressGenome(testGenome, {
        nutrientLevel,
        lightLevel,
        temperature,
        toxinLevel,
        crowdDensity,
        damageLevel
      });
    }

    const values = cachedExpr.traits.values;
    const v = (name: string): number => {
      const idx = traitIndexByName(name);
      return idx >= 0 ? (values[idx] ?? 0) : 0;
    };

    const foldQuality = clamp(0.55 + 0.45 * cachedExpr.proteinProfile.averageFoldingEfficiency, 0.4, 1.05);
    const basalGlycolysis = 3.8 * (0.7 + nutrientLevel * 0.6);
    const metabolicAtp = v('metabolism') * (0.7 + nutrientLevel * 0.9) * 2.4;
    const photoAtp = v('photosynthesis') * lightLevel * 3.0;
    const chemoAtp = v('chemosynthesis') * (1 - toxinLevel * 0.35) * 2.6;
    const atpProduced = (basalGlycolysis + metabolicAtp + photoAtp + chemoAtp) * foldQuality;

    const exprLoad = cachedExpr.expressionCost * 0.065;
    const maintenanceLoad = 1.15 + cachedExpr.dnaLength * 0.00004;
    const osmoticLoad = Math.max(0, 1.05 - v('osmoticBalance')) * 1.4;
    const membraneLoad = Math.max(0, 0.32 - v('membraneFluidity')) * 2.2;

    const selfToxin = Math.max(0, v('toxin') - v('antitoxin') * 0.8 - v('detox') * 0.6 - 0.25);
    const toxinLoad = selfToxin * 2.4 + toxinLevel * Math.max(0, 0.8 - v('detox')) * 0.8;

    const misfoldInput = Math.max(0, 0.55 - cachedExpr.proteinProfile.averageFoldingEfficiency) + Math.max(0, temperature - 0.8) * 0.4;
    misfoldStress = clamp(misfoldStress + misfoldInput * 0.09 - v('repair') * 0.0035 - 0.002, 0, 3);
    const misfoldLoad = misfoldStress * 1.2;

    const totalCost = exprLoad + maintenanceLoad + osmoticLoad + membraneLoad + toxinLoad + misfoldLoad;
    energy = clamp(energy + (atpProduced - totalCost) * 0.55, 0, 120);

    const membraneStress =
      selfToxin * 0.018 +
      Math.max(0, 0.85 - v('osmoticBalance')) * 0.012 +
      (energy < 12 ? (12 - energy) * 0.002 : 0) +
      (misfoldStress > 1.2 ? (misfoldStress - 1.2) * 0.012 : 0);
    const membraneRepair = energy > 25 ? Math.min(0.006, 0.002 + v('repair') * 0.002) : 0;
    membraneIntegrity = clamp(membraneIntegrity - membraneStress + membraneRepair, 0, 1);

    sumAtp += atpProduced;
    sumCost += totalCost;
    sumExprLoad += exprLoad;
    sumMaintLoad += maintenanceLoad;
    sumOsmoticLoad += osmoticLoad + membraneLoad;
    sumToxinLoad += toxinLoad;
    exprSamples += 1;

    const instantHomeostasis =
      0.45 * clamp(energy / 70, 0, 1) +
      0.35 * membraneIntegrity +
      0.2 * (1 - clamp(misfoldStress / 2, 0, 1));
    homeostasisAccum += instantHomeostasis;
    survivedTicks = t + 1;

    if (energy <= 0.001) {
      const avgExprSoFar = sumExprLoad / exprSamples;
      const avgToxinSoFar = sumToxinLoad / exprSamples;
      deathCause =
        avgExprSoFar >= avgToxinSoFar && avgExprSoFar > sumMaintLoad / exprSamples
          ? 'ATP reserve depleted primarily by excessive protein expression cost'
          : avgToxinSoFar > 1.0
            ? 'ATP reserve depleted by toxin neutralization and membrane repair burden'
            : 'ATP production fell below basal maintenance requirements';
      break;
    }
    if (membraneIntegrity <= 0.05) {
      deathCause =
        selfToxin > 0.4
          ? 'Membrane lysis caused by self-produced toxins exceeding antitoxin/detox capacity'
          : 'Membrane integrity collapsed from osmotic imbalance and cellular stress';
      break;
    }
    if (misfoldStress >= 2.5) {
      deathCause = 'Proteotoxic collapse from accumulated misfolded proteins overwhelming DNA/protein repair';
      break;
    }
  }

  const homeostasisScore = round4(clamp(homeostasisAccum / Math.max(1, survivedTicks), 0, 1));
  const finalEnergy = round4(energy);
  const avgAtp = sumAtp / Math.max(1, exprSamples);
  const avgCost = sumCost / Math.max(1, exprSamples);
  const avgExprLoad = sumExprLoad / Math.max(1, exprSamples);

  const viable =
    survivedTicks >= totalTicks &&
    finalEnergy > 5 &&
    membraneIntegrity > 0.35 &&
    homeostasisScore >= 0.32 &&
    deathCause === '';

  notes.push(
    `Mean ATP production ${avgAtp.toFixed(2)}/tick vs total load ${avgCost.toFixed(2)}/tick (expression load ${avgExprLoad.toFixed(2)}, baseline expressionCost ${cachedExpr.expressionCost.toFixed(2)}).`
  );
  notes.push(
    `Protein average stability ${cachedExpr.proteinProfile.averageStability.toFixed(2)}, folding efficiency ${cachedExpr.proteinProfile.averageFoldingEfficiency.toFixed(2)}, membrane integrity at end ${membraneIntegrity.toFixed(2)}, misfolding stress ${misfoldStress.toFixed(2)}.`
  );

  if (viable) {
    notes.push(`Cell survived all ${totalTicks} ticks under nutrient, light, temperature, and toxin waves with stable homeostasis.`);
  } else {
    if (deathCause) notes.push(`Cell failed at tick ${survivedTicks}: ${deathCause}.`);
    if (avgExprLoad > avgAtp * 0.5) notes.push('Expression cost too high: reduce instruction count, number of cassettes, or promoter strength.');
    if (sumToxinLoad / Math.max(1, exprSamples) > 1.2) notes.push('Toxic excretion overload: pair toxin-producing genes with antitoxin or detox genes.');
    if (membraneIntegrity <= 0.35) notes.push('Membrane instability: strengthen osmotic regulation (OSMOREGULATE) and membrane fluidity homeostasis.');
    if (homeostasisScore < 0.32) notes.push(`Homeostasis score ${homeostasisScore.toFixed(2)} is below viability threshold 0.32.`);
    if (finalEnergy <= 5) notes.push(`Final energy reserve ${finalEnergy.toFixed(2)} is insufficient for division and repair.`);
  }

  return { viable, survivedTicks, finalEnergy, homeostasisScore, notes };
}

