import type { GeneCardBlueprint, Milestone, OrganismPreset, WorldState } from '@biology/shared';
import {
  getAllStoredSnapshots,
  getLocalDbHandle,
  kvSet,
  kvDelete,
  listBranches,
  listSnapshots,
  loadUiSettings,
  saveSnapshot,
  setLastSessionWorld,
  type BranchNode,
  type BranchSnapshotMeta,
  type StoredBranchSnapshot
} from './localDb';

import { secureRandomFloat } from '@biology/shared';

export const LOCAL_ARCHIVE_SCHEMA = 'biology.local-archive.v1';
export const FULL_BACKUP_SCHEMA = 'biology.full-backup.v1';

export interface LocalArchivePayload {
  schema: typeof LOCAL_ARCHIVE_SCHEMA;
  formatVersion: number;
  exportedAt: string;
  containsEconomyCurrency: false;
  snapshots: StoredBranchSnapshot[];
  branches: BranchNode[];
  customGeneCards: GeneCardBlueprint[];
  savedPresets: OrganismPreset[];
  milestones: Milestone[];
  userSettings?: Record<string, unknown>;
}

export interface FullBackupPayload {
  schema: typeof FULL_BACKUP_SCHEMA;
  containsEconomyCurrency: false;
  exportedAt: string;
  worlds: Array<{ world: WorldState; branchLabel: string }>;
  customGeneCards: GeneCardBlueprint[];
  savedPresets: OrganismPreset[];
  milestones: Milestone[];
  userSettings?: Record<string, unknown>;
}

export interface ArchiveImportSummary {
  mode: 'merge' | 'overwrite';
  importedSnapshots: number;
  importedBranches: number;
  remappedIds: number;
  headBranchId?: string;
  headSnapshotId?: string;
}

export interface MergeArchiveResult {
  mergedSnapshots: StoredBranchSnapshot[];
  mergedBranches: BranchNode[];
  importedSnapshots: StoredBranchSnapshot[];
  importedBranches: BranchNode[];
  idMap: {
    snapshots: Record<string, string>;
    branches: Record<string, string>;
  };
  remappedIds: number;
}

const FORBIDDEN_KEY_NAMES = new Set([
  'marketcurrency',
  'marketlistings',
  'clouduser',
  'cloudsaves',
  'cloudaccountid',
  'githubid',
  'githubtoken',
  'accesstoken',
  'refreshtoken',
  'oauthtoken',
  'password',
  'wallet',
  'walletbalance',
  'balance',
  'balanceafter',
  'ledger',
  'ledgerentries',
  'currencyledger',
  'currencyledgerentries',
  'currencyledgerentry',
  'currency',
  'priceenergy',
  'listings',
  'sellerid',
  'buyerid',
  'authtoken',
  'containscloudcurrency'
].map((k) => k.toLowerCase()));

function isForbiddenKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (FORBIDDEN_KEY_NAMES.has(lower)) return true;
  if (lower.startsWith('githubtoken') || lower.startsWith('cloudwallet')) return true;
  return false;
}

export function clonePlain<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

export function stripForbiddenEconomyFields<T>(value: T): T {
  const walk = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(walk);
    if (input && typeof input === 'object') {
      const proto = Object.getPrototypeOf(input);
      if (proto !== Object.prototype && proto !== null) {
        // Plain structured-cloneable objects only; convert non-plain safely via own enumerable fields.
      }
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
        if (isForbiddenKey(k)) continue;
        out[k] = walk(v);
      }
      return out;
    }
    return input;
  };
  return walk(clonePlain(value)) as T;
}

export function sanitizeWorldForArchive(world: WorldState): WorldState {
  const cloned = stripForbiddenEconomyFields(clonePlain(world));
  const partialSettings = (cloned as Partial<WorldState>).settings;
  if (!partialSettings) {
    throw new Error('导入的世界数据缺少 settings 环境配置');
  }
  if (!partialSettings.zoneMeta) {
    partialSettings.zoneMeta = {
      zone: 'normal',
      origin: 'native',
      externalImportCount: 0,
      sandboxModified: false,
      strictQuarantineLocked: false
    };
  }
  cloned.species = cloned.species ?? {};
  cloned.phylogeny = cloned.phylogeny ?? {};
  cloned.milestones = cloned.milestones ?? [];
  cloned.gameteBank = cloned.gameteBank ?? [];
  cloned.embryoCultures = cloned.embryoCultures ?? [];
  cloned.geneCatalog = cloned.geneCatalog ?? {};
  cloned.customGeneCards = cloned.customGeneCards ?? {};
  cloned.savedPresets = cloned.savedPresets ?? [];
  cloned.backgroundPools = cloned.backgroundPools ?? [];
  cloned.biomes = cloned.biomes ?? [];
  cloned.viruses = cloned.viruses ?? [];
  return cloned;
}

export function dedupeById<T extends { id: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

function toBlueprintArray(input: unknown): GeneCardBlueprint[] {
  if (Array.isArray(input)) return input.filter((b): b is GeneCardBlueprint => Boolean(b && typeof b.id === 'string'));
  if (input && typeof input === 'object') {
    return Object.values(input as Record<string, GeneCardBlueprint>).filter((b) => Boolean(b && typeof b.id === 'string'));
  }
  return [];
}

export function mergeBlueprintLists(
  base: GeneCardBlueprint[] | Record<string, GeneCardBlueprint>,
  incoming: GeneCardBlueprint[] | Record<string, GeneCardBlueprint>,
  extra: GeneCardBlueprint[] = []
): GeneCardBlueprint[] {
  const map = new Map<string, GeneCardBlueprint>();
  for (const bp of [...toBlueprintArray(base), ...toBlueprintArray(incoming), ...extra]) {
    if (bp && typeof bp.id === 'string') map.set(bp.id, bp);
  }
  return [...map.values()];
}

function makeUniqueId(base: string, taken: Set<string>): string {
  let candidate = base;
  let counter = 1;
  while (taken.has(candidate)) {
    candidate = `${base}~imp${counter}`;
    counter += 1;
  }
  taken.add(candidate);
  return candidate;
}

export function mergeArchiveData(
  existingSnapshots: readonly StoredBranchSnapshot[],
  existingBranches: readonly BranchNode[],
  incomingSnapshots: readonly StoredBranchSnapshot[],
  incomingBranches: readonly BranchNode[]
): MergeArchiveResult {
  const cleanIncomingSnapshots = incomingSnapshots.map((s) => ({
    meta: stripForbiddenEconomyFields(clonePlain(s.meta)),
    state: sanitizeWorldForArchive(s.state)
  }));
  const cleanIncomingBranches = incomingBranches.map((b) => ({ ...b, children: [...(b.children ?? [])] }));

  const takenSnapshotIds = new Set(existingSnapshots.map((s) => s.meta.id));
  const takenBranchIds = new Set(existingBranches.map((b) => b.id));
  const snapshotIdMap = new Map<string, string>();
  const branchIdMap = new Map<string, string>();
  let remappedIds = 0;

  for (const s of cleanIncomingSnapshots) {
    const oldId = s.meta.id;
    const nextId = makeUniqueId(oldId || 'snap', takenSnapshotIds);
    if (nextId !== oldId) remappedIds += 1;
    snapshotIdMap.set(oldId, nextId);
  }
  for (const b of cleanIncomingBranches) {
    const oldId = b.id;
    const nextId = makeUniqueId(oldId || 'br', takenBranchIds);
    if (nextId !== oldId) remappedIds += 1;
    branchIdMap.set(oldId, nextId);
  }

  const existingSnapshotIds = new Set(existingSnapshots.map((s) => s.meta.id));

  const remappedSnapshots: StoredBranchSnapshot[] = cleanIncomingSnapshots.map((s) => {
    const oldMeta = s.meta;
    const newId = snapshotIdMap.get(oldMeta.id) ?? oldMeta.id;
    const oldParentSnapshot = oldMeta.parentSnapshotId ?? null;
    const parentSnapshotId = oldParentSnapshot
      ? (snapshotIdMap.get(oldParentSnapshot) ?? (existingSnapshotIds.has(oldParentSnapshot) ? oldParentSnapshot : null))
      : null;
    const mappedBranchId = oldMeta.branchId ? branchIdMap.get(oldMeta.branchId) ?? null : null;
    return {
      meta: {
        ...oldMeta,
        id: newId,
        parentSnapshotId,
        branchId: mappedBranchId
      },
      state: s.state
    };
  });

  const validSnapshotIds = new Set([
    ...existingSnapshotIds,
    ...remappedSnapshots.map((s) => s.meta.id)
  ]);
  const survivingBranchIds = new Set<string>();
  for (const b of cleanIncomingBranches) {
    const mappedSnapshotId = snapshotIdMap.get(b.snapshotId) ?? (existingSnapshotIds.has(b.snapshotId) ? b.snapshotId : null);
    if (mappedSnapshotId && validSnapshotIds.has(mappedSnapshotId)) {
      survivingBranchIds.add(b.id);
    }
  }

  const incomingBranchOldIds = new Set(cleanIncomingBranches.map((b) => b.id));
  const remappedBranches: BranchNode[] = [];
  for (const b of cleanIncomingBranches) {
    if (!survivingBranchIds.has(b.id)) continue;
    const newId = branchIdMap.get(b.id) ?? b.id;
    const mappedSnapshotId = (snapshotIdMap.get(b.snapshotId) ?? b.snapshotId) as string;
    const mappedParentId = b.parentId && incomingBranchOldIds.has(b.parentId) && survivingBranchIds.has(b.parentId)
      ? branchIdMap.get(b.parentId) ?? null
      : null;

    const originalChildren = (b.children ?? []).filter((cid) => survivingBranchIds.has(cid));
    const derivedChildren = cleanIncomingBranches
      .filter((c) => c.parentId === b.id && survivingBranchIds.has(c.id))
      .map((c) => c.id);
    const mergedOldChildren = [...new Set([...originalChildren, ...derivedChildren])];

    remappedBranches.push({
      ...b,
      id: newId,
      snapshotId: mappedSnapshotId,
      parentId: mappedParentId,
      children: mergedOldChildren.map((cid) => branchIdMap.get(cid)!).filter(Boolean)
    });
  }

  // Synchronize meta.branchId for snapshots owned by remapped branch nodes.
  const ownerBranchByOldSnapshot = new Map<string, string>();
  for (const b of cleanIncomingBranches) {
    if (survivingBranchIds.has(b.id)) ownerBranchByOldSnapshot.set(b.snapshotId, branchIdMap.get(b.id)!);
  }
  for (const s of remappedSnapshots) {
    if (!s.meta.branchId && ownerBranchByOldSnapshot.has(s.meta.id)) {
      s.meta.branchId = ownerBranchByOldSnapshot.get(s.meta.id)!;
    }
  }

  // Ensure snapshot ownership back-links match surviving branch nodes when ids were originally absent.
  const remappedBranchById = new Map(remappedBranches.map((b) => [b.id, b]));
  for (const s of remappedSnapshots) {
    if (s.meta.branchId && remappedBranchById.has(s.meta.branchId)) continue;
    const match = remappedBranches.find((b) => b.snapshotId === s.meta.id);
    if (match) s.meta.branchId = match.id;
  }

  return {
    mergedSnapshots: [...existingSnapshots.map((s) => ({ meta: { ...s.meta }, state: s.state })), ...remappedSnapshots],
    mergedBranches: [
      ...existingBranches.map((b) => ({ ...b, children: [...b.children] })),
      ...remappedBranches
    ],
    importedSnapshots: remappedSnapshots,
    importedBranches: remappedBranches,
    idMap: {
      snapshots: Object.fromEntries(snapshotIdMap),
      branches: Object.fromEntries(branchIdMap)
    },
    remappedIds
  };
}

export function isLocalArchivePayload(value: unknown): value is LocalArchivePayload {
  return Boolean(
    value &&
    typeof value === 'object' &&
    Array.isArray((value as LocalArchivePayload).snapshots) &&
    Array.isArray((value as LocalArchivePayload).branches)
  );
}

export function isFullBackupPayload(value: unknown): value is FullBackupPayload {
  return Boolean(value && typeof value === 'object' && Array.isArray((value as FullBackupPayload).worlds));
}

export function normalizeArchivePayload(input: unknown): LocalArchivePayload {
  if (isLocalArchivePayload(input)) {
    const snapshots = input.snapshots.map((s) => ({
      meta: { ...s.meta },
      state: sanitizeWorldForArchive(s.state)
    }));
    return {
      schema: LOCAL_ARCHIVE_SCHEMA,
      formatVersion: 1,
      exportedAt: input.exportedAt || new Date().toISOString(),
      containsEconomyCurrency: false,
      snapshots,
      branches: input.branches.map((b) => ({ ...b, children: [...(b.children ?? [])] })),
      customGeneCards: toBlueprintArray(input.customGeneCards).map((b) => stripForbiddenEconomyFields(b)),
      savedPresets: dedupeById((input.savedPresets ?? []).filter(Boolean)),
      milestones: dedupeById((input.milestones ?? []).filter(Boolean)),
      userSettings: input.userSettings ? stripForbiddenEconomyFields(input.userSettings) : undefined
    };
  }

  if (isFullBackupPayload(input)) {
    const items = input.worlds.filter((entry) => entry && entry.world && Array.isArray(entry.world.organisms));
    const branches: BranchNode[] = [];
    const snapshots: StoredBranchSnapshot[] = [];
    items.forEach((entry, index) => {
      const state = sanitizeWorldForArchive(entry.world);
      const snapshotId = `snap_backup_${index}_${secureRandomFloat().toString(36).slice(2, 7)}`;
      const branchId = `br_backup_${index}_${secureRandomFloat().toString(36).slice(2, 7)}`;
      const createdAt = new Date(Date.now() - (items.length - index) * 1000).toISOString();
      const label = entry.branchLabel || state.name || `备份世界 ${index + 1}`;
      snapshots.push({
        meta: {
          id: snapshotId,
          label,
          createdAt,
          tick: state.tick ?? 0,
          simTimeSeconds: state.simTimeSeconds ?? 0,
          generationIndex: state.generationIndex ?? 0,
          organismCount: state.organisms.length,
          speciesCount: Object.keys(state.species ?? {}).length,
          pinned: false,
          isAuto: false,
          parentSnapshotId: null,
          branchId,
          worldId: state.id,
          worldName: state.name,
          zone: state.settings?.zoneMeta?.zone ?? 'normal'
        },
        state
      });
      branches.push({
        id: branchId,
        snapshotId,
        parentId: null,
        children: [],
        label,
        createdAt,
        tick: state.tick ?? 0,
        generationIndex: state.generationIndex ?? 0,
        isCurrentHead: index === 0
      });
    });
    return {
      schema: LOCAL_ARCHIVE_SCHEMA,
      formatVersion: 1,
      exportedAt: input.exportedAt || new Date().toISOString(),
      containsEconomyCurrency: false,
      snapshots,
      branches,
      customGeneCards: toBlueprintArray(input.customGeneCards).map((b) => stripForbiddenEconomyFields(b)),
      savedPresets: dedupeById((input.savedPresets ?? []).filter(Boolean)),
      milestones: dedupeById((input.milestones ?? []).filter(Boolean)),
      userSettings: input.userSettings ? stripForbiddenEconomyFields(input.userSettings) : undefined
    };
  }

  throw new Error('备份数据结构无法识别：缺少 worlds 或 snapshots 数组');
}

export async function getLocalArchive(): Promise<LocalArchivePayload> {
  const stored = (await getAllStoredSnapshots()).sort((a, b) => b.meta.createdAt.localeCompare(a.meta.createdAt));
  const branches = await listBranches();
  const blueprints = mergeBlueprintLists(
    [],
    [],
    stored.flatMap((s) => Object.values(s.state.customGeneCards ?? {}))
  );
  const savedPresets = dedupeById(stored.flatMap((s) => s.state.savedPresets ?? []));
  const milestones = dedupeById(
    stored
      .flatMap((s) => s.state.milestones ?? [])
      .sort((a, b) => (b.tick ?? 0) - (a.tick ?? 0))
  ).slice(0, 1000);

  const userSettings = (await loadUiSettings<Record<string, unknown>>()) ?? undefined;

  return {
    schema: LOCAL_ARCHIVE_SCHEMA,
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    containsEconomyCurrency: false,
    snapshots: stored.map((s) => ({
      meta: stripForbiddenEconomyFields(s.meta),
      state: sanitizeWorldForArchive(s.state)
    })),
    branches: branches.map((b) => stripForbiddenEconomyFields(b)),
    customGeneCards: blueprints.map((b) => stripForbiddenEconomyFields(b)),
    savedPresets: stripForbiddenEconomyFields(savedPresets),
    milestones: stripForbiddenEconomyFields(milestones),
    ...(userSettings ? { userSettings: stripForbiddenEconomyFields(userSettings) } : {})
  };
}

export function buildFullBackupPayloadFromArchive(
  archive: LocalArchivePayload,
  extraWorlds: Array<{ world: WorldState; branchLabel: string }> = [],
  maxWorlds = 30
): FullBackupPayload {
  const worlds: Array<{ world: WorldState; branchLabel: string }> = [];
  const seenFingerprints = new Set<string>();

  const fingerprint = (w: WorldState) => `${w.id}|${w.tick}|${w.organisms.length}|${w.generationIndex}`;

  for (const item of extraWorlds) {
    if (!item?.world || worlds.length >= maxWorlds) continue;
    const fp = fingerprint(item.world);
    if (seenFingerprints.has(fp)) continue;
    seenFingerprints.add(fp);
    worlds.push({ world: sanitizeWorldForArchive(item.world), branchLabel: item.branchLabel || item.world.name });
  }

  const branchLabelById = new Map(archive.branches.map((b) => [b.id, b.label]));
  const orderedSnapshots = [...archive.snapshots].sort((a, b) => {
    if (a.meta.pinned !== b.meta.pinned) return a.meta.pinned ? -1 : 1;
    return b.meta.createdAt.localeCompare(a.meta.createdAt) || b.meta.tick - a.meta.tick;
  });

  for (const s of orderedSnapshots) {
    if (worlds.length >= maxWorlds) break;
    const fp = fingerprint(s.state);
    if (seenFingerprints.has(fp)) continue;
    seenFingerprints.add(fp);
    const label =
      (s.meta.branchId ? branchLabelById.get(s.meta.branchId) : undefined) ||
      s.meta.label ||
      s.state.name;
    worlds.push({ world: sanitizeWorldForArchive(s.state), branchLabel: label });
  }

  return {
    schema: FULL_BACKUP_SCHEMA,
    containsEconomyCurrency: false,
    exportedAt: new Date().toISOString(),
    worlds,
    customGeneCards: mergeBlueprintLists(archive.customGeneCards, []).map((b) => stripForbiddenEconomyFields(b)),
    savedPresets: dedupeById(archive.savedPresets).map((p) => stripForbiddenEconomyFields(p)),
    milestones: dedupeById(archive.milestones).slice(0, 1000).map((m) => stripForbiddenEconomyFields(m)),
    ...(archive.userSettings ? { userSettings: stripForbiddenEconomyFields(archive.userSettings) } : {})
  };
}

export async function importLocalArchive(
  archiveInput: unknown,
  mode: 'merge' | 'overwrite'
): Promise<ArchiveImportSummary> {
  const normalized = normalizeArchivePayload(stripForbiddenEconomyFields(archiveInput));
  const db = await getLocalDbHandle();

  if (mode === 'overwrite') {
    const merged = mergeArchiveData([], [], normalized.snapshots, normalized.branches);
    let headAssigned = false;
    for (const b of merged.importedBranches) {
      if (b.isCurrentHead && !headAssigned) headAssigned = true;
      else b.isCurrentHead = false;
    }
    if (!headAssigned && merged.importedBranches.length > 0) merged.importedBranches[0]!.isCurrentHead = true;

    const tx = db.transaction(['snapshots', 'branches'], 'readwrite');
    await Promise.all([tx.objectStore('snapshots').clear(), tx.objectStore('branches').clear()]);
    for (const s of merged.importedSnapshots) await tx.objectStore('snapshots').put(s);
    for (const b of merged.importedBranches) await tx.objectStore('branches').put(b);
    await tx.done;

    await kvDelete('active-branch-id');
    await kvDelete('active-snapshot-id');
    const head = merged.importedBranches.find((b) => b.isCurrentHead) ?? merged.importedBranches[0];
    if (head) {
      await kvSet('active-branch-id', head.id);
      await kvSet('active-snapshot-id', head.snapshotId);
      const snap = merged.importedSnapshots.find((s) => s.meta.id === head.snapshotId);
      if (snap) await setLastSessionWorld(snap.state);
    } else {
      await setLastSessionWorld(null);
    }

    return {
      mode,
      importedSnapshots: merged.importedSnapshots.length,
      importedBranches: merged.importedBranches.length,
      remappedIds: 0,
      ...(head ? { headBranchId: head.id, headSnapshotId: head.snapshotId } : {})
    };
  }

  const [existingStored, existingBranches] = await Promise.all([getAllStoredSnapshots(), listBranches()]);
  const existingSnapshots: StoredBranchSnapshot[] = existingStored.map((s) => ({ meta: s.meta, state: s.state }));
  const merged = mergeArchiveData(existingSnapshots, existingBranches, normalized.snapshots, normalized.branches);

  for (const b of merged.importedBranches) b.isCurrentHead = false;

  const tx = db.transaction(['snapshots', 'branches'], 'readwrite');
  for (const s of merged.importedSnapshots) await tx.objectStore('snapshots').put(s);
  for (const b of merged.importedBranches) await tx.objectStore('branches').put(b);
  await tx.done;

  return {
    mode,
    importedSnapshots: merged.importedSnapshots.length,
    importedBranches: merged.importedBranches.length,
    remappedIds: merged.remappedIds
  };
}

export async function importWorldsAsSiblingBranches(
  items: Array<{ world: WorldState; branchLabel: string }>,
  options: { labelPrefix?: string; parentBranchNodeId?: string | null } = {}
): Promise<BranchSnapshotMeta[]> {
  const results: BranchSnapshotMeta[] = [];
  for (const item of items) {
    if (!item?.world || !Array.isArray(item.world.organisms)) continue;
    const meta = await saveSnapshot(
      item.world,
      item.branchLabel || item.world.name || '导入世界',
      false,
      {
        isAuto: false,
        parentBranchNodeId: options.parentBranchNodeId ?? null,
        skipEviction: true
      }
    );
    results.push(meta);
  }
  return results;
}

export async function getLocalMetasOnly(): Promise<BranchSnapshotMeta[]> {
  return listSnapshots();
}
