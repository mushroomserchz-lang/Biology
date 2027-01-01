/// <reference path="../engine/shared-augment.d.ts" />
import { openDB, type DBSchema } from 'idb';
import { decodeBiocodeBytes, encodeBiocodeBytes, secureRandomToken } from '@biology/shared';
import type { BranchSnapshotMeta, RetrievalCodeRecord, WorldState } from '@biology/shared';

export type { BranchSnapshotMeta };

export const LOCAL_DB_NAME = 'biology-lab-local';
export const LOCAL_DB_VERSION = 1;
export const AUTO_SNAPSHOT_LIMIT = 80;

export interface BranchNode {
  id: string;
  snapshotId: string;
  parentId: string | null;
  children: string[];
  label: string;
  createdAt: string;
  tick: number;
  generationIndex: number;
  isCurrentHead: boolean;
}

export interface StoredBranchSnapshot {
  meta: BranchSnapshotMeta;
  state: WorldState;
}

export interface SavePreview {
  snapshotCount: number;
  branchCount: number;
  totalBytes: number;
}

export interface LocalStoreAdapter {
  saveSnapshot: (world: WorldState, label: string, pinned?: boolean) => Promise<BranchSnapshotMeta>;
  getSnapshotState: (snapshotId: string) => Promise<WorldState | null>;
  listSnapshots: () => Promise<BranchSnapshotMeta[]>;
  getBranchTree: () => Promise<BranchNode[]>;
  deleteSnapshot: (snapshotId: string) => Promise<void>;
  togglePin: (snapshotId: string) => Promise<void>;
  attachBranchFrom: (snapshotId: string, world: WorldState, label: string) => Promise<BranchNode>;
}

export interface SaveSnapshotOptions {
  isAuto?: boolean;
  parentBranchNodeId?: string | null;
  skipEviction?: boolean;
  prepacked?: Uint8Array;
  summary?: {
    worldId: string;
    worldName: string;
    tick: number;
    simTimeSeconds: number;
    generationIndex: number;
    organismCount: number;
    speciesCount: number;
    zone: 'normal' | 'special';
  };
}

interface SnapshotRow {
  meta: BranchSnapshotMeta;
  packed?: Uint8Array;
  state?: WorldState;
}

async function unpackRow(row: SnapshotRow): Promise<StoredBranchSnapshot> {
  if (row.state) return { meta: row.meta, state: row.state };
  if (row.packed) {
    const decoded = await decodeBiocodeBytes(row.packed, { expectedKind: 'world-snapshot' });
    return { meta: row.meta, state: decoded.payload as WorldState };
  }
  throw new Error('本地存档记录损坏，缺少世界数据');
}

interface BiologyLocalSchema extends DBSchema {
  snapshots: { key: string; value: SnapshotRow };
  branches: { key: string; value: BranchNode };
  kv: { key: string; value: unknown };
}

type LocalDb = Awaited<ReturnType<typeof openDatabase>>;

function openDatabase() {
  return openDB<BiologyLocalSchema>(LOCAL_DB_NAME, LOCAL_DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('snapshots')) {
        db.createObjectStore('snapshots', { keyPath: 'meta.id' });
      }
      if (!db.objectStoreNames.contains('branches')) {
        db.createObjectStore('branches', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv');
      }
    }
  });
}

let dbPromise: Promise<LocalDb> | null = null;

function getDb(): Promise<LocalDb> {
  if (!dbPromise) {
    dbPromise = openDatabase().catch((err) => {
      dbPromise = null;
      throw toReadableStorageError(err);
    });
  }
  return dbPromise;
}

export function getLocalDbHandle(): Promise<LocalDb> {
  return getDb();
}

export async function closeLocalDb(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise.catch(() => null);
    db?.close();
    dbPromise = null;
  }
}

export function isQuotaExceededError(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name ?? '';
  const message = (err as { message?: string } | null)?.message ?? String(err ?? '');
  return /quota/i.test(name) || /quota|exceeded the maximum|storage.*full/i.test(message);
}

export function toReadableStorageError(err: unknown): Error {
  if (isQuotaExceededError(err)) {
    return new Error('本地浏览器存储配额已满。请先导出 .bio 完整备份，删除部分未固定的自动存档或清理浏览器站点数据后再试。');
  }
  if (err instanceof Error) return err;
  return new Error(typeof err === 'string' ? err : '本地存储操作失败');
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${secureRandomToken(8)}`;
}

function cloneWorld(world: WorldState): WorldState {
  if (typeof structuredClone === 'function') return structuredClone(world);
  return JSON.parse(JSON.stringify(world)) as WorldState;
}

export function estimateWorldBytes(world: WorldState): number {
  let genomeBytes = 0;
  let cellCount = 0;
  for (const org of world.organisms ?? []) {
    cellCount += org.body?.cells?.length ?? 0;
    for (const chr of org.genome?.chromosomes ?? []) {
      for (const homolog of chr.homologs ?? []) genomeBytes += homolog.length;
    }
  }
  const ecologyCells = (world.ecology ?? []).reduce((acc, row) => acc + (row?.length ?? 0), 0);
  return Math.max(1024, Math.round(genomeBytes * 1.6 + cellCount * 320 + ecologyCells * 24 + (world.organisms?.length ?? 0) * 2400));
}

function sortBranchNodesNewest(nodes: BranchNode[]): BranchNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const node of nodes) {
    node.children = [...node.children].sort((a, b) => {
      const na = byId.get(a);
      const nb = byId.get(b);
      if (!na || !nb) return a.localeCompare(b);
      return na.createdAt.localeCompare(nb.createdAt) || na.tick - nb.tick;
    });
  }
  return [...nodes].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.tick - a.tick || b.id.localeCompare(a.id));
}

function sortMetasNewest(metas: BranchSnapshotMeta[]): BranchSnapshotMeta[] {
  return [...metas].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.tick - a.tick);
}

export async function kvGet<T = unknown>(key: string): Promise<T | null> {
  try {
    const db = await getDb();
    const value = await db.get('kv', key);
    return (value === undefined ? null : (value as T)) ?? null;
  } catch (err) {
    throw toReadableStorageError(err);
  }
}

export async function kvSet<T = unknown>(key: string, value: T): Promise<void> {
  try {
    const db = await getDb();
    await db.put('kv', value, key);
  } catch (err) {
    throw toReadableStorageError(err);
  }
}

export async function kvDelete(key: string): Promise<void> {
  try {
    const db = await getDb();
    await db.delete('kv', key);
  } catch (err) {
    throw toReadableStorageError(err);
  }
}

export async function getAllStoredSnapshots(): Promise<StoredBranchSnapshot[]> {
  try {
    const db = await getDb();
    const rows = await db.getAll('snapshots');
    return await Promise.all(rows.map(unpackRow));
  } catch (err) {
    throw toReadableStorageError(err);
  }
}

export async function getStoredSnapshot(snapshotId: string): Promise<StoredBranchSnapshot | null> {
  try {
    const db = await getDb();
    const row = await db.get('snapshots', snapshotId);
    return row ? await unpackRow(row) : null;
  } catch (err) {
    throw toReadableStorageError(err);
  }
}

export async function getBranchNode(branchId: string): Promise<BranchNode | null> {
  try {
    const db = await getDb();
    return (await db.get('branches', branchId)) ?? null;
  } catch (err) {
    throw toReadableStorageError(err);
  }
}

export async function getActiveBranchId(): Promise<string | null> {
  const stored = await kvGet<string>('active-branch-id');
  if (stored) return stored;
  const nodes = await listBranches();
  const head = nodes.find((n) => n.isCurrentHead);
  return head?.id ?? null;
}

export const saveSnapshot: LocalStoreAdapter['saveSnapshot'] & {
  (world: WorldState, label: string, pinned?: boolean, options?: SaveSnapshotOptions): Promise<BranchSnapshotMeta>;
} = async function saveSnapshotImpl(
  world: WorldState,
  label: string,
  pinned = false,
  options: SaveSnapshotOptions = {}
): Promise<BranchSnapshotMeta> {
  if (!world || typeof world !== 'object' || !Array.isArray(world.organisms)) {
    throw new Error('无法保存无效的世界状态');
  }

  const attempt = async (): Promise<BranchSnapshotMeta> => {
    const db = await getDb();
    const now = new Date().toISOString();
    const snapshotId = makeId('snap');
    const branchNodeId = makeId('br');
    const packed = options.prepacked ?? await encodeBiocodeBytes(world, 'world-snapshot');

    const tx = db.transaction(['snapshots', 'branches', 'kv'], 'readwrite');
    const branchesStore = tx.objectStore('branches');
    const allNodes = await branchesStore.getAll();

    let parentNode: BranchNode | undefined;
    if (options.parentBranchNodeId !== undefined && options.parentBranchNodeId !== null) {
      parentNode = allNodes.find((n) => n.id === options.parentBranchNodeId);
    } else {
      const activeId = await tx.objectStore('kv').get('active-branch-id') as string | undefined;
      parentNode = (activeId ? allNodes.find((n) => n.id === activeId) : undefined) ?? allNodes.find((n) => n.isCurrentHead);
    }

    const meta: BranchSnapshotMeta = {
      id: snapshotId,
      label: (label || '').trim() || '未命名存档',
      createdAt: now,
      tick: options.summary?.tick ?? world.tick ?? 0,
      simTimeSeconds: options.summary?.simTimeSeconds ?? world.simTimeSeconds ?? 0,
      generationIndex: options.summary?.generationIndex ?? world.generationIndex ?? 0,
      organismCount: options.summary?.organismCount ?? world.organisms.length,
      speciesCount: options.summary?.speciesCount ?? Object.keys(world.species ?? {}).length,
      pinned: Boolean(pinned),
      isAuto: Boolean(options.isAuto),
      parentSnapshotId: parentNode?.snapshotId ?? null,
      branchId: branchNodeId,
      worldId: options.summary?.worldId ?? world.id,
      worldName: options.summary?.worldName ?? world.name,
      sizeBytes: packed.byteLength,
      zone: options.summary?.zone ?? world.settings?.zoneMeta?.zone ?? 'normal'
    };

    const newNode: BranchNode = {
      id: branchNodeId,
      snapshotId,
      parentId: parentNode?.id ?? null,
      children: [],
      label: meta.label,
      createdAt: now,
      tick: meta.tick,
      generationIndex: meta.generationIndex ?? 0,
      isCurrentHead: true
    };

    for (const node of allNodes) {
      let changed = false;
      if (node.isCurrentHead) {
        node.isCurrentHead = false;
        changed = true;
      }
      if (parentNode && node.id === parentNode.id && !node.children.includes(branchNodeId)) {
        node.children = [...node.children, branchNodeId];
        changed = true;
      }
      if (changed) await branchesStore.put(node);
    }

    await tx.objectStore('snapshots').put({ meta, packed });
    await branchesStore.put(newNode);
    await tx.objectStore('kv').put(branchNodeId, 'active-branch-id');
    await tx.objectStore('kv').put(snapshotId, 'active-snapshot-id');
    await tx.done;

    if (!options.skipEviction) {
      await evictExcessAutoSnapshots(AUTO_SNAPSHOT_LIMIT).catch(() => undefined);
    }
    return meta;
  };

  try {
    return await attempt();
  } catch (err) {
    if (isQuotaExceededError(err)) {
      await evictExcessAutoSnapshots(Math.max(10, AUTO_SNAPSHOT_LIMIT - 12)).catch(() => undefined);
      try {
        return await attempt();
      } catch (retryErr) {
        throw toReadableStorageError(retryErr);
      }
    }
    throw toReadableStorageError(err);
  }
};

export async function evictExcessAutoSnapshots(cap = AUTO_SNAPSHOT_LIMIT): Promise<number> {
  const metas = await listSnapshots();
  const activeBranchId = await getActiveBranchId();

  const candidates = metas
    .filter((m) => m.isAuto && !m.pinned)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const autoCount = candidates.length;
  const toRemoveCount = Math.max(0, autoCount - cap);
  if (toRemoveCount <= 0) return 0;

  let removed = 0;
  for (const meta of candidates) {
    if (removed >= toRemoveCount) break;
    const didRemove = await removeInternalAutoSnapshot(meta.id, activeBranchId);
    if (didRemove) removed += 1;
  }
  return removed;
}

async function removeInternalAutoSnapshot(snapshotId: string, activeBranchId: string | null): Promise<boolean> {
  const db = await getDb();
  const stored = await db.get('snapshots', snapshotId);
  if (!stored || stored.meta.pinned) return false;

  const allNodes = await db.getAll('branches');
  const ownerNode = stored.meta.branchId
    ? allNodes.find((n) => n.id === stored.meta.branchId)
    : allNodes.find((n) => n.snapshotId === snapshotId && n.isCurrentHead);

  const referencingNodes = allNodes.filter((n) => n.snapshotId === snapshotId && (!ownerNode || n.id !== ownerNode.id));
  if (referencingNodes.length > 0) return false;
  if (ownerNode && (ownerNode.isCurrentHead || ownerNode.id === activeBranchId || ownerNode.children.length !== 1)) return false;

  const tx = db.transaction(['snapshots', 'branches'], 'readwrite');
  const bStore = tx.objectStore('branches');
  const sStore = tx.objectStore('snapshots');

  if (ownerNode) {
    const grandParent = ownerNode.parentId ? await bStore.get(ownerNode.parentId) : undefined;
    const child = await bStore.get(ownerNode.children[0]!);
    if (grandParent) {
      grandParent.children = grandParent.children.filter((id) => id !== ownerNode.id);
      if (child && !grandParent.children.includes(child.id)) grandParent.children.push(child.id);
      await bStore.put(grandParent);
    }
    if (child) {
      child.parentId = grandParent?.id ?? ownerNode.parentId ?? null;
      await bStore.put(child);
      const childStored = await sStore.get(child.snapshotId);
      if (childStored) {
        childStored.meta.parentSnapshotId = grandParent?.snapshotId ?? null;
        await sStore.put(childStored);
      }
    }
    await bStore.delete(ownerNode.id);
  }

  await sStore.delete(snapshotId);
  await tx.done;
  return true;
}

export const getSnapshotState: LocalStoreAdapter['getSnapshotState'] = async (snapshotId) => {
  const stored = await getStoredSnapshot(snapshotId);
  return stored ? cloneWorld(stored.state) : null;
};

export const listSnapshots: LocalStoreAdapter['listSnapshots'] = async () => {
  try {
    const db = await getDb();
    const all = await db.getAll('snapshots');
    return sortMetasNewest(all.map((s) => s.meta));
  } catch (err) {
    throw toReadableStorageError(err);
  }
};

export async function listBranches(): Promise<BranchNode[]> {
  try {
    const db = await getDb();
    const nodes = await db.getAll('branches');
    return sortBranchNodesNewest(nodes);
  } catch (err) {
    throw toReadableStorageError(err);
  }
}

export const getBranchTree: LocalStoreAdapter['getBranchTree'] = listBranches;

export const deleteSnapshot: LocalStoreAdapter['deleteSnapshot'] = async (snapshotId) => {
  try {
    const db = await getDb();
    const stored = await db.get('snapshots', snapshotId);
    if (!stored) return;

    const allNodes = await db.getAll('branches');
    const relatedNodes = allNodes.filter((n) => n.snapshotId === snapshotId);
    const referencedByMeta = (await db.getAll('snapshots')).some(
      (s) => s.meta.id !== snapshotId && s.meta.parentSnapshotId === snapshotId
    );
    if (relatedNodes.some((n) => n.children.length > 0) || referencedByMeta) {
      throw new Error('该存档仍是后续分支的父节点，删除会切断时间线。请保留它，或先删除其下游分支后再操作。');
    }

    const tx = db.transaction(['snapshots', 'branches', 'kv'], 'readwrite');
    for (const node of relatedNodes) {
      await tx.objectStore('branches').delete(node.id);
      if (node.parentId) {
        const parent = await tx.objectStore('branches').get(node.parentId);
        if (parent) {
          parent.children = parent.children.filter((id) => id !== node.id);
          await tx.objectStore('branches').put(parent);
        }
      }
    }
    await tx.objectStore('snapshots').delete(snapshotId);

    const activeId = (await tx.objectStore('kv').get('active-branch-id')) as string | undefined;
    const remaining = (await tx.objectStore('branches').getAll()).filter((n) => !relatedNodes.some((r) => r.id === n.id));
    if (activeId && relatedNodes.some((n) => n.id === activeId)) {
      const fallbackParent = relatedNodes[0]?.parentId ? remaining.find((n) => n.id === relatedNodes[0]!.parentId) : undefined;
      const next = fallbackParent ?? remaining.find((n) => n.isCurrentHead) ?? remaining[0];
      for (const n of remaining) {
        n.isCurrentHead = next ? n.id === next.id : false;
        await tx.objectStore('branches').put(n);
      }
      if (next) {
        await tx.objectStore('kv').put(next.id, 'active-branch-id');
        await tx.objectStore('kv').put(next.snapshotId, 'active-snapshot-id');
      } else {
        await tx.objectStore('kv').delete('active-branch-id');
        await tx.objectStore('kv').delete('active-snapshot-id');
      }
    }
    await tx.done;
  } catch (err) {
    throw toReadableStorageError(err);
  }
};

export async function setSnapshotPinned(snapshotId: string, pinned: boolean): Promise<BranchSnapshotMeta> {
  try {
    const db = await getDb();
    const stored = await db.get('snapshots', snapshotId);
    if (!stored) throw new Error('未找到指定的本地存档，可能已被删除。');
    stored.meta = { ...stored.meta, pinned };
    await db.put('snapshots', stored);
    return stored.meta;
  } catch (err) {
    throw toReadableStorageError(err);
  }
}

export const togglePin: LocalStoreAdapter['togglePin'] = async (snapshotId) => {
  const stored = await getStoredSnapshot(snapshotId);
  if (!stored) throw new Error('未找到指定的本地存档，可能已被删除。');
  await setSnapshotPinned(snapshotId, !stored.meta.pinned);
};

export const attachBranchFrom: LocalStoreAdapter['attachBranchFrom'] = async (snapshotId, world, label) => {
  try {
    const db = await getDb();
    const existingSnapshot = await db.get('snapshots', snapshotId);
    const effectiveSnapshotId = existingSnapshot ? snapshotId : (await saveSnapshot(world, label || '回滚锚点', false)).id;

    const tx = db.transaction(['branches', 'kv'], 'readwrite');
    const bStore = tx.objectStore('branches');
    const allNodes = await bStore.getAll();
    const activeId = (await tx.objectStore('kv').get('active-branch-id')) as string | undefined;
    const historical =
      allNodes.find((n) => n.id === activeId && n.snapshotId === effectiveSnapshotId) ??
      allNodes.filter((n) => n.snapshotId === effectiveSnapshotId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ??
      allNodes.find((n) => n.id === activeId) ??
      allNodes.find((n) => n.isCurrentHead);

    const now = new Date().toISOString();
    const newNode: BranchNode = {
      id: makeId('br'),
      snapshotId: effectiveSnapshotId,
      parentId: historical?.id ?? null,
      children: [],
      label: (label || '').trim() || '重演分支',
      createdAt: now,
      tick: world.tick ?? 0,
      generationIndex: world.generationIndex ?? 0,
      isCurrentHead: true
    };

    for (const node of allNodes) {
      let changed = false;
      if (node.isCurrentHead) {
        node.isCurrentHead = false;
        changed = true;
      }
      if (historical && node.id === historical.id && !node.children.includes(newNode.id)) {
        node.children = [...node.children, newNode.id];
        changed = true;
      }
      if (changed) await bStore.put(node);
    }
    await bStore.put(newNode);
    await tx.objectStore('kv').put(newNode.id, 'active-branch-id');
    await tx.objectStore('kv').put(effectiveSnapshotId, 'active-snapshot-id');
    await tx.done;
    return newNode;
  } catch (err) {
    throw toReadableStorageError(err);
  }
};

export async function activateBranch(branchId: string): Promise<{ node: BranchNode; world: WorldState | null }> {
  try {
    const db = await getDb();
    const tx = db.transaction(['branches', 'snapshots', 'kv'], 'readwrite');
    const bStore = tx.objectStore('branches');
    const target = await bStore.get(branchId);
    if (!target) throw new Error('未找到指定的分支节点，可能已被清理。');
    const all = await bStore.getAll();
    for (const node of all) {
      const shouldBeHead = node.id === branchId;
      if (node.isCurrentHead !== shouldBeHead) {
        node.isCurrentHead = shouldBeHead;
        await bStore.put(node);
      }
    }
    await tx.objectStore('kv').put(branchId, 'active-branch-id');
    await tx.objectStore('kv').put(target.snapshotId, 'active-snapshot-id');
    const stored = await tx.objectStore('snapshots').get(target.snapshotId);
    await tx.done;
    void stored;
    const fullRow = await getStoredSnapshot(target.snapshotId);
    return { node: target, world: fullRow ? cloneWorld(fullRow.state) : null };
  } catch (err) {
    throw toReadableStorageError(err);
  }
}

export async function getLastSessionWorld(): Promise<WorldState | null> {
  const raw = await kvGet<WorldState | { packedWorld: Uint8Array }>('last-session-world');
  if (raw && typeof raw === 'object' && 'packedWorld' in raw && raw.packedWorld instanceof Uint8Array) {
    const decoded = await decodeBiocodeBytes(raw.packedWorld, { expectedKind: 'world-snapshot' });
    const world = decoded.payload as WorldState;
    return world && Array.isArray(world.organisms) ? world : null;
  }
  const world = (raw ?? null) as WorldState | null;
  if (!world || !Array.isArray(world.organisms)) return null;
  return world ?? null;
}

export async function setLastSessionPacked(packed: Uint8Array): Promise<void> {
  await kvSet('last-session-world', { packedWorld: packed });
  await kvSet('last-session-saved-at', new Date().toISOString());
}

export async function setLastSessionWorld(world: WorldState | null): Promise<void> {
  if (!world) {
    await kvDelete('last-session-world');
    return;
  }
  await kvSet('last-session-world', cloneWorld(world));
  await kvSet('last-session-saved-at', new Date().toISOString());
}

export async function loadUiSettings<T = Record<string, unknown>>(): Promise<T | null> {
  return kvGet<T>('ui-settings');
}

export async function saveUiSettings<T = Record<string, unknown>>(settings: T): Promise<void> {
  try {
    await kvSet('ui-settings', settings);
  } catch {
    // UI preferences are best-effort in kv; localStorage remains primary.
  }
}

export async function getSavePreview(): Promise<SavePreview> {
  const [metas, nodes] = await Promise.all([listSnapshots(), listBranches()]);
  return {
    snapshotCount: metas.length,
    branchCount: nodes.length,
    totalBytes: metas.reduce((sum, m) => sum + (m.sizeBytes ?? 0), 0)
  };
}

const KNOWN_RETRIEVAL_STORAGE_KEY = 'biology-known-retrieval-codes';

export async function getKnownRetrievalCodes(): Promise<RetrievalCodeRecord[]> {
  const fromKv = await kvGet<RetrievalCodeRecord[]>('known-retrieval-codes').catch(() => null);
  if (Array.isArray(fromKv)) return fromKv;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(KNOWN_RETRIEVAL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as RetrievalCodeRecord[];
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch {
    // Ignore storage access errors in restricted browsers.
  }
  return [];
}

export async function saveKnownRetrievalCodes(records: RetrievalCodeRecord[]): Promise<void> {
  await kvSet('known-retrieval-codes', records).catch(() => undefined);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(KNOWN_RETRIEVAL_STORAGE_KEY, JSON.stringify(records));
    }
  } catch {
    // Best-effort mirror.
  }
}

export async function clearAllLocalData(): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['snapshots', 'branches', 'kv'], 'readwrite');
  await Promise.all([
    tx.objectStore('snapshots').clear(),
    tx.objectStore('branches').clear(),
    tx.objectStore('kv').clear(),
    tx.done
  ]);
}

export const localStore: LocalStoreAdapter & { listBranches: typeof listBranches } = {
  saveSnapshot: (world, label, pinned) => saveSnapshot(world, label, pinned),
  getSnapshotState,
  listSnapshots,
  getBranchTree,
  listBranches,
  deleteSnapshot,
  togglePin,
  attachBranchFrom
};

export const localStoreAdapter: LocalStoreAdapter = localStore;

export default localStore;
