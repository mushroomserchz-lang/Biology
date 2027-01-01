import type { BaseEdit } from '@biology/genetics';
import type {
  DslRuleGraph,
  EnvironmentSettings,
  GeneCardBlueprint,
  MacroAdjustmentInput,
  Organism,
  RarityLevel,
  SimulationZone,
  WorldState
} from '@biology/shared';

export type { BaseEdit, MacroAdjustmentInput, DslRuleGraph };
export type DslMacroGraph = DslRuleGraph;

export interface SimulationStartConfig {
  presetId?: string;
  description?: string;
  templateId?: string;
  zoneMode?: SimulationZone;
  worldName?: string;
}

export type WorldTemplateInfo = {
  id: string;
  name: string;
  description: string;
  environment: Partial<EnvironmentSettings>;
};

export interface GachaDrawResult {
  rarity: RarityLevel;
  blueprint: GeneCardBlueprint;
  isNewUnlock: boolean;
}

export type EngineCommand =
  | { type: 'pause'; paused: boolean }
  | { type: 'set-speed'; speed: number }
  | { type: 'step-ticks'; ticks: number }
  | { type: 'advance-generations'; generations: number }
  | { type: 'select-organism'; id: string | null }
  | { type: 'base-edit'; edit: BaseEdit; organismId?: string }
  | { type: 'edit-base'; edit: BaseEdit; organismId?: string }
  | { type: 'macro-adjust'; input: MacroAdjustmentInput; organismId?: string }
  | { type: 'epigenetic'; chromosomeId: string; position: number; methylation: number; activation: number; organismId?: string }
  | { type: 'tune-synapse'; layer: 1 | 2; index: number; delta: number; organismId?: string }
  | { type: 'brain-train'; rewardSignal: number; episodes?: number; organismId?: string }
  | { type: 'inject-card'; blueprint: GeneCardBlueprint; targetIds: string[] | 'selected' | 'species' | 'all'; chromosomeId?: string }
  | { type: 'draw-gacha'; options: { count: 1 | 10; pool: string; useRareCurrency?: boolean; targetedKind?: string } }
  | { type: 'finalize-custom-gene'; graph: DslRuleGraph; targetIds: string[] | 'selected' }
  | { type: 'custom-physics'; graph: DslRuleGraph; targetIds?: string[] }
  | { type: 'mate'; parentAId: string; parentBId: string; artificial?: boolean }
  | { type: 'collect-gamete'; organismId: string }
  | { type: 'fertilize-bank'; spermId: string; ovumId?: string; eggId?: string }
  | { type: 'embryo-culture'; parentAId: string; parentBId: string | null; label: string }
  | { type: 'clone'; organismId: string }
  | { type: 'disaster'; kind: string }
  | { type: 'sandbox-tweak'; kind: string; payload: Record<string, unknown> }
  | { type: 'environment'; patch: Partial<EnvironmentSettings> }
  | { type: 'save-preset'; name: string; description: string; organismId?: string }
  | { type: 'spawn-preset'; presetId: string }
  | { type: 'spawn-imported-organism'; organism: Organism };

export type { WorldState };

export interface MacroCommandResult {
  genome: Organism['genome'];
  appliedEdits: Array<{ chromosomeId: string; position: number; before: string; after: string; reason: string }>;
  sideEffects: string[];
  notes: string[];
}

export interface CustomPhysicsBinding {
  graph: DslRuleGraph;
  organismIds: Set<string> | null;
  speciesIds: Set<string> | null;
}
