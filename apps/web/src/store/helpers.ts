import type { GeneCardBlueprint, Milestone, OrganismPreset } from '@biology/shared';
import type { DockPanelId, LanguageCode, ModalKind, WorkbenchState } from '../contracts';
import { DEFAULT_SHORTCUTS } from '../utils/shortcuts';

export const ALL_DOCK_PANELS: DockPanelId[] = [
  'viewport',
  'organisms',
  'lineage',
  'geneSummary',
  'baseEditor',
  'macroEditor',
  'epigenetics',
  'brain',
  'bodyBlueprint',
  'incubator',
  'gacha',
  'cards',
  'geneWorkshop',
  'phylogeny',
  'codex',
  'timeline',
  'market',
  'leaderboard',
  'environment',
  'presets',
  'cloud',
  'biocode',
  'disasters',
  'help'
];

export const CORE_OPEN_PANELS: DockPanelId[] = ['viewport', 'organisms', 'geneSummary'];

export const INITIAL_UNLOCKED_PANELS: DockPanelId[] = [
  'viewport',
  'organisms',
  'lineage',
  'geneSummary',
  'baseEditor',
  'gacha',
  'cards',
  'environment',
  'presets',
  'cloud',
  'biocode',
  'help',
  'timeline'
];

export interface PersistedUiPrefs {
  locale: LanguageCode;
  reducedMotion: boolean;
  uiScale: number;
  colorMode: 'bioluminescent' | 'high-contrast';
  shortcuts: Record<string, string>;
  unlockedPanels: DockPanelId[];
  openPanels: DockPanelId[];
  professionalMode: boolean;
}

export const UI_PREFS_STORAGE_KEY = 'biology-ui-prefs-v1';

export function loadLocalPrefsSync(): Partial<PersistedUiPrefs> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(UI_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<PersistedUiPrefs>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalPrefsSync(prefs: PersistedUiPrefs): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch {
    // Storage quota or privacy mode: localStorage persistence is best-effort.
  }
}

export function snapshotPrefsFromState(s: WorkbenchState): PersistedUiPrefs {
  return {
    locale: s.locale,
    reducedMotion: s.reducedMotion,
    uiScale: s.uiScale,
    colorMode: s.colorMode,
    shortcuts: { ...DEFAULT_SHORTCUTS, ...s.shortcuts },
    unlockedPanels: s.unlockedPanels,
    openPanels: s.openPanels,
    professionalMode: s.professionalMode
  };
}

export function uniquePanels(ids: readonly DockPanelId[]): DockPanelId[] {
  const seen = new Set<DockPanelId>();
  const out: DockPanelId[] = [];
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export const MODAL_UNLOCK_MAP: Partial<Record<Exclude<ModalKind, null>, DockPanelId[]>> = {
  gacha: ['gacha', 'cards'],
  'import-export': ['biocode'],
  market: ['market'],
  leaderboard: ['leaderboard'],
  cloud: ['cloud'],
  phylogeny: ['phylogeny'],
  codex: ['codex'],
  'gene-workshop': ['geneWorkshop'],
  'custom-rules': ['geneWorkshop'],
  presets: ['presets']
};

export function unlocksFromWorld(world: { stats?: { firstMulticellularTick?: number | null; speciations?: number; endosymbiosisCount?: number; hgtEvents?: number }; gameteBank?: unknown[]; organisms?: Array<{ genome?: { chromosomes?: unknown[] } }> } | null): DockPanelId[] {
  if (!world) return [];
  const ids: DockPanelId[] = [];
  if ((world.stats?.firstMulticellularTick ?? null) !== null) {
    ids.push('phylogeny', 'macroEditor', 'bodyBlueprint', 'epigenetics', 'brain');
  }
  if ((world.stats?.speciations ?? 0) > 0) ids.push('phylogeny', 'codex');
  if ((world.stats?.endosymbiosisCount ?? 0) > 0) ids.push('epigenetics', 'bodyBlueprint');
  if ((world.stats?.hgtEvents ?? 0) > 0) ids.push('geneWorkshop', 'cards');
  if ((world.gameteBank?.length ?? 0) > 0) ids.push('incubator');
  const firstOrg = world.organisms?.[0];
  if ((firstOrg?.genome?.chromosomes?.length ?? 0) > 0) ids.push('macroEditor');
  return ids;
}

export function countBlueprints(cards: unknown): number {
  if (Array.isArray(cards)) return cards.length;
  if (cards && typeof cards === 'object') return Object.keys(cards).length;
  return 0;
}

export function normalizeBlueprintArray(input: unknown): GeneCardBlueprint[] {
  if (Array.isArray(input)) return input.filter((b): b is GeneCardBlueprint => Boolean(b && typeof b.id === 'string'));
  if (input && typeof input === 'object') {
    return Object.values(input as Record<string, GeneCardBlueprint>).filter((b) => Boolean(b && b.id));
  }
  return [];
}

export function dedupeStringsBy<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export type ExtraCollectionTypes = OrganismPreset | Milestone;
