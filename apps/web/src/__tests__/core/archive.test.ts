import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllLocalData,
  getActiveBranchId,
  listBranches,
  listSnapshots,
  saveSnapshot,
  getSnapshotState
} from '../../storage/localDb';
import {
  getLocalArchive,
  importLocalArchive,
  mergeArchiveData,
  type LocalArchivePayload
} from '../../storage/archive';
import { makeBlueprint, makeTestWorld } from './fixtures';
import type { BranchNode, StoredBranchSnapshot } from '../../storage/localDb';

describe('本地完整归档导出/导入与冲突重映射 (archive)', () => {
  beforeEach(async () => {
    await clearAllLocalData();
  });

  it('导出归档不含云端货币/市场/账号令牌字段，merge 与 overwrite 行为正确', async () => {
    const w1 = makeTestWorld('主世界一', 12, 'special');
    w1.customGeneCards['bp_sp'] = makeBlueprint('bp_sp', 'special');
    w1.settings.zoneMeta.origin = 'sandbox';
    w1.settings.zoneMeta.sandboxModified = true;
    const s1 = await saveSnapshot(w1, '特殊区存档', true, { isAuto: false });
    const s2 = await saveSnapshot(makeTestWorld('主世界二', 20, 'normal'), '普通区存档', false, { isAuto: false });

    // Simulate stray economy fields attached onto world object before export.
    (w1 as unknown as Record<string, unknown>).marketCurrency = 99999;
    (w1 as unknown as Record<string, unknown>).githubToken = 'ghp_super_secret_token';
    await saveSnapshot(w1, '含伪污染字段测试', false, { isAuto: false });

    const archive = await getLocalArchive();
    expect(archive.containsEconomyCurrency).toBe(false);
    const serialized = JSON.stringify(archive);
    expect(serialized).not.toContain('marketCurrency');
    expect(serialized).not.toContain('githubToken');
    expect(serialized).not.toContain('ghp_super_secret_token');
    expect(serialized).not.toContain('priceEnergy');
    expect(archive.customGeneCards.some((bp) => bp.id === 'bp_sp' && bp.originZone === 'special')).toBe(true);

    // MERGE into non-empty storage that already contains colliding snapshot ids.
    const beforeMergeBranches = await listBranches();
    const mergeSummary = await importLocalArchive(archive, 'merge');
    expect(mergeSummary.mode).toBe('merge');
    expect(mergeSummary.importedSnapshots).toBe(archive.snapshots.length);
    expect(mergeSummary.remappedIds).toBeGreaterThan(0); // all snapshot ids collide

    const afterMergeSnapshots = await listSnapshots();
    expect(afterMergeSnapshots.length).toBe(3 + archive.snapshots.length);
    const uniqueIds = new Set(afterMergeSnapshots.map((m) => m.id));
    expect(uniqueIds.size).toBe(afterMergeSnapshots.length);
    // Original non-colliding metas untouched.
    expect(await getSnapshotState(s1.id)).not.toBeNull();
    expect(await getSnapshotState(s2.id)).not.toBeNull();
    // Original branches never deleted or stripped of original children.
    const afterMergeBranches = await listBranches();
    for (const oldB of beforeMergeBranches) {
      const found = afterMergeBranches.find((b) => b.id === oldB.id);
      expect(found).toBeTruthy();
      for (const childId of oldB.children) expect(found!.children).toContain(childId);
    }

    // OVERWRITE replaces local snapshot table with archive contents (then restores head state).
    const overwriteSummary = await importLocalArchive(archive, 'overwrite');
    expect(overwriteSummary.mode).toBe('overwrite');
    const afterOverwrite = await listSnapshots();
    expect(afterOverwrite.length).toBe(archive.snapshots.length);
    const activeId = await getActiveBranchId();
    expect(activeId).toBeTruthy();
    const activeBranch = (await listBranches()).find((b) => b.id === activeId);
    expect(activeBranch?.isCurrentHead).toBe(true);
    expect(overwriteSummary.headSnapshotId).toBeTruthy();
  });

  it('纯函数 mergeArchiveData 在冲突时重映射快照/分支编号并同步 parentSnapshotId 与 children', () => {
    const mkStored = (id: string, parentSnapshotId: string | null, branchId: string, tick: number): StoredBranchSnapshot => ({
      meta: {
        id,
        label: id,
        createdAt: '2027-01-01T00:00:00.000Z',
        tick,
        pinned: false,
        parentSnapshotId,
        branchId,
        isAuto: false
      },
      state: makeTestWorld(id, tick)
    });

    const existingSnapshots = [mkStored('snap_root', null, 'br_root', 10)];
    const existingBranches: BranchNode[] = [
      {
        id: 'br_root',
        snapshotId: 'snap_root',
        parentId: null,
        children: [],
        label: '已有根',
        createdAt: '2027-01-01T00:00:00.000Z',
        tick: 10,
        generationIndex: 0,
        isCurrentHead: true
      }
    ];

    const incomingSnapshots = [
      mkStored('snap_root', null, 'br_root', 99),
      mkStored('snap_child', 'snap_root', 'br_child', 120)
    ];
    const incomingBranches: BranchNode[] = [
      {
        id: 'br_root',
        snapshotId: 'snap_root',
        parentId: null,
        children: ['br_child'],
        label: '导入根',
        createdAt: '2027-01-02T00:00:00.000Z',
        tick: 99,
        generationIndex: 1,
        isCurrentHead: true
      },
      {
        id: 'br_child',
        snapshotId: 'snap_child',
        parentId: 'br_root',
        children: [],
        label: '导入子',
        createdAt: '2027-01-02T00:00:01.000Z',
        tick: 120,
        generationIndex: 1,
        isCurrentHead: false
      }
    ];

    const result = mergeArchiveData(existingSnapshots, existingBranches, incomingSnapshots, incomingBranches);
    expect(result.importedSnapshots).toHaveLength(2);
    expect(result.importedBranches).toHaveLength(2);

    const mappedRootSnap = result.idMap.snapshots['snap_root']!;
    const mappedChildSnap = result.idMap.snapshots['snap_child']!;
    const mappedRootBr = result.idMap.branches['br_root']!;
    const mappedChildBr = result.idMap.branches['br_child']!;

    // Colliding IDs are remapped; non-colliding IDs are preserved verbatim.
    expect(mappedRootSnap).not.toBe('snap_root');
    expect(mappedChildSnap).toBe('snap_child');
    expect(mappedRootBr).not.toBe('br_root');
    expect(mappedChildBr).toBe('br_child');

    const rootSnap = result.importedSnapshots.find((s) => s.meta.id === mappedRootSnap)!;
    const childSnap = result.importedSnapshots.find((s) => s.meta.id === mappedChildSnap)!;
    expect(rootSnap.meta.parentSnapshotId).toBeNull();
    expect(childSnap.meta.parentSnapshotId).toBe(mappedRootSnap);
    expect(rootSnap.meta.branchId).toBe(mappedRootBr);

    const rootBr = result.importedBranches.find((b) => b.id === mappedRootBr)!;
    const childBr = result.importedBranches.find((b) => b.id === mappedChildBr)!;
    expect(rootBr.children).toEqual([mappedChildBr]);
    expect(childBr.parentId).toBe(mappedRootBr);

    // Existing branch children were NOT mutated by mergeArchiveData.
    const existingMerged = result.mergedBranches.find((b) => b.id === 'br_root')!;
    expect(existingMerged.children).toEqual([]);
  });
});
