export type Base = 'A' | 'T' | 'C' | 'G';
export type TriggerKind = 'constitutive' | 'nutrient' | 'light' | 'temperature' | 'toxin' | 'crowding' | 'damage';

export interface Chromosome {
  id: string;
  label: string;
  homologs: string[];
}

export interface EpigeneticMark {
  chromosomeId: string;
  position: number;
  methylation: number;
  activation: number;
  stabilityGenerations: number;
}

export type MutationType =
  | 'substitution'
  | 'insertion'
  | 'deletion'
  | 'duplication'
  | 'inversion'
  | 'transposition'
  | 'aneuploidy'
  | 'recombination';

export interface MutationEvent {
  type: MutationType;
  chromosomeId: string;
  start: number;
  length: number;
  generation: number;
  cause: 'replication' | 'uv' | 'radiation' | 'chemical' | 'virus' | 'player' | 'hgt';
  lethal: boolean;
  neutral: boolean;
  summary: string;
}

export interface Genome {
  chromosomes: Chromosome[];
  epigenetics: EpigeneticMark[];
  replicationFidelity: number;
  lineageId: string;
  generation: number;
}

export interface GeneInstruction {
  opcode: number;
  target: number;
  operand: number;
}

export interface GeneProgramSummary {
  dominantTraits: string[];
  instructionCount: number;
  complexity: number;
  expressionCost: number;
  summary: string;
  tags: string[];
}

export interface DecodedGene {
  id: string;
  chromosomeId: string;
  start: number;
  end: number;
  promoterStrength: number;
  trigger: TriggerKind;
  codingSequence: string;
  aminoAcids: string;
  instructions: GeneInstruction[];
  summary: GeneProgramSummary;
}

export interface ExpressionEnvironment {
  nutrientLevel: number;
  lightLevel: number;
  temperature: number;
  toxinLevel: number;
  crowdDensity: number;
  damageLevel: number;
}

export interface TraitProfile {
  values: number[];
}

export interface ProteinAnalysis {
  length: number;
  hydrophobicFraction: number;
  chargedFraction: number;
  polarityIndex: number;
  stability: number;
  foldingEfficiency: number;
}

export interface GenomeExpression {
  genes: Array<DecodedGene & { expressionLevel: number }>;
  traits: TraitProfile;
  proteinProfile: {
    averageStability: number;
    averageFoldingEfficiency: number;
    energyDemand: number;
    metabolicCapacity: number;
  };
  expressionCost: number;
  dnaLength: number;
}

export interface MutationOptions {
  baseRate: number;
  uvIntensity: number;
  radiationLevel: number;
  chemicalMutagenLevel: number;
  viralLoad: number;
  generation: number;
}

export interface MutationResult {
  genome: Genome;
  events: MutationEvent[];
  fitnessDeltaEstimate: number;
}

export interface RandomSource {
  next(): number;
  int(minInclusive: number, maxInclusive: number): number;
  pick<T>(items: readonly T[]): T;
  gaussian(): number;
}

export const BASES: readonly Base[] = ['A', 'T', 'C', 'G'];

export const STANDARD_CODON_TABLE: Record<string, string> = {
  TTT: 'F', TTC: 'F', TTA: 'L', TTG: 'L', TCT: 'S', TCC: 'S', TCA: 'S', TCG: 'S',
  TAT: 'Y', TAC: 'Y', TAA: '*', TAG: '*', TGT: 'C', TGC: 'C', TGA: '*', TGG: 'W',
  CTT: 'L', CTC: 'L', CTA: 'L', CTG: 'L', CCT: 'P', CCC: 'P', CCA: 'P', CCG: 'P',
  CAT: 'H', CAC: 'H', CAA: 'Q', CAG: 'Q', CGT: 'R', CGC: 'R', CGA: 'R', CGG: 'R',
  ATT: 'I', ATC: 'I', ATA: 'I', ATG: 'M', ACT: 'T', ACC: 'T', ACA: 'T', ACG: 'T',
  AAT: 'N', AAC: 'N', AAA: 'K', AAG: 'K', AGT: 'S', AGC: 'S', AGA: 'R', AGG: 'R',
  GTT: 'V', GTC: 'V', GTA: 'V', GTG: 'V', GCT: 'A', GCC: 'A', GCA: 'A', GCG: 'A',
  GAT: 'D', GAC: 'D', GAA: 'E', GAG: 'E', GGT: 'G', GGC: 'G', GGA: 'G', GGG: 'G'
};

export const TRAIT_NAMES = [
  'metabolism', 'growth', 'division', 'adhesion', 'differentiation', 'repair', 'motilityFlagella', 'motilityCilia',
  'motilityMuscle', 'armor', 'toxin', 'antitoxin', 'photosynthesis', 'chemosynthesis', 'sugarSynthesis', 'lipidSynthesis',
  'detox', 'oxygenAffinity', 'anaerobicCapacity', 'heatTolerance', 'coldTolerance', 'phTolerance', 'salinityTolerance',
  'radiationResistance', 'lightSensitivity', 'chemoSensitivity', 'touchSensitivity', 'painResponse', 'investigationDrive',
  'fearResponse', 'hungerDrive', 'matingDrive', 'aggression', 'cooperation', 'communication', 'memoryPlasticity',
  'learnRate', 'rlGamma', 'rlLambda', 'immuneStrength', 'antigenDiversity', 'viralResistance', 'hgtCompetence',
  'symbiosisAffinity', 'germlineFidelity', 'mutationRate', 'crossoverRate', 'ploidyStability', 'stemness', 'apoptosis',
  'extracellularMatrix', 'bioluminescence', 'camouflage', 'structuralDensity', 'storageCapacity', 'recombinationBias',
  'courtshipDisplay', 'offspringInvestment', 'osmoticBalance', 'membraneFluidity', 'hydrodynamicShape', 'longevity',
  'cancerSuppression'
] as const;

export type TraitName = (typeof TRAIT_NAMES)[number];

export const GENE_OPCODES = {
  NOP: 0,
  SET_TRAIT: 1,
  ADD_TRAIT: 2,
  MUL_TRAIT: 3,
  MAX_TRAIT: 4,
  MIN_TRAIT: 5,
  IF_SIGNAL_GT: 6,
  IF_SIGNAL_LT: 7,
  ADD_SIGNAL: 8,
  READ_SIGNAL: 9,
  EMIT_SIGNAL: 10,
  METABOLIZE: 11,
  PHOTOSYNTHESIZE: 12,
  REPAIR_DNA: 13,
  DIVIDE_SIGNAL: 14,
  DIFFERENTIATE: 15,
  ADHERE: 16,
  SECRETE_ENZYME: 17,
  DIGEST: 18,
  TOXIN: 19,
  ANTITOXIN: 20,
  IMMUNE_MEMORY: 21,
  FLAGELLA_FORCE: 22,
  CILIA_FORCE: 23,
  MUSCLE_CONTRACT: 24,
  PIGMENT: 25,
  BIOLUMINESCENCE: 26,
  MEMBRANE_RIGIDITY: 27,
  OSMOREGULATE: 28,
  THERMOREGULATE: 29,
  PH_TOLERANCE: 30,
  RADIATION_SHIELD: 31,
  SENSE_LIGHT: 32,
  SENSE_CHEMICAL: 33,
  SENSE_TOUCH: 34,
  SENSE_TEMP: 35,
  MATE_PREFERENCE: 36,
  PLASTICITY: 37,
  LEARN_RATE: 38,
  RL_REWARD_BIAS: 39,
  CHROMOSOME_REPAIR: 40,
  RECOMBINATION_RATE: 41,
  ENDOSYMBIOSIS_UPTAKE: 42,
  VIRAL_RESISTANCE: 43,
  HGT_UPTAKE: 44,
  APOPTOSIS: 45,
  STEMNESS: 46,
  GERM_CELL_SPEC: 47,
  GROWTH_HORMONE: 48,
  EXTRACELLULAR_MATRIX: 49,
  JUNCTION_GAP: 50,
  JUNCTION_SIGNAL: 51,
  DETOX: 52,
  STORAGE: 53,
  LIPID_SYNTH: 54,
  OXYGEN_TOLERANCE: 55,
  ANAEROBIC: 56,
  PREDATION_STRENGTH: 57,
  ARMOR: 58,
  CAMOUFLAGE: 59,
  REGENERATE: 60,
  HOMEOSTASIS: 61,
  REGULATORY_GATE: 62,
  END: 63
} as const;

export const CELL_LINEAGE_KINDS = [
  'stem', 'epithelial', 'muscle', 'sensory_light', 'sensory_chemical', 'sensory_touch',
  'neural', 'digestive', 'photosynthetic', 'endothelial', 'structural', 'germ', 'immune'
] as const;

export type CellLineageKind = (typeof CELL_LINEAGE_KINDS)[number];

export const RARITY_LEVELS = ['common', 'adaptive', 'rare', 'epic', 'singularity'] as const;
export type RarityLevel = (typeof RARITY_LEVELS)[number];

export interface GeneCardBlueprint {
  id: string;
  name: string;
  description: string;
  rarity: RarityLevel;
  origin: 'natural' | 'gacha' | 'custom' | 'market';
  originZone: 'normal' | 'special';
  creatorId?: string | null;
  creatorName?: string;
  dnaSegment: string;
  summary: GeneProgramSummary;
  customGraphId?: string | null;
  createdAt: string;
}
