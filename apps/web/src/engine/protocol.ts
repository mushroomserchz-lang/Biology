/// <reference path="./shared-augment.d.ts" />
import type { BaseEdit } from '@biology/genetics';
import type {
  DslRuleGraph,
  EnvironmentSettings,
  GeneCardBlueprint,
  GeneCardCatalogEntry,
  MacroAdjustmentInput,
  Milestone,
  Organism,
  OrganismPreset,
  WorldRenderSnapshot,
  WorldState
} from '@biology/shared';
import type { SimulationBridgeContract } from '../contracts';

export type { BaseEdit, MacroAdjustmentInput };

export interface SimulationStartConfig {
  presetId: string;
  templateId: string;
  zoneMode: 'normal' | 'special';
  worldName?: string;
}

export type SimulationWorldStart = SimulationStartConfig;

export type DemoWorldKind = 'differentiation' | 'crisis-multicellular' | 'hypermutation';

export type WorldCommandPayload =
  | { type: 'pause'; paused: boolean }
  | { type: 'set-speed'; speed: number }
  | { type: 'step-ticks'; ticks: number }
  | { type: 'advance-generations'; generations: number }
  | { type: 'select-organism'; id: string | null }
  | { type: 'base-edit'; edit: BaseEdit; organismId?: string }
  | { type: 'macro-adjust'; input: MacroAdjustmentInput; organismId?: string }
  | { type: 'epigenetic'; chromosomeId: string; position: number; methylation: number; activation: number; organismId?: string }
  | { type: 'tune-synapse'; layer: 1 | 2; index: number; delta: number; organismId?: string }
  | { type: 'brain-train'; rewardSignal: number; episodes?: number; organismId?: string }
  | { type: 'inject-card'; blueprint: GeneCardBlueprint; targetIds: string[] | 'selected' | 'species' | 'all'; chromosomeId?: string }
  | { type: 'draw-gacha'; options: { count: 1 | 10; pool: string; useRareCurrency?: boolean; targetedKind?: string; targetedTrait?: string } }
  | { type: 'finalize-custom-gene'; graph: DslRuleGraph; targetIds: string[] | 'selected' }
  | { type: 'custom-physics'; graph: DslRuleGraph; targetIds?: string[] }
  | { type: 'mate'; parentAId: string; parentBId: string; artificial: boolean }
  | { type: 'collect-gamete'; organismId: string }
  | { type: 'fertilize-bank'; spermId: string; ovumId: string; eggId?: string }
  | { type: 'embryo-culture'; parentAId: string; parentBId: string | null; label: string }
  | { type: 'clone'; organismId: string }
  | { type: 'disaster'; kind: string }
  | { type: 'sandbox-tweak'; kind: string; payload: Record<string, unknown> }
  | { type: 'environment'; patch: Partial<EnvironmentSettings> }
  | { type: 'save-preset'; name: string; description: string; organismId?: string }
  | { type: 'spawn-preset'; presetId: string }
  | { type: 'spawn-imported-organism'; organism: Organism }
  | { type: 'unlock-blueprint'; blueprint: GeneCardBlueprint; source?: GeneCardCatalogEntry['source'] }
  | {
      type: 'mark-provenance';
      zone?: 'normal' | 'special';
      origin?: 'native' | 'imported' | 'sandbox';
      sandboxModified?: boolean;
      externalImportIncrement?: number;
    }
  | { type: 'merge-world'; importedWorld: WorldState }
  | {
      type: 'merge-backup-meta';
      customGeneCards?: Record<string, GeneCardBlueprint> | GeneCardBlueprint[];
      savedPresets?: OrganismPreset[];
      milestones?: Milestone[];
    }
  | { type: 'replace-organism-genome'; organismId: string; sourceOrganism: Organism };

export interface WorldEventEnvelope {
  kind: 'tick' | 'milestones' | 'world-loaded' | 'error';
  world?: WorldState;
  message?: string;
}

export type WorldWorkerRequest =
  | { id: string; kind: 'start'; config: SimulationStartConfig }
  | { id: string; kind: 'load-world'; world: WorldState }
  | { id: string; kind: 'load-demo'; demoKind: DemoWorldKind }
  | { id: string; kind: 'get-state' }
  | { id: string; kind: 'get-full-state' }
  | { id: string; kind: 'get-render-snapshot' }
  | { id: string; kind: 'get-selected'; idValue: string | null }
  | { id: string; kind: 'get-organism'; organismId: string | null }
  | { id: string; kind: 'pause'; paused: boolean }
  | { id: string; kind: 'set-speed'; speed: number }
  | { id: string; kind: 'step-ticks'; ticks: number }
  | { id: string; kind: 'advance-generations'; generations: number }
  | { id: string; kind: 'command'; command: WorldCommandPayload }
  | { id: string; kind: 'export-world-code'; password?: string }
  | { id: string; kind: 'export-organism-code'; organismId: string; password?: string }
  | { id: string; kind: 'save-snapshot-worker'; label: string; pinned?: boolean; isAuto?: boolean }
  | { id: string; kind: 'save-session-worker' };

export type WorldWorkerResponse =
  | { id: string; ok: true; result: unknown }
  | { id: string; ok: false; error: string };

export type WorldWorkerPushMessage =
  | { kind: 'event'; event: WorldEventEnvelope }
  | { kind: 'render-snapshot'; snapshot: WorldRenderSnapshot }
  | { kind: 'full-state'; world: WorldState };

export type WorldWorkerOutbound = WorldWorkerResponse | WorldWorkerPushMessage;

export interface SimulationBridge extends SimulationBridgeContract {
  exportWorldCodeInWorker?: (password?: string) => Promise<string>;
  exportOrganismCodeInWorker?: (organismId: string, password?: string) => Promise<string>;
  saveSnapshotInWorker?: (label: string, pinned?: boolean, isAuto?: boolean) => Promise<WorkerSnapshotMetaResult>;
  persistSessionInWorker?: () => Promise<void>;
}

export interface WorkerSnapshotMetaResult {
  id: string;
  label: string;
  createdAt: string;
  tick: number;
  pinned: boolean;
  parentSnapshotId?: string | null;
  branchId?: string | null;
  generationIndex?: number;
  simTimeSeconds?: number;
  organismCount?: number;
  speciesCount?: number;
  worldId?: string;
  worldName?: string;
  isAuto?: boolean;
  sizeBytes?: number;
  zone?: 'normal' | 'special';
}
