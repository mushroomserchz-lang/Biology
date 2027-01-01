import type {
  AuthUser, BranchSnapshotMeta, CloudWorldSummary, DslRuleGraph, EnvironmentSettings, GeneCardBlueprint,
  Genome, LeaderboardEntry, MarketListing, Organism, RarityLevel, RetrievalCodeRecord, Vec3
} from '@biology/shared';
import type { BaseEdit, MacroAdjustmentInput, RarityLevel as Rarity } from '@biology/shared';
import type {
  SimulationWorldStart, WorldCommandPayload, WorldEventEnvelope, WorldWorkerRequest, WorldWorkerResponse
} from './engine/protocol';
import type { BranchNode, SavePreview, StoredBranchSnapshot } from './storage/localDb';
import type { WorldState } from '@biology/shared';

export type DockPanelId =
  | 'viewport' | 'organisms' | 'lineage' | 'geneSummary' | 'baseEditor' | 'macroEditor'
  | 'epigenetics' | 'brain' | 'bodyBlueprint' | 'incubator' | 'gacha' | 'cards'
  | 'geneWorkshop' | 'phylogeny' | 'codex' | 'timeline' | 'market' | 'leaderboard'
  | 'environment' | 'presets' | 'cloud' | 'biocode' | 'disasters' | 'help';

export type ModalKind =
  | null | 'gacha' | 'import-export' | 'market' | 'leaderboard' | 'cloud' | 'settings'
  | 'help' | 'phylogeny' | 'codex' | 'gene-workshop' | 'custom-rules' | 'presets';

export type LanguageCode = 'zh' | 'en';
export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface BicodeImportPreview {
  kind: string;
  formatVersion: number;
  encrypted: boolean;
  summary: Record<string, string | number>;
  worldIds: string[];
  organismName?: string;
  organismSpeciesName?: string;
  requiresModeChoice: boolean;
  isSingleOrganism: boolean;
  defaultPayload?: unknown;
  rawText?: string;
}

export interface WorldSummaryStats {
  diversityIndex: number;
  meanCells: number;
  multicellularCount: number;
  neuralComplexity: number;
  totalBiomass: number;
}

export interface SimulationBridgeContract {
  start(config: { presetId: string; templateId: string; zoneMode: 'normal' | 'special'; worldName?: string }): Promise<WorldState>;
  loadWorld(world: WorldState): Promise<void>;
  getState(): Promise<WorldState>;
  getRenderSnapshot(): Promise<import('@biology/shared').WorldRenderSnapshot>;
  pause(paused: boolean): Promise<void>;
  setSpeed(speed: number): Promise<void>;
  stepTicks(ticks: number): Promise<WorldState>;
  advanceGenerations(generations: number): Promise<{ completedGenerations: number; summary: string }>;
  execute<K extends WorldCommandPayload['type']>(type: K, payload: Extract<WorldCommandPayload, { type: K }>): Promise<unknown>;
  onEvent(listener: (event: WorldEventEnvelope) => void): () => void;
}

export interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
}

export interface WorkbenchState {
  world: WorldState | null;
  renderSnapshot: import('@biology/shared').WorldRenderSnapshot | null;
  selectedOrganism: Organism | null;
  selectedOrganismId: string | null;
  running: boolean;
  speed: number;
  initializing: boolean;
  openPanels: DockPanelId[];
  unlockedPanels: DockPanelId[];
  professionalMode: boolean;
  activeModal: ModalKind;
  toasts: ToastMessage[];
  locale: LanguageCode;
  reducedMotion: boolean;
  uiScale: number;
  colorMode: 'bioluminescent' | 'high-contrast';
  shortcuts: Record<string, string>;
  cloudUser: AuthUser | null;
  oauthConfigured: boolean;
  authBusy: boolean;
  cloudSaves: CloudWorldSummary[];
  cloudBusy: boolean;
  branchNodes: BranchNode[];
  activeBranchId: string | null;
  localSnapshots: BranchSnapshotMeta[];
  branchTreeVisible: boolean;
  marketListings: MarketListing[];
  marketCurrency: number;
  leaderboardEntries: LeaderboardEntry[];
  retrievalCodes: RetrievalCodeRecord[];
  lastDraws: Array<{ rarity: RarityLevel; blueprint: GeneCardBlueprint; isNewUnlock: boolean }>;
  gachaRevealing: boolean;
  statsSummary: WorldSummaryStats | null;

  initialize: () => Promise<void>;
  startNewWorld: (options: { presetId: string; templateId: string; zoneMode: 'normal' | 'special'; worldName?: string }) => Promise<void>;
  loadDemoWorld: (kind: 'differentiation' | 'crisis-multicellular' | 'hypermutation') => Promise<void>;
  setPaused: (paused: boolean) => Promise<void>;
  setSpeed: (speed: number) => Promise<void>;
  stepTicks: (ticks: number) => Promise<void>;
  advanceGenerations: (generations: number) => Promise<void>;
  refreshWorld: () => Promise<void>;
  selectOrganism: (id: string | null) => Promise<void>;
  applyBaseEdit: (edit: BaseEdit) => Promise<string[]>;
  applyMacroAdjustment: (input: MacroAdjustmentInput) => Promise<void>;
  applyEpigenetic: (chromosomeId: string, position: number, methylation: number, activation: number) => Promise<void>;
  tuneSynapse: (layer: 1 | 2, index: number, delta: number) => Promise<void>;
  trainBrain: (rewardSignal: number, episodes?: number) => Promise<void>;
  injectGeneCard: (blueprintId: string, targetIds: string[] | 'selected' | 'species' | 'all', chromosomeId?: string) => Promise<void>;
  drawGacha: (options: { count: 1 | 10; pool: string; useRareCurrency?: boolean; targetedTrait?: string }) => Promise<void>;
  finalizeCustomGeneGraph: (graph: DslRuleGraph, targetIds: string[] | 'selected') => Promise<void>;
  runCustomPhysicsRule: (graph: DslRuleGraph, targetIds?: string[]) => Promise<void>;
  mateOrganisms: (parentAId: string, parentBId: string, artificial?: boolean) => Promise<void>;
  collectGamete: (organismId: string) => Promise<void>;
  fertilizeFromBank: (spermId: string, ovumId: string) => Promise<void>;
  startEmbryoCulture: (parentAId: string, parentBId: string | null, label: string) => Promise<void>;
  cloneOrganism: (organismId: string) => Promise<void>;
  triggerDisaster: (kind: string) => Promise<void>;
  applySandboxTweak: (kind: string, payload: Record<string, unknown>) => Promise<void>;
  updateEnvironment: (patch: Partial<EnvironmentSettings>) => Promise<void>;
  saveCustomPreset: (name: string, description: string, organismId?: string) => Promise<void>;
  spawnPresetOrganism: (presetId: string) => Promise<void>;
  spawnImportedOrganism: (organism: Organism) => Promise<void>;

  togglePanel: (id: DockPanelId) => void;
  openPanel: (id: DockPanelId) => void;
  closePanel: (id: DockPanelId) => void;
  setProfessionalMode: (enabled: boolean) => void;
  setActiveModal: (modal: ModalKind) => void;
  pushToast: (message: string, tone?: ToastTone) => void;
  dismissToast: (id: number) => void;
  setLocale: (locale: LanguageCode) => void;
  setReducedMotion: (enabled: boolean) => void;
  setUiScale: (scale: number) => void;
  setColorMode: (mode: 'bioluminescent' | 'high-contrast') => void;
  setShortcut: (action: string, key: string) => void;
  setBranchTreeVisible: (visible: boolean) => void;

  createManualSave: (label: string, alsoCloud?: boolean) => Promise<void>;
  rollbackToSnapshot: (snapshotId: string) => Promise<void>;
  jumpToBranch: (branchId: string) => Promise<void>;
  pinLocalSnapshot: (snapshotId: string) => Promise<void>;
  deleteLocalSnapshot: (snapshotId: string) => Promise<void>;

  exportSelectedOrganismCode: (password?: string) => Promise<string>;
  exportWorldCode: (password?: string) => Promise<string>;
  downloadSelectedOrganismFile: (password?: string) => Promise<void>;
  downloadFullBackupFile: (password?: string) => Promise<void>;
  previewBicodeImport: (input: string | File, password?: string) => Promise<BicodeImportPreview>;
  confirmBicodeImport: (preview: BicodeImportPreview, password: string | undefined, mode: 'merge' | 'overwrite' | 'spawn-new') => Promise<void>;
  createCloudRetrievalCode: (input: { kind: RetrievalCodeRecord['kind']; visibility: 'public' | 'private'; recipientGithubUsername?: string | null; encodedData?: string }) => Promise<string>;
  fetchRetrievalCode: (code: string) => Promise<void>;
  revokeRetrievalCode: (id: string) => Promise<void>;

  refreshAuth: () => Promise<void>;
  loginWithGithub: () => void;
  logoutCloud: () => Promise<void>;
  uploadCloudSnapshot: (kind: 'auto' | 'manual', label?: string, pinned?: boolean) => Promise<import('@biology/shared').CloudSaveResponse>;
  loadCloudSave: (id: string) => Promise<void>;
  loadCloudList: () => Promise<void>;
  deleteCloudSave: (id: string) => Promise<void>;

  loadMarket: () => Promise<void>;
  publishMarketListing: (blueprintId: string, priceEnergy: number) => Promise<void>;
  buyMarketListing: (listingId: string) => Promise<void>;
  cancelMarketListing: (listingId: string) => Promise<void>;
  loadLeaderboard: (category?: LeaderboardEntry['category']) => Promise<void>;
  submitLeaderboardScore: (category: LeaderboardEntry['category']) => Promise<void>;
}

export interface WorldViewportProps {
  className?: string;
}
