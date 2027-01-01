export type { DslRuleGraph, MacroAdjustmentInput } from '@biology/shared';

export type {
  AppliedEditRecord,
  BaseEdit,
  ExpressionEnvironmentLike,
  GenomePresetInfo,
  MacroAdjustmentOutput,
  MateCompatibility,
  RuleCompileOutput,
  ViabilityResult
} from './types';

export {
  CODING_SEQUENCE_OFFSET,
  GENE_PREFIX_LENGTH,
  INSTRUCTION_BASE_LENGTH,
  PROMOTER_MOTIF,
  PROMOTER_MOTIF_LENGTH,
  PROMOTER_MOTIF_OFFSET,
  PROMOTER_SPACER_LENGTH,
  PROMOTER_SPACER_OFFSET,
  PROMOTER_SPACER_SEQUENCE,
  PROMOTER_STRENGTH_LENGTH,
  PROMOTER_STRENGTH_OFFSET,
  PROMOTER_STRENGTH_TABLE,
  START_CODON,
  START_CODON_LENGTH,
  START_CODON_OFFSET,
  STOP_CODON,
  STOP_CODON_LENGTH,
  SUFFIX_LENGTH,
  TERMINATOR_LENGTH,
  TERMINATOR_SEQUENCE,
  TRIGGER_CODON_LENGTH,
  TRIGGER_CODON_OFFSET,
  TRIGGER_TO_CODON,
  analyzeProtein,
  encodeGeneCassette,
  encodeGeneSegment,
  encodeInstructionsToCodingSequence,
  encodeProtein,
  findAndDecodeGenes,
  reverseComplement,
  validateBaseSequence,
  decodeCodingSequenceToInstructions
} from './dna';

export { applyInstructionProgram, summarizeInstructions } from './program';
export { advanceEpigeneticGeneration, editEpigeneticMark, expressGenome } from './vm';
export { createStarterGenome, genomeFingerprint, listStarterGenomePresets } from './presets';
export { applyMacroAdjustment, editBaseSequence, injectBlueprintIntoGenome, mutateGenome } from './mutation';
export {
  createGameteFromGenome,
  estimateReproductiveIsolation,
  fertilizeGametes,
  measureGeneticDistance
} from './reproduction';
export {
  createBlueprintFromInstructions,
  createBuiltinGeneLibrary,
  generateMutantGeneCard,
  programBlueprintFromSequence
} from './cards';
export { compileRuleGraphToGene, runCellViabilityTest } from './rulesCompile';
