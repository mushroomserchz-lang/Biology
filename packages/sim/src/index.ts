export type { BaseEdit } from '@biology/genetics';
export type { MacroAdjustmentInput } from '@biology/shared';
export type { DslRuleGraph } from '@biology/shared';
export type {
  DslMacroGraph,
  EngineCommand,
  GachaDrawResult,
  MacroCommandResult,
  SimulationStartConfig,
  WorldTemplateInfo
} from './types';

export {
  SimulationEngine,
  createNewWorld,
  cloneWorld,
  serializeWorld,
  deserializeWorld,
  computeWorldSummary,
  createDemoWorld,
  DEFAULT_TICK_DT_SECONDS
} from './engine';
export type { NewWorldOptions } from './engine';

export { listWorldTemplates, createEnvironmentFromTemplate } from './ecology';
export { listStarterPresets } from './presets';
export { grantMilestoneReward, addMilestone } from './species';
export {
  infectOrganismWithVirus,
  integrateVirusIntoGenome,
  transferHorizontalGene,
  attemptEndosymbiosis,
  checkMateCompatibility,
  fertilizeTwoGenomes,
  combineGameteGenomes,
  buildGameteSample,
  injectBlueprintIntoTarget
} from './mechanics';
export { computeDominantTraitLabel } from './lod';
export { Mulberry32 } from './testing';
