import { GENE_OPCODES, RARITY_LEVELS } from '@biology/shared';
import type {
  GeneCardBlueprint,
  GeneInstruction,
  GeneProgramSummary,
  RarityLevel,
  RandomSource,
  TriggerKind
} from '@biology/shared';
import {
  CODING_SEQUENCE_OFFSET,
  INSTRUCTION_BASE_LENGTH,
  analyzeProtein,
  coerceBaseSequence,
  encodeGeneSegment,
  encodeProtein,
  findAndDecodeGenes,
  validateBaseSequence
} from './dna';
import { summarizeInstructions, traitIndexByName } from './program';
import { clamp, hash8 } from './utils';

const FIXED_CREATED_AT = '2027-01-01T00:00:00.000Z';
const BASE4 = { A: 0, C: 1, G: 2, T: 3 } as Record<string, number>;

function addTraitInst(traitName: string, operand: number): GeneInstruction {
  const idx = traitIndexByName(traitName);
  return {
    opcode: GENE_OPCODES.ADD_TRAIT,
    target: idx >= 0 ? idx : 0,
    operand: clamp(Math.round(operand * 32) / 32, -1, 0.96875)
  };
}

function codeInst(opcode: number, operand: number, targetTrait?: string): GeneInstruction {
  return {
    opcode,
    target: targetTrait ? Math.max(0, traitIndexByName(targetTrait)) : 0,
    operand: clamp(Math.round(operand * 32) / 32, -1, 0.96875)
  };
}

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'gene';
}

export function createBlueprintFromInstructions(input: {
  name: string;
  description: string;
  instructions: GeneInstruction[];
  rarity: RarityLevel;
  origin: GeneCardBlueprint['origin'];
  originZone: 'normal' | 'special';
  promoterStrength?: number;
  trigger?: TriggerKind;
  customGraphId?: string | null;
}): GeneCardBlueprint {
  const dnaSegment = encodeGeneSegment({
    instructions: input.instructions,
    promoterStrength: input.promoterStrength,
    trigger: input.trigger
  });
  const decoded = findAndDecodeGenes(dnaSegment, 'blueprint');
  const summary = decoded[0]?.summary ?? summarizeInstructions(input.instructions);

  return {
    id: `card_${slugify(input.name)}_${hash8(input.name + '|' + input.description + '|' + dnaSegment)}`,
    name: input.name,
    description: input.description,
    rarity: input.rarity,
    origin: input.origin,
    originZone: input.originZone,
    creatorId: null,
    dnaSegment,
    summary,
    customGraphId: input.customGraphId ?? null,
    createdAt: FIXED_CREATED_AT
  };
}

export function programBlueprintFromSequence(
  name: string,
  description: string,
  dnaSegment: string,
  rarity: RarityLevel,
  origin: GeneCardBlueprint['origin'],
  originZone: 'normal' | 'special'
): GeneCardBlueprint {
  const validation = validateBaseSequence(dnaSegment);
  const segment = validation.valid ? validation.normalized : coerceBaseSequence(dnaSegment).sequence;
  const genes = findAndDecodeGenes(segment, 'programmed');

  let summary: GeneProgramSummary;
  if (genes.length > 0) {
    summary = genes[0]!.summary;
    if (genes.length > 1) {
      summary = {
        ...summary,
        summary: `${summary.summary} (+${genes.length - 1} additional cassette(s) in segment; showing first gene)`,
        tags: [...new Set([...summary.tags, 'multi-cassette'])]
      };
    }
  } else {
    const pseudo: GeneInstruction[] = [];
    for (let i = 0; i + 3 <= segment.length && pseudo.length < 64; i += 3) {
      const c0 = BASE4[segment[i]!] ?? 0;
      const c1 = BASE4[segment[i + 1]!] ?? 0;
      const c2 = BASE4[segment[i + 2]!] ?? 0;
      const codonVal = c0 * 16 + c1 * 4 + c2;
      const k = i / 3;
      pseudo.push({
        opcode: codonVal & 63,
        target: (codonVal * 7 + k * 13) & 63,
        operand: Math.round((((codonVal * 11 + k * 5) % 63) - 31)) / 32
      });
    }
    const baseSummary = summarizeInstructions(pseudo.length > 0 ? pseudo : [{ opcode: 0, target: 0, operand: 0 }]);
    const aa = encodeProtein(segment);
    const protein = analyzeProtein(aa);
    summary = {
      ...baseSummary,
      tags: [...new Set([...baseSummary.tags, 'partial-cassette'])],
      summary: `Partial/unterminated sequence (${segment.length} bp, ${protein.length} aa translated, stability ${protein.stability.toFixed(2)}, folding ${protein.foldingEfficiency.toFixed(2)}): ${baseSummary.summary}`
    };
  }

  return {
    id: `seq_${slugify(name)}_${hash8(name + segment)}`,
    name,
    description,
    rarity,
    origin,
    originZone,
    creatorId: null,
    dnaSegment: segment,
    summary,
    customGraphId: null,
    createdAt: FIXED_CREATED_AT
  };
}

interface BuiltinSpec {
  slug: string;
  name: string;
  description: string;
  rarity: RarityLevel;
  trigger: TriggerKind;
  strength: number;
  instructions: GeneInstruction[];
}

const BUILTIN_SPECS: BuiltinSpec[] = [
  {
    slug: 'metabolic-burst',
    name: 'Glycolytic Surge',
    description: 'Rapidly catabolizes environmental sugars into ATP and metabolic intermediates.',
    rarity: 'common',
    trigger: 'nutrient',
    strength: 1.0,
    instructions: [codeInst(GENE_OPCODES.METABOLIZE, 0.8, 'metabolism'), codeInst(GENE_OPCODES.DIGEST, 0.6, 'metabolism'), addTraitInst('sugarSynthesis', 0.4)]
  },
  {
    slug: 'metabolic-efficiency',
    name: 'Lipid Reserve Cycle',
    description: 'Converts surplus carbon into lipid reserves for starvation resistance.',
    rarity: 'common',
    trigger: 'nutrient',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.LIPID_SYNTH, 0.7, 'lipidSynthesis'), codeInst(GENE_OPCODES.STORAGE, 0.6, 'storageCapacity'), addTraitInst('storageCapacity', 0.35)]
  },
  {
    slug: 'chemosynthesis-core',
    name: 'Sulfide Chemosynthesis',
    description: 'Harvests chemical redox gradients to synthesize organic molecules in darkness.',
    rarity: 'adaptive',
    trigger: 'nutrient',
    strength: 0.75,
    instructions: [addTraitInst('chemosynthesis', 0.75), codeInst(GENE_OPCODES.METABOLIZE, 0.5, 'chemosynthesis'), addTraitInst('chemosynthesis', 0.35)]
  },
  {
    slug: 'photosynthetic-light-harvesting',
    name: 'Chlorophyll Light Harvesting',
    description: 'Captures photons to drive carbon fixation and sugar synthesis.',
    rarity: 'adaptive',
    trigger: 'light',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.PHOTOSYNTHESIZE, 0.85, 'photosynthesis'), codeInst(GENE_OPCODES.PIGMENT, 0.3, 'photosynthesis'), addTraitInst('photosynthesis', 0.4)]
  },
  {
    slug: 'photosynthetic-carbon-fix',
    name: 'Calvin Cycle Booster',
    description: 'Enhances photosynthetic carbon assimilation and carbohydrate storage.',
    rarity: 'common',
    trigger: 'light',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.PHOTOSYNTHESIZE, 0.7, 'sugarSynthesis'), addTraitInst('sugarSynthesis', 0.6), codeInst(GENE_OPCODES.STORAGE, 0.3, 'storageCapacity')]
  },
  {
    slug: 'flagellar-propulsion',
    name: 'Flagellar Rotor',
    description: 'Builds a rotating flagellum for directed swimming motility.',
    rarity: 'common',
    trigger: 'constitutive',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.FLAGELLA_FORCE, 0.85, 'motilityFlagella'), addTraitInst('motilityFlagella', 0.4), addTraitInst('hydrodynamicShape', 0.25)]
  },
  {
    slug: 'ciliary-rowing',
    name: 'Ciliary Oar Array',
    description: 'Synchronizes dense cilia beats for fine maneuvering and feeding currents.',
    rarity: 'common',
    trigger: 'constitutive',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.CILIA_FORCE, 0.85, 'motilityCilia'), addTraitInst('motilityCilia', 0.4), addTraitInst('hydrodynamicShape', 0.2)]
  },
  {
    slug: 'muscle-fiber-bundle',
    name: 'Contractile Myofiber',
    description: 'Assembles actomyosin bundles capable of powerful contractions.',
    rarity: 'rare',
    trigger: 'crowding',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.MUSCLE_CONTRACT, 0.9, 'motilityMuscle'), codeInst(GENE_OPCODES.GROWTH_HORMONE, 0.4, 'growth'), addTraitInst('motilityMuscle', 0.35)]
  },
  {
    slug: 'cell-adhesion-cadherin',
    name: 'Cadherin Junction',
    description: 'Mediates cell-cell adhesion to initiate colonial multicellularity.',
    rarity: 'common',
    trigger: 'crowding',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.ADHERE, 0.85, 'adhesion'), codeInst(GENE_OPCODES.JUNCTION_GAP, 0.4, 'adhesion'), addTraitInst('cooperation', 0.25)]
  },
  {
    slug: 'extracellular-matrix-mesh',
    name: 'Collagen Matrix Mesh',
    description: 'Secretes extracellular matrix scaffolding for tissue cohesion.',
    rarity: 'adaptive',
    trigger: 'crowding',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.EXTRACELLULAR_MATRIX, 0.85, 'extracellularMatrix'), codeInst(GENE_OPCODES.ADHERE, 0.5, 'extracellularMatrix'), addTraitInst('structuralDensity', 0.25)]
  },
  {
    slug: 'multicellular-junction-signal',
    name: 'Gap Junction Relay',
    description: 'Relays chemical and electrical signals between neighboring cells.',
    rarity: 'rare',
    trigger: 'crowding',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.JUNCTION_SIGNAL, 0.8, 'communication'), codeInst(GENE_OPCODES.JUNCTION_GAP, 0.7, 'communication'), addTraitInst('differentiation', 0.3)]
  },
  {
    slug: 'armor-plate',
    name: 'Sclerotin Carapace',
    description: 'Reinforces the cell envelope with rigid protective plates.',
    rarity: 'common',
    trigger: 'constitutive',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.ARMOR, 0.85, 'armor'), codeInst(GENE_OPCODES.MEMBRANE_RIGIDITY, 0.5, 'armor'), addTraitInst('armor', 0.3)]
  },
  {
    slug: 'heavy-mineral-carapace',
    name: 'Silica Frustule Armor',
    description: 'Biomineralizes a heavy silica shell against crushing predators.',
    rarity: 'epic',
    trigger: 'damage',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.ARMOR, 0.95, 'armor'), addTraitInst('structuralDensity', 0.7), codeInst(GENE_OPCODES.MEMBRANE_RIGIDITY, 0.6, 'structuralDensity')]
  },
  {
    slug: 'paralytic-toxin-secretion',
    name: 'Paralytic Venom',
    description: 'Synthesizes and secretes fast-acting paralytic toxins against prey and competitors.',
    rarity: 'adaptive',
    trigger: 'crowding',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.TOXIN, 0.8, 'toxin'), codeInst(GENE_OPCODES.PREDATION_STRENGTH, 0.5, 'aggression'), addTraitInst('toxin', 0.3)]
  },
  {
    slug: 'neurotoxin-cocktail',
    name: 'Neurotoxin Cocktail',
    description: 'Mixes potent neuromuscular blockers for high-stakes predation.',
    rarity: 'rare',
    trigger: 'nutrient',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.TOXIN, 0.9, 'toxin'), addTraitInst('toxin', 0.55), codeInst(GENE_OPCODES.PREDATION_STRENGTH, 0.6, 'aggression')]
  },
  {
    slug: 'antitoxin-neutralizer',
    name: 'Antitoxin Neutralizer',
    description: 'Produces specific binding proteins that neutralize external toxins.',
    rarity: 'common',
    trigger: 'toxin',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.ANTITOXIN, 0.85, 'antitoxin'), codeInst(GENE_OPCODES.DETOX, 0.5, 'detox'), addTraitInst('antitoxin', 0.35)]
  },
  {
    slug: 'broad-detox-pump',
    name: 'Xenobiotic Efflux Pump',
    description: 'Exports harmful xenobiotics and oxidizes toxic compounds.',
    rarity: 'adaptive',
    trigger: 'toxin',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.DETOX, 0.9, 'detox'), codeInst(GENE_OPCODES.ANTITOXIN, 0.5, 'antitoxin'), addTraitInst('detox', 0.3)]
  },
  {
    slug: 'synaptic-plasticity',
    name: 'Synaptic Plasticity Cascade',
    description: 'Strengthens experience-dependent synaptic remodeling.',
    rarity: 'rare',
    trigger: 'constitutive',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.PLASTICITY, 0.85, 'memoryPlasticity'), codeInst(GENE_OPCODES.LEARN_RATE, 0.6, 'learnRate'), addTraitInst('memoryPlasticity', 0.35)]
  },
  {
    slug: 'rapid-hebbian-learner',
    name: 'Hebbian Fast Learner',
    description: 'Tightly couples synaptic plasticity and reinforcement learning rates.',
    rarity: 'epic',
    trigger: 'constitutive',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.LEARN_RATE, 0.9, 'learnRate'), codeInst(GENE_OPCODES.PLASTICITY, 0.8, 'memoryPlasticity'), codeInst(GENE_OPCODES.RL_REWARD_BIAS, 0.5, 'rlGamma')]
  },
  {
    slug: 'light-photoreceptor',
    name: 'Rhodopsin Photoreceptor',
    description: 'Detects light intensity and direction for phototaxis.',
    rarity: 'common',
    trigger: 'light',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.SENSE_LIGHT, 0.85, 'lightSensitivity'), codeInst(GENE_OPCODES.PIGMENT, 0.4, 'camouflage'), addTraitInst('lightSensitivity', 0.35)]
  },
  {
    slug: 'chemical-chemoreceptor',
    name: 'Olfactory Chemoreceptor',
    description: 'Senses dissolved chemical gradients to locate food.',
    rarity: 'common',
    trigger: 'nutrient',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.SENSE_CHEMICAL, 0.85, 'chemoSensitivity'), codeInst(GENE_OPCODES.DIGEST, 0.3, 'hungerDrive'), addTraitInst('chemoSensitivity', 0.35)]
  },
  {
    slug: 'mechanosensory-touch',
    name: 'Mechanosensory Bristle',
    description: 'Transduces physical contact and pressure into pain and reflex signals.',
    rarity: 'common',
    trigger: 'damage',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.SENSE_TOUCH, 0.85, 'touchSensitivity'), addTraitInst('painResponse', 0.45), addTraitInst('touchSensitivity', 0.3)]
  },
  {
    slug: 'dna-repair-enzyme',
    name: 'Nucleotide Excision Repair',
    description: 'Excises UV-damaged pyrimidine dimers and restores DNA integrity.',
    rarity: 'adaptive',
    trigger: 'damage',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.REPAIR_DNA, 0.9, 'repair'), codeInst(GENE_OPCODES.CHROMOSOME_REPAIR, 0.7, 'repair'), addTraitInst('germlineFidelity', 0.3)]
  },
  {
    slug: 'apoptosis-surveillance',
    name: 'Apoptotic Sentinel',
    description: 'Triggers programmed cell death in damaged cells to suppress tumors.',
    rarity: 'rare',
    trigger: 'damage',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.APOPTOSIS, 0.8, 'apoptosis'), addTraitInst('cancerSuppression', 0.65), codeInst(GENE_OPCODES.HOMEOSTASIS, 0.3, 'longevity')]
  },
  {
    slug: 'immune-memory-b-cells',
    name: 'Clonal Immune Memory',
    description: 'Maintains adaptive lymphocyte memory and viral resistance.',
    rarity: 'rare',
    trigger: 'damage',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.IMMUNE_MEMORY, 0.85, 'immuneStrength'), codeInst(GENE_OPCODES.VIRAL_RESISTANCE, 0.6, 'viralResistance'), addTraitInst('antigenDiversity', 0.3)]
  },
  {
    slug: 'endosymbiotic-uptake',
    name: 'Endosymbiont Engulfment',
    description: 'Engulfs and domesticates free-living microbes into intracellular symbionts.',
    rarity: 'epic',
    trigger: 'nutrient',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.ENDOSYMBIOSIS_UPTAKE, 0.85, 'symbiosisAffinity'), addTraitInst('symbiosisAffinity', 0.45), codeInst(GENE_OPCODES.METABOLIZE, 0.4, 'chemosynthesis')]
  },
  {
    slug: 'hgt-competence-pilus',
    name: 'Natural Competence Pilus',
    description: 'Imports exogenous DNA fragments and promotes recombination.',
    rarity: 'rare',
    trigger: 'crowding',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.HGT_UPTAKE, 0.85, 'hgtCompetence'), codeInst(GENE_OPCODES.RECOMBINATION_RATE, 0.5, 'crossoverRate'), addTraitInst('hgtCompetence', 0.3)]
  },
  {
    slug: 'mating-display-plumage',
    name: 'Courtship Display Organ',
    description: 'Combines visual ornamentation and pheromonal display to attract mates.',
    rarity: 'rare',
    trigger: 'crowding',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.MATE_PREFERENCE, 0.75, 'matingDrive'), codeInst(GENE_OPCODES.BIOLUMINESCENCE, 0.5, 'bioluminescence'), addTraitInst('courtshipDisplay', 0.55)]
  },
  {
    slug: 'thermotolerance-shock',
    name: 'Heat Shock Chaperones',
    description: 'Folds thermally stressed proteins and stabilizes cellular membranes.',
    rarity: 'adaptive',
    trigger: 'temperature',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.THERMOREGULATE, 0.85, 'heatTolerance'), codeInst(GENE_OPCODES.REPAIR_DNA, 0.5, 'repair'), addTraitInst('heatTolerance', 0.4)]
  },
  {
    slug: 'osmotic-regulator',
    name: 'Halophilic Osmolyte Pump',
    description: 'Balances intracellular osmolytes across saline environments.',
    rarity: 'common',
    trigger: 'constitutive',
    strength: 0.75,
    instructions: [codeInst(GENE_OPCODES.OSMOREGULATE, 0.85, 'osmoticBalance'), addTraitInst('salinityTolerance', 0.55), addTraitInst('osmoticBalance', 0.3)]
  },
  {
    slug: 'crypsis-camouflage',
    name: 'Chromatic Crypsis',
    description: 'Dynamically adjusts pigmentation to blend with surroundings.',
    rarity: 'adaptive',
    trigger: 'crowding',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.CAMOUFLAGE, 0.9, 'camouflage'), codeInst(GENE_OPCODES.PIGMENT, 0.6, 'camouflage'), addTraitInst('camouflage', 0.3)]
  },
  {
    slug: 'bioluminescent-lantern',
    name: 'Luciferin Lantern',
    description: 'Emits cold bioluminescent light for signaling and lure displays.',
    rarity: 'rare',
    trigger: 'crowding',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.BIOLUMINESCENCE, 0.95, 'bioluminescence'), addTraitInst('communication', 0.45), addTraitInst('bioluminescence', 0.3)]
  },
  {
    slug: 'germline-stemness-niche',
    name: 'Pluripotent Germline Niche',
    description: 'Maintains pluripotent stem cells dedicated to germline specification.',
    rarity: 'epic',
    trigger: 'constitutive',
    strength: 0.5,
    instructions: [codeInst(GENE_OPCODES.STEMNESS, 0.8, 'stemness'), codeInst(GENE_OPCODES.GERM_CELL_SPEC, 0.7, 'germlineFidelity'), addTraitInst('offspringInvestment', 0.35)]
  },
  {
    slug: 'singularity-homeostasis-core',
    name: 'Autopoietic Homeostasis Core',
    description: 'Master regulatory network integrating repair, metabolism, immunity, and plasticity.',
    rarity: 'singularity',
    trigger: 'constitutive',
    strength: 0.75,
    instructions: [
      codeInst(GENE_OPCODES.HOMEOSTASIS, 0.85, 'osmoticBalance'),
      codeInst(GENE_OPCODES.REPAIR_DNA, 0.8, 'repair'),
      codeInst(GENE_OPCODES.METABOLIZE, 0.7, 'metabolism'),
      codeInst(GENE_OPCODES.IMMUNE_MEMORY, 0.6, 'immuneStrength'),
      codeInst(GENE_OPCODES.PLASTICITY, 0.6, 'memoryPlasticity'),
      addTraitInst('longevity', 0.6)
    ]
  },
  {
    slug: 'singularity-anaerobic-photosynth',
    name: 'Anoxygenic Photoengine',
    description: 'Rare anoxygenic phototrophic engine coupling anaerobic metabolism to light capture.',
    rarity: 'singularity',
    trigger: 'light',
    strength: 0.75,
    instructions: [
      codeInst(GENE_OPCODES.PHOTOSYNTHESIZE, 0.85, 'photosynthesis'),
      codeInst(GENE_OPCODES.ANAEROBIC, 0.85, 'anaerobicCapacity'),
      codeInst(GENE_OPCODES.ENDOSYMBIOSIS_UPTAKE, 0.6, 'chemosynthesis'),
      addTraitInst('chemosynthesis', 0.5)
    ]
  }
];

export function createBuiltinGeneLibrary(): GeneCardBlueprint[] {
  return BUILTIN_SPECS.map((spec) => {
    const card = createBlueprintFromInstructions({
      name: spec.name,
      description: spec.description,
      instructions: spec.instructions,
      rarity: spec.rarity,
      origin: 'natural',
      originZone: 'normal',
      promoterStrength: spec.strength,
      trigger: spec.trigger
    });
    return {
      ...card,
      id: `builtin-${spec.slug}-${hash8(card.dnaSegment).slice(0, 6)}`
    };
  });
}

export function generateMutantGeneCard(parent: GeneCardBlueprint, rng: RandomSource, rarityBoost?: number): GeneCardBlueprint {
  const original = coerceBaseSequence(parent.dnaSegment).sequence;
  const chars = original.split('');
  const genes = findAndDecodeGenes(original, 'mutant');

  const codingPositions: number[] = [];
  for (const gene of genes) {
    const start = gene.start + CODING_SEQUENCE_OFFSET;
    const end = Math.max(start, gene.end - 8);
    for (let p = start; p < end && p < chars.length; p += 1) codingPositions.push(p);
  }

  const mutationCount = rng.int(1, 4);
  for (let m = 0; m < mutationCount && chars.length > 0; m += 1) {
    const useCoding = codingPositions.length > 0 && rng.next() < 0.78;
    const pos = useCoding
      ? codingPositions[rng.int(0, codingPositions.length - 1)]!
      : rng.int(0, chars.length - 1);
    const current = chars[pos]!;
    const choices = ['A', 'T', 'C', 'G'].filter((b) => b !== current);
    chars[pos] = choices[rng.int(0, choices.length - 1)]!;
  }

  let mutated = chars.join('');
  if (mutated === original && chars.length > 0) {
    const pos = rng.int(0, chars.length - 1);
    chars[pos] = chars[pos] === 'A' ? 'C' : 'A';
    mutated = chars.join('');
  }

  const decoded = findAndDecodeGenes(mutated, 'mutant');
  let summary: GeneProgramSummary;
  if (decoded.length > 0) {
    summary = decoded.length === 1 ? decoded[0]!.summary : summarizeInstructions(decoded.flatMap((g) => g.instructions));
  } else {
    summary = programBlueprintFromSequence(parent.name, parent.description, mutated, parent.rarity, parent.origin, parent.originZone).summary;
  }

  const currentRarityIdx = Math.max(0, RARITY_LEVELS.indexOf(parent.rarity));
  const rb = Number.isFinite(rarityBoost) ? rarityBoost! : 0;
  let steps = rb >= 1 ? Math.floor(rb) : 0;
  const chance = rb > 0 && rb < 1 ? clamp(0.2 + rb, 0, 0.95) : 0.2;
  if (rng.next() < chance) steps += 1;
  const newRarity = RARITY_LEVELS[clamp(currentRarityIdx + steps, 0, RARITY_LEVELS.length - 1)]!;

  return {
    ...parent,
    id: `${parent.id.replace(/_m[0-9a-f]+$/, '')}_m${hash8(mutated + ':' + rng.int(0, 1e9)).slice(0, 8)}`,
    rarity: newRarity,
    name: `${parent.name} (mutant)`.slice(0, 120),
    dnaSegment: mutated,
    summary,
    createdAt: new Date().toISOString()
  };
}
