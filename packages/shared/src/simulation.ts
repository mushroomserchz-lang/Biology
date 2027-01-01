import type { CellLineageKind, GeneCardBlueprint, Genome, GenomeExpression, RarityLevel } from './genetics';

export type SimulationZone = 'normal' | 'special';
export type WorldProvenance = 'native' | 'imported' | 'sandbox';
export type LearningMode = 'hebbian' | 'evolutionary' | 'actor-critic' | 'hybrid';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BodyCellNode {
  id: string;
  ix: number;
  iy: number;
  iz: number;
  kind: CellLineageKind;
  expression: GenomeExpression;
  methylationLocal: number;
  age: number;
  energy: number;
  health: number;
  somaticMutations: number;
  differentiationStage: number;
  parentCellId: string | null;
}

export interface BodyOrgan {
  id: string;
  label: string;
  kind: 'sensory' | 'motor' | 'digestive' | 'neural' | 'reproductive' | 'structural' | 'symbiotic';
  center: Vec3;
  cellIds: string[];
  activity: number;
}

export interface Morphology3D {
  voxelSize: number;
  cells: BodyCellNode[];
  bounds: { min: Vec3; max: Vec3 };
  hullResolution: number;
  estimatedVolume: number;
  surfaceArea: number;
  appendageCount: number;
  flagellaCount: number;
  photosyntheticSurface: number;
  sensoryPoints: Array<{ position: Vec3; kind: 'light' | 'chemical' | 'touch'; strength: number }>;
  cancers: Array<{ id: string; originCellId: string; cellCount: number; aggression: number }>;
  organs: BodyOrgan[];
}

export interface NeuralNetworkState {
  inputSize: number;
  hiddenSize: number;
  outputSize: number;
  w1: number[];
  b1: number[];
  w2: number[];
  b2: number[];
  trace1: number[];
  trace2: number[];
  lastInputs: number[];
  lastHidden: number[];
  lastOutputs: number[];
  lastReward: number;
  cumulativeReward: number;
  firingRateHz: number[];
}

export interface BrainConfig {
  mode: LearningMode;
  plasticityRate: number;
  hebbianRate: number;
  actorLearningRate: number;
  gamma: number;
  lamarckianInheritanceRatio: number;
}

export interface BrainSnapshot {
  network: NeuralNetworkState;
  config: BrainConfig;
  criticWeights: number[];
  criticBias: number;
  criticUpdates: number;
}

export interface GameteSample {
  id: string;
  genome: Genome;
  sourceOrganismId: string;
  kind: 'sperm' | 'ovum';
  createdAtSimSeconds: number;
}

export interface EmbryoCulture {
  id: string;
  label: string;
  organismId: string | null;
  initialGenome: Genome;
  startedAtTick: number;
  status: 'incubating' | 'completed' | 'failed';
  progress: number;
  notes: string[];
}

export interface SpeciesRecord {
  id: string;
  scientificName: string;
  commonName: string;
  parentSpeciesId: string | null;
  originGeneration: number;
  extinctionGeneration: number | null;
  extantCount: number;
  peakPopulation: number;
  chromosomeCount: number;
  meanPloidy: number;
  representativeGenome: Genome;
  meanMorphology: { length: number; appendages: number; flagella: number; multicellularityIndex: number };
  traitsSummary: Record<string, number>;
  reproductiveIsolationFromParent: boolean;
  colorHue: number;
  milestoneTags: string[];
}

export interface PhylogenyNode {
  speciesId: string;
  parentSpeciesId: string | null;
  children: string[];
  branchStartTick: number;
  branchEndTick: number | null;
  extinct: boolean;
  notableMutations: string[];
}

export interface Milestone {
  id: string;
  kind: string;
  title: string;
  detail: string;
  speciesId?: string;
  organismId?: string;
  tick: number;
  simTimeSeconds: number;
  rarity?: RarityLevel;
}

export interface EcologyCell {
  nutrients: number;
  oxygen: number;
  carbonDioxide: number;
  organicMatter: number;
  toxin: number;
  temperature: number;
  light: number;
  uv: number;
}

export interface BiomeZone {
  id: string;
  name: string;
  x: number;
  y: number;
  radius: number;
  temperatureDelta: number;
  lightMultiplier: number;
  oxygenMultiplier: number;
  nutrientMultiplier: number;
  toxinLevel: number;
}

export interface VirusStrain {
  id: string;
  name: string;
  sequence: string;
  infectivity: number;
  virulence: number;
  integrationProbability: number;
  prevalence: number;
}

export interface EnvironmentSettings {
  worldTemplateId: string;
  worldTemplateName: string;
  temperatureBase: number;
  lightLevel: number;
  oxygenLevel: number;
  nutrientRichness: number;
  toxinBackground: number;
  uvIntensity: number;
  radiationLevel: number;
  flowStrength: number;
  mutationMultiplier: number;
  divisionEnergyCost: number;
  carryingCapacityScale: number;
  lamarckianRatio: number;
  learningMode: LearningMode;
  dayLengthSeconds: number;
  disasterFrequency: number;
  catastrophesEnabled: boolean;
}

export interface PlayerResources {
  evolutionEnergy: number;
  targetedCurrency: number;
  totalDraws: number;
  totalFinalizations: number;
  lastLuckHint: string;
}

export interface WorldProvenanceMeta {
  zone: 'normal' | 'special';
  origin: 'native' | 'imported' | 'sandbox';
  externalImportCount: number;
  sandboxModified: boolean;
  strictQuarantineLocked: boolean;
}

export interface WorldSettings {
  templateId: string;
  biomeName: string;
  worldWidth: number;
  worldHeight: number;
  ecologyGridWidth: number;
  ecologyGridHeight: number;
  environment: EnvironmentSettings;
  zoneMeta: WorldProvenanceMeta;
}

export interface WorldState {
  formatVersion: number;
  id: string;
  name: string;
  seedLabel: string;
  tick: number;
  simTimeSeconds: number;
  geologicalYears: number;
  generationIndex: number;
  paused: boolean;
  speedMultiplier: number;
  targetDetailBudget: number;
  backgroundSimulationRatio: number;
  settings: WorldSettings;
  backgroundPools: BackgroundPool[];
  ecology: EcologyCell[][];
  biomes: BiomeZone[];
  organisms: Organism[];
  species: Record<string, SpeciesRecord>;
  phylogeny: Record<string, PhylogenyNode>;
  milestones: Milestone[];
  viruses: VirusStrain[];
  gameteBank: GameteSample[];
  embryoCultures: EmbryoCulture[];
  geneCatalog: Record<string, GeneCardCatalogEntry>;
  customGeneCards: Record<string, GeneCardBlueprint>;
  savedPresets: OrganismPreset[];
  resources: PlayerResources;
  activeLineageId: string | null;
  selectedOrganismId: string | null;
  stats: {
    births: number;
    deaths: number;
    mutations: number;
    speciations: number;
    extinctions: number;
    firstMulticellularTick: number | null;
    endosymbiosisCount: number;
    hgtEvents: number;
    cancerCases: number;
  };
}

export interface BackgroundPool {
  id: string;
  speciesId: string;
  lineageId: string;
  count: number;
  centroidX: number;
  centroidY: number;
  spread: number;
  meanEnergy: number;
  genome: Genome;
  dominantTrait: string;
  generation: number;
  lastPromotionTick: number;
}

export interface RenderOrganism {
  id: string;
  speciesId: string;
  name: string;
  x: number;
  y: number;
  heading: number;
  radius: number;
  depthScale: number;
  colorHue: number;
  health: number;
  energyRatio: number;
  cellCount: number;
  flagellaCount: number;
  bioluminescence: number;
  complexity: number;
  alive: boolean;
}

export interface WorldRenderSnapshot {
  tick: number;
  simTimeSeconds: number;
  geologicalYears: number;
  generationIndex: number;
  paused: boolean;
  speedMultiplier: number;
  organisms: RenderOrganism[];
  backgroundTotalCount: number;
  speciesCount: number;
  ecologyStats: {
    meanNutrients: number;
    meanOxygen: number;
    meanTemperature: number;
    meanToxin: number;
    meanLight: number;
  };
  milestones: Milestone[];
  resources: PlayerResources;
  stats: WorldState['stats'];
}

export interface Organism {
  id: string;
  name: string;
  speciesId: string;
  lineageId: string;
  parentIds: string[];
  generationIndex: number;
  ageSeconds: number;
  lifespanSeconds: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  angularVelocity: number;
  depthLayer: number;
  energy: number;
  maxEnergy: number;
  health: number;
  mutationLoad: number;
  dnaRepairLevel: number;
  hiddenLuckTrait: number;
  genome: Genome;
  expression: GenomeExpression;
  body: Morphology3D;
  brain: BrainSnapshot;
  gametes: GameteSample[];
  pregnancy: { genome: Genome; partnerId: string; progress: number } | null;
  immuneMemory: string[];
  viralInfection: { virusId: string; viralLoad: number; insertedSequence: string } | null;
  symbionts: Array<{ kind: 'mitochondrion' | 'chloroplast'; efficiency: number; count: number }>;
  epigeneticModulation: number[];
  courtshipSignal: number;
  alive: boolean;
  deathCause: string | null;
  lastActionLabel: string;
  lastSensoryVector: number[];
}

export type Gamete = GameteSample;

export interface OrganismPreset {
  id: string;
  name: string;
  description: string;
  category: 'single-cell' | 'custom';
  organism: Organism;
  builtIn: boolean;
  createdAt: string;
}

export interface GeneCardCatalogEntry {
  blueprint: GeneCardBlueprint;
  unlocked: boolean;
  timesInjected: number;
  source: 'starter' | 'natural' | 'gacha' | 'market' | 'custom';
}

export interface CustomRuleCompileResult {
  success: boolean;
  dnaSequence: string;
  codingSequence: string;
  summary: string;
  issues: string[];
  expressionCost: number;
  instructionCount: number;
}

export interface MacroAdjustmentInput {
  kind: 'metabolism' | 'size' | 'division' | 'adhesion' | 'motility' | 'defense' | 'sensory' | 'reproduction' | 'repair' | 'longevity';
  delta: number;
}
