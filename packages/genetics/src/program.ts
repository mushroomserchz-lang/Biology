import { GENE_OPCODES, TRAIT_NAMES } from '@biology/shared';
import type { GeneInstruction, GeneProgramSummary } from '@biology/shared';
import { clamp, finiteOr, round4 } from './utils';

export const TRAIT_VECTOR_LENGTH = 64;
export const MAX_PROGRAM_STEPS = 128;
export const MAX_TRAIT_VALUE = 12;

export const BASE_TRAIT_VALUES: readonly number[] = Array.from({ length: TRAIT_VECTOR_LENGTH }, (_, i) => {
  const name = TRAIT_NAMES[i];
  switch (name) {
    case 'metabolism': return 0.55;
    case 'growth': return 0.3;
    case 'division': return 0.25;
    case 'repair': return 0.4;
    case 'osmoticBalance': return 0.45;
    case 'membraneFluidity': return 0.45;
    case 'germlineFidelity': return 0.4;
    case 'phTolerance': return 0.3;
    case 'ploidyStability': return 0.35;
    default: return name === undefined ? 0.2 : 0.2;
  }
});

export function resolveTraitIndex(target: number): number {
  const t = Number.isFinite(target) ? Math.trunc(target) : 0;
  const mod = ((t % TRAIT_VECTOR_LENGTH) + TRAIT_VECTOR_LENGTH) % TRAIT_VECTOR_LENGTH;
  return mod % TRAIT_NAMES.length;
}

const traitIndexCache = new Map<string, number>();
export function traitIndexByName(name: string): number {
  const cached = traitIndexCache.get(name);
  if (cached !== undefined) return cached;
  const idx = TRAIT_NAMES.indexOf(name as (typeof TRAIT_NAMES)[number]);
  const resolved = idx >= 0 ? idx : -1;
  traitIndexCache.set(name, resolved);
  return resolved;
}

const CHANNEL_ALIASES: Record<string, string> = {
  motility: 'motilityFlagella',
  speed: 'motilityFlagella',
  locomotion: 'motilityFlagella',
  defense: 'armor',
  defence: 'armor',
  light: 'lightSensitivity',
  vision: 'lightSensitivity',
  sensing: 'chemoSensitivity',
  neural: 'memoryPlasticity',
  learning: 'learnRate',
  plasticity: 'memoryPlasticity',
  immunity: 'immuneStrength',
  immune: 'immuneStrength',
  size: 'growth',
  longevity: 'longevity',
  lifespan: 'longevity',
  toxinResistance: 'antitoxin',
  poison: 'toxin',
  methylation: 'germlineFidelity',
  adhesion: 'adhesion',
  metabolism: 'metabolism',
  armor: 'armor',
  toxin: 'toxin',
  repair: 'repair',
  lightSensitivity: 'lightSensitivity'
};

export function resolveTraitTarget(target: string): number {
  const direct = traitIndexByName(target);
  if (direct >= 0) return direct;
  const alias = CHANNEL_ALIASES[target];
  if (alias) return traitIndexByName(alias);
  const clean = target.trim();
  if (!clean) return 0;
  let h = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % TRAIT_NAMES.length;
}

export const VM_SIGNAL_CHANNELS: readonly string[] = [
  's0', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 's12', 's13', 's14', 's15',
  'nutrientLevel', 'lightLevel', 'temperature', 'toxinLevel', 'crowdDensity', 'damageLevel',
  'energy', 'oxygen', 'salinity', 'ph', 'uv', 'flowStrength',
  ...Array.from({ length: 36 }, (_, i) => `s${i % 16}`)
];

export function signalChannelKey(target: number): string {
  const t = Number.isFinite(target) ? Math.trunc(target) : 0;
  const idx = ((t % 64) + 64) % 64;
  return VM_SIGNAL_CHANNELS[idx] ?? `s${idx % 16}`;
}

const SIGNAL_NAME_ALIASES: Record<string, string> = {
  nutrient: 'nutrientLevel',
  nutrients: 'nutrientLevel',
  food: 'nutrientLevel',
  light: 'lightLevel',
  temperature: 'temperature',
  temp: 'temperature',
  heat: 'temperature',
  toxin: 'toxinLevel',
  toxins: 'toxinLevel',
  poison: 'toxinLevel',
  crowd: 'crowdDensity',
  crowding: 'crowdDensity',
  density: 'crowdDensity',
  damage: 'damageLevel',
  dnaDamage: 'damageLevel',
  energy: 'energy',
  oxygen: 'oxygen',
  salinity: 'salinity',
  salt: 'salinity',
  ph: 'ph',
  uv: 'uv',
  flow: 'flowStrength'
};

export function resolveSignalChannel(signalName: string): { target: number; key: string; exact: boolean } {
  const canonical = VM_SIGNAL_CHANNELS.includes(signalName)
    ? signalName
    : SIGNAL_NAME_ALIASES[signalName] ?? '';
  if (canonical) {
    const target = VM_SIGNAL_CHANNELS.indexOf(canonical);
    if (target >= 0) return { target, key: canonical, exact: true };
  }
  let h = 0x811c9dc5;
  for (let i = 0; i < signalName.length; i += 1) {
    h ^= signalName.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  const slot = 1 + ((h >>> 0) % 15);
  return { target: slot, key: `s${slot}`, exact: false };
}

export function triggerKindForSignal(signalName: string): 'constitutive' | 'nutrient' | 'light' | 'temperature' | 'toxin' | 'crowding' | 'damage' {
  switch (signalName) {
    case 'nutrientLevel':
    case 'nutrient':
    case 'nutrients':
      return 'nutrient';
    case 'lightLevel':
    case 'light':
      return 'light';
    case 'temperature':
    case 'temp':
      return 'temperature';
    case 'toxinLevel':
    case 'toxin':
      return 'toxin';
    case 'crowdDensity':
    case 'crowding':
    case 'crowd':
      return 'crowding';
    case 'damageLevel':
    case 'damage':
      return 'damage';
    default:
      return 'constitutive';
  }
}

type TraitEffect = readonly [string, number];

export const OPCODE_TRAIT_EFFECTS: Record<number, readonly TraitEffect[]> = {
  [GENE_OPCODES.METABOLIZE]: [['metabolism', 0.5], ['hungerDrive', 0.15], ['sugarSynthesis', 0.12]],
  [GENE_OPCODES.PHOTOSYNTHESIZE]: [['photosynthesis', 0.6], ['sugarSynthesis', 0.22], ['lightSensitivity', 0.08]],
  [GENE_OPCODES.REPAIR_DNA]: [['repair', 0.5], ['germlineFidelity', 0.25], ['longevity', 0.12]],
  [GENE_OPCODES.DIVIDE_SIGNAL]: [['division', 0.5], ['growth', 0.2]],
  [GENE_OPCODES.DIFFERENTIATE]: [['differentiation', 0.5], ['adhesion', 0.1], ['stemness', -0.12]],
  [GENE_OPCODES.ADHERE]: [['adhesion', 0.55], ['extracellularMatrix', 0.25]],
  [GENE_OPCODES.SECRETE_ENZYME]: [['metabolism', 0.25], ['chemoSensitivity', 0.15], ['detox', 0.12]],
  [GENE_OPCODES.DIGEST]: [['metabolism', 0.45], ['hungerDrive', 0.15], ['storageCapacity', 0.2]],
  [GENE_OPCODES.TOXIN]: [['toxin', 0.6], ['aggression', 0.15]],
  [GENE_OPCODES.ANTITOXIN]: [['antitoxin', 0.5], ['detox', 0.35]],
  [GENE_OPCODES.IMMUNE_MEMORY]: [['immuneStrength', 0.45], ['antigenDiversity', 0.25], ['memoryPlasticity', 0.1]],
  [GENE_OPCODES.FLAGELLA_FORCE]: [['motilityFlagella', 0.65], ['hydrodynamicShape', 0.1]],
  [GENE_OPCODES.CILIA_FORCE]: [['motilityCilia', 0.65], ['hydrodynamicShape', 0.08]],
  [GENE_OPCODES.MUSCLE_CONTRACT]: [['motilityMuscle', 0.65], ['structuralDensity', 0.1]],
  [GENE_OPCODES.PIGMENT]: [['camouflage', 0.45], ['radiationResistance', 0.15], ['lightSensitivity', 0.1]],
  [GENE_OPCODES.BIOLUMINESCENCE]: [['bioluminescence', 0.7], ['communication', 0.2]],
  [GENE_OPCODES.MEMBRANE_RIGIDITY]: [['armor', 0.35], ['membraneFluidity', -0.25], ['structuralDensity', 0.15]],
  [GENE_OPCODES.OSMOREGULATE]: [['osmoticBalance', 0.55], ['salinityTolerance', 0.35]],
  [GENE_OPCODES.THERMOREGULATE]: [['heatTolerance', 0.35], ['coldTolerance', 0.35]],
  [GENE_OPCODES.PH_TOLERANCE]: [['phTolerance', 0.6]],
  [GENE_OPCODES.RADIATION_SHIELD]: [['radiationResistance', 0.6], ['repair', 0.15]],
  [GENE_OPCODES.SENSE_LIGHT]: [['lightSensitivity', 0.6]],
  [GENE_OPCODES.SENSE_CHEMICAL]: [['chemoSensitivity', 0.6], ['hungerDrive', 0.1]],
  [GENE_OPCODES.SENSE_TOUCH]: [['touchSensitivity', 0.6], ['painResponse', 0.15]],
  [GENE_OPCODES.SENSE_TEMP]: [['heatTolerance', 0.2], ['coldTolerance', 0.2], ['investigationDrive', 0.15]],
  [GENE_OPCODES.MATE_PREFERENCE]: [['matingDrive', 0.55], ['courtshipDisplay', 0.2]],
  [GENE_OPCODES.PLASTICITY]: [['memoryPlasticity', 0.6]],
  [GENE_OPCODES.LEARN_RATE]: [['learnRate', 0.6]],
  [GENE_OPCODES.RL_REWARD_BIAS]: [['rlGamma', 0.3], ['rlLambda', 0.3], ['investigationDrive', 0.2]],
  [GENE_OPCODES.CHROMOSOME_REPAIR]: [['repair', 0.4], ['ploidyStability', 0.3], ['germlineFidelity', 0.2]],
  [GENE_OPCODES.RECOMBINATION_RATE]: [['crossoverRate', 0.5], ['recombinationBias', 0.25]],
  [GENE_OPCODES.ENDOSYMBIOSIS_UPTAKE]: [['symbiosisAffinity', 0.55], ['chemosynthesis', 0.2], ['metabolism', 0.15]],
  [GENE_OPCODES.VIRAL_RESISTANCE]: [['viralResistance', 0.6], ['immuneStrength', 0.15]],
  [GENE_OPCODES.HGT_UPTAKE]: [['hgtCompetence', 0.6], ['mutationRate', 0.1]],
  [GENE_OPCODES.APOPTOSIS]: [['apoptosis', 0.55], ['cancerSuppression', 0.35]],
  [GENE_OPCODES.STEMNESS]: [['stemness', 0.6], ['differentiation', -0.15]],
  [GENE_OPCODES.GERM_CELL_SPEC]: [['germlineFidelity', 0.4], ['differentiation', 0.25], ['offspringInvestment', 0.2]],
  [GENE_OPCODES.GROWTH_HORMONE]: [['growth', 0.55], ['division', 0.2]],
  [GENE_OPCODES.EXTRACELLULAR_MATRIX]: [['extracellularMatrix', 0.55], ['adhesion', 0.25]],
  [GENE_OPCODES.JUNCTION_GAP]: [['communication', 0.4], ['cooperation', 0.25], ['adhesion', 0.15]],
  [GENE_OPCODES.JUNCTION_SIGNAL]: [['communication', 0.5], ['cooperation', 0.3]],
  [GENE_OPCODES.DETOX]: [['detox', 0.6], ['antitoxin', 0.15]],
  [GENE_OPCODES.STORAGE]: [['storageCapacity', 0.6], ['lipidSynthesis', 0.2]],
  [GENE_OPCODES.LIPID_SYNTH]: [['lipidSynthesis', 0.6], ['storageCapacity', 0.15]],
  [GENE_OPCODES.OXYGEN_TOLERANCE]: [['oxygenAffinity', 0.45], ['detox', 0.15]],
  [GENE_OPCODES.ANAEROBIC]: [['anaerobicCapacity', 0.6], ['metabolism', 0.1]],
  [GENE_OPCODES.PREDATION_STRENGTH]: [['aggression', 0.45], ['motilityMuscle', 0.25], ['toxin', 0.15]],
  [GENE_OPCODES.ARMOR]: [['armor', 0.65], ['structuralDensity', 0.2]],
  [GENE_OPCODES.CAMOUFLAGE]: [['camouflage', 0.6]],
  [GENE_OPCODES.REGENERATE]: [['repair', 0.45], ['stemness', 0.3], ['longevity', 0.2]],
  [GENE_OPCODES.HOMEOSTASIS]: [['osmoticBalance', 0.25], ['phTolerance', 0.2], ['heatTolerance', 0.15], ['coldTolerance', 0.15], ['longevity', 0.15]]
};

const EFFECT_INDEX_CACHE = new Map<number, Array<readonly [number, number]>>();
function getOpcodeEffectIndices(opcode: number): Array<readonly [number, number]> {
  const cached = EFFECT_INDEX_CACHE.get(opcode);
  if (cached) return cached;
  const raw = OPCODE_TRAIT_EFFECTS[opcode] ?? [];
  const mapped = raw
    .map(([name, coeff]) => [traitIndexByName(name), coeff] as const)
    .filter(([idx]) => idx >= 0);
  EFFECT_INDEX_CACHE.set(opcode, mapped);
  return mapped;
}

const OPCODE_NAMES: Record<number, string> = Object.fromEntries(
  Object.entries(GENE_OPCODES).map(([name, value]) => [value, name])
);

export function applyInstructionProgram(
  instructions: GeneInstruction[],
  baseTraits: number[],
  signals?: Record<string, number>
): { traits: number[]; signals: Record<string, number> } {
  const length = Math.max(TRAIT_VECTOR_LENGTH, baseTraits.length);
  const traits = new Array<number>(length);
  for (let i = 0; i < length; i += 1) {
    traits[i] = clamp(finiteOr(baseTraits[i], 0), 0, MAX_TRAIT_VALUE);
  }
  const outSignals: Record<string, number> = { ...(signals ?? {}) };
  for (let s = 0; s < 16; s += 1) {
    const key = `s${s}`;
    outSignals[key] = finiteOr(outSignals[key], 0);
  }

  let pc = 0;
  let steps = 0;
  let reg = 0;
  let gateGain = 1;

  while (pc >= 0 && pc < instructions.length && steps < MAX_PROGRAM_STEPS) {
    const inst = instructions[pc]!;
    steps += 1;
    let nextPc = pc + 1;
    const opcode = inst.opcode & 63;
    const target = Number.isFinite(inst.target) ? Math.trunc(inst.target) : 0;
    const op = clamp(finiteOr(inst.operand, 0), -1, 1);
    const idx = resolveTraitIndex(target);
    let consumedGate = false;

    switch (opcode) {
      case GENE_OPCODES.NOP:
        break;
      case GENE_OPCODES.SET_TRAIT:
        traits[idx] = clamp(Math.max(0, op) * gateGain, 0, MAX_TRAIT_VALUE);
        consumedGate = true;
        break;
      case GENE_OPCODES.ADD_TRAIT:
        traits[idx] = (traits[idx] ?? 0) + op * 0.5 * gateGain;
        consumedGate = true;
        break;
      case GENE_OPCODES.MUL_TRAIT: {
        const mult = Math.max(0.1, 1 + (op * gateGain));
        traits[idx] = (traits[idx] ?? 0) * mult;
        consumedGate = true;
        break;
      }
      case GENE_OPCODES.MAX_TRAIT:
        traits[idx] = Math.max(traits[idx] ?? 0, clamp(op * gateGain, 0, MAX_TRAIT_VALUE));
        consumedGate = true;
        break;
      case GENE_OPCODES.MIN_TRAIT:
        traits[idx] = Math.min(traits[idx] ?? 0, clamp(Math.max(0, op) * gateGain, 0, MAX_TRAIT_VALUE));
        consumedGate = true;
        break;
      case GENE_OPCODES.IF_SIGNAL_GT: {
        const val = finiteOr(outSignals[signalChannelKey(target)], 0);
        if (!(val > op)) nextPc = pc + 2;
        break;
      }
      case GENE_OPCODES.IF_SIGNAL_LT: {
        const val = finiteOr(outSignals[signalChannelKey(target)], 0);
        if (!(val < op)) nextPc = pc + 2;
        break;
      }
      case GENE_OPCODES.ADD_SIGNAL: {
        const key = signalChannelKey(target);
        outSignals[key] = clamp(finiteOr(outSignals[key], 0) + op, -1e4, 1e4);
        reg = outSignals[key]!;
        break;
      }
      case GENE_OPCODES.READ_SIGNAL: {
        reg = finiteOr(outSignals[signalChannelKey(target)], 0);
        break;
      }
      case GENE_OPCODES.EMIT_SIGNAL: {
        const key = signalChannelKey(target);
        outSignals[key] = clamp(reg + op, -1e4, 1e4);
        reg = outSignals[key]!;
        break;
      }
      case GENE_OPCODES.END:
        steps = MAX_PROGRAM_STEPS;
        break;
      case GENE_OPCODES.REGULATORY_GATE: {
        const val = finiteOr(outSignals[signalChannelKey(target)], 0);
        gateGain = clamp(1 + (val - op), 0.1, 2.5);
        break;
      }
      default: {
        const effects = getOpcodeEffectIndices(opcode);
        const magnitude = op >= 0 ? 0.25 + 0.75 * op : op;
        for (const [tIdx, coeff] of effects) {
          traits[tIdx] = finiteOr(traits[tIdx], 0) + coeff * magnitude * 0.5 * gateGain;
        }
        traits[idx] = finiteOr(traits[idx], 0) + (op * 0.06 + 0.015) * gateGain;
        if (opcode === GENE_OPCODES.METABOLIZE) reg = finiteOr(reg, 0) + 0.2 * magnitude;
        consumedGate = true;
        break;
      }
    }

    if (consumedGate) gateGain = 1;
    for (let i = 0; i < traits.length; i += 1) {
      if (!Number.isFinite(traits[i])) traits[i] = 0;
      else traits[i] = clamp(traits[i]!, 0, MAX_TRAIT_VALUE);
    }
    pc = nextPc;
  }

  for (let i = 0; i < traits.length; i += 1) {
    traits[i] = round4(clamp(finiteOr(traits[i], 0), 0, MAX_TRAIT_VALUE));
  }
  return { traits, signals: outSignals };
}

const TAG_BY_TRAIT: Record<string, string> = {
  photosynthesis: 'photosynthesis',
  sugarSynthesis: 'photosynthesis',
  chemosynthesis: 'chemosynthesis',
  metabolism: 'metabolism',
  lipidSynthesis: 'metabolism',
  storageCapacity: 'metabolism',
  hungerDrive: 'metabolism',
  motilityFlagella: 'motility',
  motilityCilia: 'motility',
  motilityMuscle: 'motility',
  hydrodynamicShape: 'motility',
  adhesion: 'multicellular',
  extracellularMatrix: 'multicellular',
  cooperation: 'multicellular',
  communication: 'multicellular',
  armor: 'armor',
  structuralDensity: 'armor',
  toxin: 'toxin',
  aggression: 'predation',
  antitoxin: 'detox',
  detox: 'detox',
  repair: 'repair',
  germlineFidelity: 'repair',
  ploidyStability: 'repair',
  cancerSuppression: 'repair',
  longevity: 'longevity',
  lightSensitivity: 'sensory',
  chemoSensitivity: 'sensory',
  touchSensitivity: 'sensory',
  memoryPlasticity: 'neural',
  learnRate: 'neural',
  rlGamma: 'neural',
  rlLambda: 'neural',
  immuneStrength: 'immune',
  antigenDiversity: 'immune',
  viralResistance: 'immune',
  hgtCompetence: 'hgt',
  symbiosisAffinity: 'symbiosis',
  matingDrive: 'reproduction',
  courtshipDisplay: 'reproduction',
  offspringInvestment: 'reproduction',
  stemness: 'development',
  differentiation: 'development',
  heatTolerance: 'stress-tolerance',
  coldTolerance: 'stress-tolerance',
  phTolerance: 'stress-tolerance',
  salinityTolerance: 'stress-tolerance',
  osmoticBalance: 'stress-tolerance',
  radiationResistance: 'stress-tolerance',
  bioluminescence: 'bioluminescence',
  camouflage: 'camouflage',
  division: 'division',
  growth: 'growth',
  crossoverRate: 'recombination',
  recombinationBias: 'recombination'
};

export function summarizeInstructions(instructions: GeneInstruction[]): GeneProgramSummary {
  const count = instructions.length;
  const weights = new Array<number>(TRAIT_NAMES.length).fill(0);
  const uniqueOpcodes = new Set<number>();
  const uniqueTargets = new Set<number>();
  let branchCount = 0;
  let signalOps = 0;
  const opcodeCounts = new Map<number, number>();

  for (const inst of instructions) {
    const opcode = inst.opcode & 63;
    uniqueOpcodes.add(opcode);
    uniqueTargets.add(resolveTraitIndex(inst.target));
    opcodeCounts.set(opcode, (opcodeCounts.get(opcode) ?? 0) + 1);
    const op = clamp(finiteOr(inst.operand, 0), -1, 1);

    if (opcode >= GENE_OPCODES.SET_TRAIT && opcode <= GENE_OPCODES.MIN_TRAIT) {
      weights[resolveTraitIndex(inst.target)]! += Math.max(0.25, Math.abs(op));
    } else if (OPCODE_TRAIT_EFFECTS[opcode]) {
      const magnitude = op >= 0 ? 0.25 + 0.75 * op : Math.abs(op);
      for (const [tIdx, coeff] of getOpcodeEffectIndices(opcode)) {
        weights[tIdx]! += Math.abs(coeff) * Math.max(0.25, magnitude);
      }
      weights[resolveTraitIndex(inst.target)]! += 0.05;
    } else if (opcode === GENE_OPCODES.IF_SIGNAL_GT || opcode === GENE_OPCODES.IF_SIGNAL_LT || opcode === GENE_OPCODES.REGULATORY_GATE) {
      branchCount += 1;
      signalOps += 1;
    } else if (opcode === GENE_OPCODES.ADD_SIGNAL || opcode === GENE_OPCODES.READ_SIGNAL || opcode === GENE_OPCODES.EMIT_SIGNAL) {
      signalOps += 1;
    }
  }

  const rankedTraits = weights
    .map((w, idx) => ({ w, idx }))
    .filter((entry) => entry.w > 0.05)
    .sort((a, b) => b.w - a.w || a.idx - b.idx);

  const dominantTraits: string[] = rankedTraits
    .slice(0, 5)
    .map((entry) => TRAIT_NAMES[entry.idx]!)
    .filter(Boolean);

  const tags: string[] = [];
  for (const entry of rankedTraits) {
    const name = TRAIT_NAMES[entry.idx]!;
    const tag = TAG_BY_TRAIT[name];
    if (tag && !tags.includes(tag)) tags.push(tag);
    if (tags.length >= 5) break;
  }
  if (branchCount > 0 || signalOps >= 3) {
    if (!tags.includes('regulatory')) tags.push('regulatory');
  }
  if (tags.length === 0) tags.push(count > 0 ? 'regulatory' : 'general');

  const expressionCost = round4(1.2 + count * 0.35 + uniqueTargets.size * 0.22 + uniqueOpcodes.size * 0.12);
  const complexity = round4(count * 0.5 + uniqueOpcodes.size * 0.8 + branchCount * 1.5 + uniqueTargets.size * 0.25);

  const topOpcodes = [...opcodeCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 3)
    .map(([op]) => OPCODE_NAMES[op] ?? `OP_${op}`);

  const focus = dominantTraits.length > 0 ? dominantTraits.slice(0, 3).join(', ') : 'signal regulation';
  const summary = `${count} instruction${count === 1 ? '' : 's'} [${topOpcodes.join(', ')}] driving ${focus} (cost ${expressionCost.toFixed(2)})`;

  return {
    dominantTraits,
    instructionCount: count,
    complexity,
    expressionCost,
    summary,
    tags
  };
}
