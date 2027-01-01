import { GENE_OPCODES, TRAIT_NAMES } from '@biology/shared';
import type { GeneInstruction, Genome, RandomSource, TriggerKind } from '@biology/shared';
import { findAndDecodeGenes, encodeGeneSegment } from './dna';
import { traitIndexByName } from './program';
import type { GenomePresetInfo } from './types';
import { clamp } from './utils';

interface PresetDefinition {
  info: GenomePresetInfo;
  ploidy: number;
  replicationFidelity: number;
  defaultTrigger: TriggerKind;
  cassettes: Array<{
    trigger?: TriggerKind;
    strength: number;
    instructions: GeneInstruction[];
  }>;
}

function ti(name: string): number {
  const idx = traitIndexByName(name);
  return idx >= 0 ? idx : 0;
}

function addT(trait: string, operand: number): GeneInstruction {
  const q = Math.max(-1, Math.min(0.96875, Math.round(operand * 32) / 32));
  return { opcode: GENE_OPCODES.ADD_TRAIT, target: ti(trait), operand: q };
}

function op(opcode: number, target: number, operand: number): GeneInstruction {
  const t = ((Math.trunc(target) % 64) + 64) % 64;
  const q = Math.max(-1, Math.min(0.96875, Math.round(operand * 32) / 32));
  return { opcode, target: t, operand: q };
}

const PRESET_DEFINITIONS: PresetDefinition[] = [
  {
    info: {
      id: 'archaea-extremophile',
      name: 'Archaea Extremophile',
      description: 'Haploid extremophilic archaeon thriving in heat, salt, and chemical stress with robust membrane and DNA repair systems.',
      chromosomeRange: [2, 3],
      basePairRange: [6300, 8900],
      tags: ['archaea', 'extremophile', 'haploid', 'stress-tolerance']
    },
    ploidy: 1,
    replicationFidelity: 0.994,
    defaultTrigger: 'temperature',
    cassettes: [
      { trigger: 'temperature', strength: 0.75, instructions: [op(GENE_OPCODES.THERMOREGULATE, ti('heatTolerance'), 0.75), op(GENE_OPCODES.REPAIR_DNA, ti('repair'), 0.6), addT('heatTolerance', 0.5), op(GENE_OPCODES.HOMEOSTASIS, ti('longevity'), 0.4)] },
      { trigger: 'constitutive', strength: 1.0, instructions: [op(GENE_OPCODES.OSMOREGULATE, ti('osmoticBalance'), 0.8), op(GENE_OPCODES.PH_TOLERANCE, ti('phTolerance'), 0.7), addT('salinityTolerance', 0.5)] },
      { trigger: 'nutrient', strength: 0.75, instructions: [op(GENE_OPCODES.METABOLIZE, ti('metabolism'), 0.7), op(GENE_OPCODES.ANAEROBIC, ti('anaerobicCapacity'), 0.7), addT('chemosynthesis', 0.4)] },
      { trigger: 'damage', strength: 0.5, instructions: [op(GENE_OPCODES.CHROMOSOME_REPAIR, ti('repair'), 0.8), op(GENE_OPCODES.RADIATION_SHIELD, ti('radiationResistance'), 0.6), op(GENE_OPCODES.REPAIR_DNA, ti('repair'), 0.5)] },
      { trigger: 'toxin', strength: 0.5, instructions: [op(GENE_OPCODES.DETOX, ti('detox'), 0.8), op(GENE_OPCODES.ANTITOXIN, ti('antitoxin'), 0.6), addT('detox', 0.4)] },
      { trigger: 'constitutive', strength: 0.5, instructions: [op(GENE_OPCODES.MEMBRANE_RIGIDITY, ti('membraneFluidity'), 0.4), op(GENE_OPCODES.OXYGEN_TOLERANCE, ti('oxygenAffinity'), 0.5), addT('longevity', 0.35)] }
    ]
  },
  {
    info: {
      id: 'bacteria-rapid',
      name: 'Bacteria Rapid Divider',
      description: 'Fast-growing haploid bacterium with high metabolic throughput, rapid binary fission, flagellar motility, and horizontal gene transfer.',
      chromosomeRange: [2, 3],
      basePairRange: [6500, 9000],
      tags: ['bacteria', 'rapid-division', 'haploid', 'hgt']
    },
    ploidy: 1,
    replicationFidelity: 0.988,
    defaultTrigger: 'nutrient',
    cassettes: [
      { trigger: 'nutrient', strength: 1.0, instructions: [op(GENE_OPCODES.METABOLIZE, ti('metabolism'), 0.9), op(GENE_OPCODES.DIGEST, ti('metabolism'), 0.7), addT('metabolism', 0.5), op(GENE_OPCODES.STORAGE, ti('storageCapacity'), 0.4)] },
      { trigger: 'nutrient', strength: 1.0, instructions: [op(GENE_OPCODES.DIVIDE_SIGNAL, ti('division'), 0.8), op(GENE_OPCODES.GROWTH_HORMONE, ti('growth'), 0.5), addT('division', 0.45)] },
      { trigger: 'constitutive', strength: 0.75, instructions: [op(GENE_OPCODES.FLAGELLA_FORCE, ti('motilityFlagella'), 0.8), op(GENE_OPCODES.SENSE_CHEMICAL, ti('chemoSensitivity'), 0.5), addT('motilityFlagella', 0.4)] },
      { trigger: 'constitutive', strength: 0.5, instructions: [op(GENE_OPCODES.HGT_UPTAKE, ti('hgtCompetence'), 0.8), op(GENE_OPCODES.RECOMBINATION_RATE, ti('crossoverRate'), 0.5), addT('hgtCompetence', 0.4)] },
      { trigger: 'toxin', strength: 0.5, instructions: [op(GENE_OPCODES.DETOX, ti('detox'), 0.7), op(GENE_OPCODES.ANTITOXIN, ti('antitoxin'), 0.5), op(GENE_OPCODES.REPAIR_DNA, ti('repair'), 0.4)] },
      { trigger: 'crowding', strength: 0.5, instructions: [op(GENE_OPCODES.TOXIN, ti('toxin'), 0.5), op(GENE_OPCODES.ADHERE, ti('adhesion'), 0.4), addT('aggression', 0.3)] }
    ]
  },
  {
    info: {
      id: 'eukaryote-generalist',
      name: 'Eukaryote Generalist',
      description: 'Diploid generalist eukaryote with flexible metabolism, organelle-scale regulation, plasticity, and balanced repair.',
      chromosomeRange: [4, 6],
      basePairRange: [11500, 15500],
      tags: ['eukaryote', 'generalist', 'diploid', 'plasticity']
    },
    ploidy: 2,
    replicationFidelity: 0.995,
    defaultTrigger: 'constitutive',
    cassettes: [
      { trigger: 'nutrient', strength: 0.75, instructions: [op(GENE_OPCODES.METABOLIZE, ti('metabolism'), 0.7), op(GENE_OPCODES.LIPID_SYNTH, ti('lipidSynthesis'), 0.5), addT('sugarSynthesis', 0.3), op(GENE_OPCODES.STORAGE, ti('storageCapacity'), 0.4)] },
      { trigger: 'constitutive', strength: 0.75, instructions: [op(GENE_OPCODES.GROWTH_HORMONE, ti('growth'), 0.6), op(GENE_OPCODES.DIFFERENTIATE, ti('differentiation'), 0.4), op(GENE_OPCODES.APOPTOSIS, ti('cancerSuppression'), 0.5)] },
      { trigger: 'damage', strength: 0.5, instructions: [op(GENE_OPCODES.REPAIR_DNA, ti('repair'), 0.7), op(GENE_OPCODES.CHROMOSOME_REPAIR, ti('ploidyStability'), 0.6), op(GENE_OPCODES.HOMEOSTASIS, ti('longevity'), 0.4)] },
      { trigger: 'constitutive', strength: 0.5, instructions: [op(GENE_OPCODES.PLASTICITY, ti('memoryPlasticity'), 0.6), op(GENE_OPCODES.LEARN_RATE, ti('learnRate'), 0.5), op(GENE_OPCODES.SENSE_LIGHT, ti('lightSensitivity'), 0.4)] },
      { trigger: 'light', strength: 0.5, instructions: [op(GENE_OPCODES.SENSE_LIGHT, ti('lightSensitivity'), 0.7), op(GENE_OPCODES.PIGMENT, ti('camouflage'), 0.4), addT('lightSensitivity', 0.3)] },
      { trigger: 'constitutive', strength: 0.75, instructions: [op(GENE_OPCODES.OSMOREGULATE, ti('osmoticBalance'), 0.6), op(GENE_OPCODES.HOMEOSTASIS, ti('phTolerance'), 0.5), op(GENE_OPCODES.OXYGEN_TOLERANCE, ti('oxygenAffinity'), 0.4)] },
      { trigger: 'crowding', strength: 0.5, instructions: [op(GENE_OPCODES.ADHERE, ti('adhesion'), 0.5), op(GENE_OPCODES.JUNCTION_SIGNAL, ti('communication'), 0.4), addT('cooperation', 0.3)] }
    ]
  },
  {
    info: {
      id: 'cyanobacteria-photon',
      name: 'Cyanobacteria Photon',
      description: 'Photosynthetic cyanobacterium converting light into sugars while managing oxygen byproducts and UV stress.',
      chromosomeRange: [2, 4],
      basePairRange: [7200, 10500],
      tags: ['cyanobacteria', 'photosynthesis', 'light', 'oxygenic']
    },
    ploidy: 1,
    replicationFidelity: 0.99,
    defaultTrigger: 'light',
    cassettes: [
      { trigger: 'light', strength: 1.0, instructions: [op(GENE_OPCODES.PHOTOSYNTHESIZE, ti('photosynthesis'), 0.9), op(GENE_OPCODES.PIGMENT, ti('camouflage'), 0.3), addT('photosynthesis', 0.6), addT('sugarSynthesis', 0.5)] },
      { trigger: 'light', strength: 0.75, instructions: [op(GENE_OPCODES.SENSE_LIGHT, ti('lightSensitivity'), 0.8), op(GENE_OPCODES.FLAGELLA_FORCE, ti('motilityFlagella'), 0.3), addT('investigationDrive', 0.3)] },
      { trigger: 'light', strength: 0.75, instructions: [op(GENE_OPCODES.OXYGEN_TOLERANCE, ti('oxygenAffinity'), 0.7), op(GENE_OPCODES.DETOX, ti('detox'), 0.6), addT('detox', 0.4)] },
      { trigger: 'constitutive', strength: 0.5, instructions: [op(GENE_OPCODES.RADIATION_SHIELD, ti('radiationResistance'), 0.7), op(GENE_OPCODES.REPAIR_DNA, ti('repair'), 0.6), addT('radiationResistance', 0.4)] },
      { trigger: 'nutrient', strength: 0.75, instructions: [op(GENE_OPCODES.METABOLIZE, ti('metabolism'), 0.7), op(GENE_OPCODES.STORAGE, ti('storageCapacity'), 0.6), op(GENE_OPCODES.LIPID_SYNTH, ti('lipidSynthesis'), 0.5)] },
      { trigger: 'nutrient', strength: 0.5, instructions: [op(GENE_OPCODES.DIVIDE_SIGNAL, ti('division'), 0.6), op(GENE_OPCODES.ADHERE, ti('adhesion'), 0.5), op(GENE_OPCODES.EXTRACELLULAR_MATRIX, ti('extracellularMatrix'), 0.4)] }
    ]
  },
  {
    info: {
      id: 'protozoa-predator',
      name: 'Protozoa Predator',
      description: 'Motile diploid protozoan predator equipped with cilia, flagella, contractile cortex, sensory systems, and paralytic toxins.',
      chromosomeRange: [3, 5],
      basePairRange: [9500, 14000],
      tags: ['protozoa', 'predator', 'motility', 'sensory']
    },
    ploidy: 2,
    replicationFidelity: 0.992,
    defaultTrigger: 'nutrient',
    cassettes: [
      { trigger: 'constitutive', strength: 1.0, instructions: [op(GENE_OPCODES.CILIA_FORCE, ti('motilityCilia'), 0.9), op(GENE_OPCODES.FLAGELLA_FORCE, ti('motilityFlagella'), 0.6), addT('hydrodynamicShape', 0.4)] },
      { trigger: 'nutrient', strength: 0.75, instructions: [op(GENE_OPCODES.MUSCLE_CONTRACT, ti('motilityMuscle'), 0.7), op(GENE_OPCODES.PREDATION_STRENGTH, ti('aggression'), 0.8), op(GENE_OPCODES.TOXIN, ti('toxin'), 0.5)] },
      { trigger: 'nutrient', strength: 0.75, instructions: [op(GENE_OPCODES.DIGEST, ti('metabolism'), 0.8), op(GENE_OPCODES.METABOLIZE, ti('metabolism'), 0.6), op(GENE_OPCODES.DIGEST, ti('storageCapacity'), 0.4)] },
      { trigger: 'nutrient', strength: 0.75, instructions: [op(GENE_OPCODES.SENSE_CHEMICAL, ti('chemoSensitivity'), 0.8), op(GENE_OPCODES.SENSE_TOUCH, ti('touchSensitivity'), 0.5), op(GENE_OPCODES.SENSE_LIGHT, ti('lightSensitivity'), 0.5)] },
      { trigger: 'crowding', strength: 0.5, instructions: [op(GENE_OPCODES.CAMOUFLAGE, ti('camouflage'), 0.7), op(GENE_OPCODES.MEMBRANE_RIGIDITY, ti('armor'), 0.5), addT('fearResponse', 0.3)] },
      { trigger: 'damage', strength: 0.5, instructions: [op(GENE_OPCODES.REPAIR_DNA, ti('repair'), 0.7), op(GENE_OPCODES.REGENERATE, ti('repair'), 0.5), addT('longevity', 0.3)] }
    ]
  },
  {
    info: {
      id: 'colonial-progenitor',
      name: 'Colonial Progenitor',
      description: 'Diploid colony-forming progenitor with strong cell adhesion, extracellular matrix, junction signaling, and germline-stem differentiation.',
      chromosomeRange: [3, 6],
      basePairRange: [8500, 12800],
      tags: ['colonial', 'multicellular', 'adhesion', 'differentiation']
    },
    ploidy: 2,
    replicationFidelity: 0.994,
    defaultTrigger: 'crowding',
    cassettes: [
      { trigger: 'crowding', strength: 1.0, instructions: [op(GENE_OPCODES.ADHERE, ti('adhesion'), 0.9), op(GENE_OPCODES.EXTRACELLULAR_MATRIX, ti('extracellularMatrix'), 0.7), addT('adhesion', 0.5)] },
      { trigger: 'crowding', strength: 0.75, instructions: [op(GENE_OPCODES.JUNCTION_GAP, ti('communication'), 0.8), op(GENE_OPCODES.JUNCTION_SIGNAL, ti('cooperation'), 0.7), addT('cooperation', 0.5)] },
      { trigger: 'crowding', strength: 0.75, instructions: [op(GENE_OPCODES.DIFFERENTIATE, ti('differentiation'), 0.8), op(GENE_OPCODES.STEMNESS, ti('stemness'), 0.5), addT('differentiation', 0.4)] },
      { trigger: 'constitutive', strength: 0.75, instructions: [op(GENE_OPCODES.APOPTOSIS, ti('cancerSuppression'), 0.8), op(GENE_OPCODES.CHROMOSOME_REPAIR, ti('ploidyStability'), 0.6), op(GENE_OPCODES.REPAIR_DNA, ti('repair'), 0.5)] },
      { trigger: 'nutrient', strength: 0.75, instructions: [op(GENE_OPCODES.METABOLIZE, ti('metabolism'), 0.7), op(GENE_OPCODES.GROWTH_HORMONE, ti('growth'), 0.6), op(GENE_OPCODES.STORAGE, ti('storageCapacity'), 0.5)] },
      { trigger: 'damage', strength: 0.5, instructions: [op(GENE_OPCODES.GERM_CELL_SPEC, ti('germlineFidelity'), 0.6), op(GENE_OPCODES.REPAIR_DNA, ti('repair'), 0.6), addT('offspringInvestment', 0.35)] }
    ]
  }
];

export function listStarterGenomePresets(): GenomePresetInfo[] {
  return PRESET_DEFINITIONS.map((def) => ({
    id: def.info.id,
    name: def.info.name,
    description: def.info.description,
    chromosomeRange: [def.info.chromosomeRange[0], def.info.chromosomeRange[1]],
    basePairRange: [def.info.basePairRange[0], def.info.basePairRange[1]],
    tags: [...def.info.tags]
  }));
}

function randomIntergenic(rng: RandomSource, length: number, prefixTail: string): string {
  const bases = ['A', 'T', 'C', 'G'] as const;
  let out = '';
  let tail = prefixTail.slice(-3);
  for (let i = 0; i < length; i += 1) {
    let b = bases[rng.int(0, 3)]!;
    let guard = 0;
    while (tail.length >= 3 && tail.slice(-3) + b === 'TATA' && guard < 8) {
      b = bases[rng.int(0, 3)]!;
      guard += 1;
    }
    if (tail.slice(-3) + b === 'TATA') b = 'C';
    out += b;
    tail = (tail + b).slice(-3);
  }
  return out;
}

function buildChromosomeSequence(
  rng: RandomSource,
  totalLength: number,
  cassettes: string[]
): string {
  const k = cassettes.length;
  if (k === 0) return randomIntergenic(rng, totalLength, '');
  const cassetteBp = cassettes.reduce((sum, c) => sum + c.length, 0);
  const intergenicTotal = Math.max(k + 1, totalLength - cassetteBp);
  const weights = Array.from({ length: k + 1 }, () => 0.4 + rng.next());
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const gaps: number[] = weights.map((w) => Math.max(20, Math.floor((intergenicTotal * w) / weightSum)));
  let assigned = gaps.reduce((a, b) => a + b, 0);
  let idx = 0;
  while (assigned < intergenicTotal) {
    gaps[idx % gaps.length]! += 1;
    assigned += 1;
    idx += 1;
  }
  while (assigned > intergenicTotal) {
    const gi = idx % gaps.length;
    if (gaps[gi]! > 20) {
      gaps[gi]! -= 1;
      assigned -= 1;
    }
    idx += 1;
    if (idx > intergenicTotal * 4) break;
  }

  let seq = '';
  for (let i = 0; i < k; i += 1) {
    seq += randomIntergenic(rng, gaps[i]!, seq);
    seq += cassettes[i]!;
  }
  seq += randomIntergenic(rng, gaps[k]!, seq);
  return seq;
}

function createAllelicHomolog(rng: RandomSource, reference: string, chromosomeId: string, divergenceRate: number): string {
  const genes = findAndDecodeGenes(reference, chromosomeId);
  const protectedPos = new Set<number>();
  for (const gene of genes) {
    for (let p = gene.start; p < gene.start + 18; p += 1) protectedPos.add(p);
    for (let p = gene.end - 8; p < gene.end; p += 1) if (p >= 0) protectedPos.add(p);
  }
  const bases = ['A', 'T', 'C', 'G'];
  const chars = reference.split('');
  for (let i = 0; i < chars.length; i += 1) {
    if (protectedPos.has(i)) continue;
    if (rng.next() < divergenceRate) {
      const current = chars[i]!;
      const alternatives = bases.filter((b) => b !== current);
      chars[i] = alternatives[rng.int(0, alternatives.length - 1)]!;
    }
  }
  return chars.join('');
}

export function createStarterGenome(presetId: string, rng: RandomSource, lineageId?: string): Genome {
  const def = PRESET_DEFINITIONS.find((d) => d.info.id === presetId) ?? PRESET_DEFINITIONS[2]!;
  const ploidy = clamp(def.ploidy, 1, 8);
  const chromCount = rng.int(def.info.chromosomeRange[0], def.info.chromosomeRange[1]);
  const totalBp = rng.int(def.info.basePairRange[0], def.info.basePairRange[1]);

  const chromWeights = Array.from({ length: chromCount }, () => 0.7 + rng.next() * 0.6);
  const weightSum = chromWeights.reduce((a, b) => a + b, 0);
  const chromLengths = chromWeights.map((w) => Math.max(1200, Math.floor((totalBp * w) / weightSum)));
  let lenDiff = totalBp - chromLengths.reduce((a, b) => a + b, 0);
  let li = 0;
  while (lenDiff !== 0 && li < totalBp * 4) {
    const ci = li % chromCount;
    if (lenDiff > 0) {
      chromLengths[ci]! += 1;
      lenDiff -= 1;
    } else if (chromLengths[ci]! > 1200) {
      chromLengths[ci]! -= 1;
      lenDiff += 1;
    }
    li += 1;
  }

  const totalGenes = rng.int(8, 16);
  const geneCounts = new Array<number>(chromCount).fill(1);
  let remainingGenes = totalGenes - chromCount;
  let gi = 0;
  while (remainingGenes > 0) {
    const ci = rng.int(0, chromCount - 1);
    if (geneCounts[ci]! < 5) {
      geneCounts[ci]! += 1;
      remainingGenes -= 1;
    }
    gi += 1;
    if (gi > 1000) break;
  }

  const chromosomes = [];
  for (let c = 0; c < chromCount; c += 1) {
    const cassetteCount = geneCounts[c]!;
    const cassettes: string[] = [];
    for (let g = 0; g < cassetteCount; g += 1) {
      const template = def.cassettes[rng.int(0, def.cassettes.length - 1)]!;
      const instructions = template.instructions.map((inst) => ({
        opcode: inst.opcode,
        target: rng.next() < 0.25 ? (inst.target + rng.int(1, 5)) % 64 : inst.target,
        operand: clamp(Math.round((inst.operand + rng.gaussian() * 0.12) * 32) / 32, -1, 0.96875)
      }));
      if (rng.next() < 0.45) {
        instructions.push(addT(TRAIT_NAMES[rng.int(0, TRAIT_NAMES.length - 1)]!, clamp(rng.gaussian() * 0.4, -0.8, 0.8)));
      }
      const strengthChoices = [1.0, 0.75, 0.5, 0.28, template.strength];
      const strength = strengthChoices[rng.int(0, strengthChoices.length - 1)]!;
      cassettes.push(encodeGeneSegment({ instructions, promoterStrength: strength, trigger: template.trigger ?? def.defaultTrigger }));
    }

    const homolog0 = buildChromosomeSequence(rng, chromLengths[c]!, cassettes);
    const homologs: string[] = [homolog0];
    for (let h = 1; h < ploidy; h += 1) {
      homologs.push(createAllelicHomolog(rng, homolog0, `ch_${c + 1}`, 0.0015));
    }
    chromosomes.push({
      id: `ch_${c + 1}`,
      label: `${def.info.name} chromosome ${c + 1}`,
      homologs
    });
  }

  return {
    chromosomes,
    epigenetics: [],
    replicationFidelity: roundFidelity(def.replicationFidelity + rng.gaussian() * 0.0008),
    lineageId: lineageId ?? `${def.info.id}-lineage`,
    generation: 0
  };
}

function roundFidelity(v: number): number {
  return Math.round(clamp(v, 0.97, 0.998) * 100000) / 100000;
}

export function genomeFingerprint(genome: Genome): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  const feed = (text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      h ^= BigInt(code & 0xff);
      h = (h * prime) & mask;
    }
  };
  feed(`g1|${genome.chromosomes.length}|`);
  for (const chrom of genome.chromosomes) {
    feed(`c:${chrom.id}:${chrom.homologs.length}:`);
    for (const homolog of chrom.homologs) {
      feed(`${homolog.length}:${homolog};`);
    }
  }
  return h.toString(16).padStart(16, '0');
}
