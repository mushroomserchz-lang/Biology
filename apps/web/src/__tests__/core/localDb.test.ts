import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  AUTO_SNAPSHOT_LIMIT,
  attachBranchFrom,
  clearAllLocalData,
  deleteSnapshot,
  evictExcessAutoSnapshots,
  getLastSessionWorld,
  getSnapshotState,
  listBranches,
  listSnapshots,
  localStore,
  saveSnapshot,
  setLastSessionWorld,
  togglePin
} from '../../storage/localDb';
import { makeTestWorld } from './fixtures';

describe('IndexedDB 本地分支存储 (localDb)', () => {
  beforeEach(async () => {
    await clearAllLocalData();
  });

  it('保存快照会建立父子分支关系，且 parentSnapshotId 与 BranchNode 一致', async () => {
    const w1 = makeTestWorld('起点世界', 10);
    const m1 = await localStore.saveSnapshot(w1, '初始存档', true);
    expect(m1.parentSnapshotId ?? null).toBeNull();

    const w2 = makeTestWorld('第二步', 20);
    const m2 = await localStore.saveSnapshot(w2, '第二步存档', false);
    expect(m2.parentSnapshotId).toBe(m1.id);

    const branches = await listBranches();
    expect(branches.length).toBe(2);
    const b1 = branches.find((b) => b.snapshotId === m1.id)!;
    const b2 = branches.find((b) => b.snapshotId === m2.id)!;
    expect(b1).toBeTruthy();
    expect(b2).toBeTruthy();
    expect(b2.parentId).toBe(b1.id);
    expect(b1.children).toContain(b2.id);
    expect(b2.isCurrentHead).toBe(true);
    expect(b1.isCurrentHead).toBe(false);

    const loaded = await localStore.getSnapshotState(m2.id);
    expect(loaded?.tick).toBe(20);
    expect(loaded?.name).toBe('第二步');
  });

  it('回滚重演创建新的子分支节点，且保留原有所有时间线分支供浏览跳转', async () => {
    const w1 = makeTestWorld('历史起点', 1);
    const m1 = await saveSnapshot(w1, '历史起点', true);
    const w2 = makeTestWorld('主线第二步', 2);
    const m2 = await saveSnapshot(w2, '主线第二步', false);

    // Roll back to m1 and branch off as 重演分支.
    const replayNode = await attachBranchFrom(m1.id, makeTestWorld('历史起点', 1), '重演分支');
    expect(replayNode.label).toBe('重演分支');
    expect(replayNode.parentId).not.toBeNull();
    expect(replayNode.snapshotId).toBe(m1.id);

    const branchesAfterRollback = await listBranches();
    const parentOfReplay = branchesAfterRollback.find((b) => b.id === replayNode.parentId)!;
    expect(parentOfReplay.snapshotId).toBe(m1.id);
    // Original child branch (for m2) must still be in parent children alongside replayNode.
    expect(parentOfReplay.children).toContain(branchesAfterRollback.find((b) => b.snapshotId === m2.id)!.id);
    expect(parentOfReplay.children).toContain(replayNode.id);
    expect(replayNode.isCurrentHead).toBe(true);

    // Subsequent new snapshot extends the replay branch, NOT the old branch.
    const m3 = await saveSnapshot(makeTestWorld('重演第三步', 3), '重演第三步', false);
    expect(m3.parentSnapshotId).toBe(m1.id);
    const allBranches = await listBranches();
    const m3Node = allBranches.find((b) => b.snapshotId === m3.id)!;
    expect(m3Node.parentId).toBe(replayNode.id);
    const freshReplayNode = allBranches.find((b) => b.id === replayNode.id)!;
    expect(freshReplayNode.children).toContain(m3Node.id);

    // Old timeline branch is still browsable and loadable via getSnapshotState.
    const oldState = await getSnapshotState(m2.id);
    expect(oldState?.name).toBe('主线第二步');
    const oldBranchStillThere = allBranches.find((b) => b.snapshotId === m2.id);
    expect(oldBranchStillThere).toBeTruthy();
  });

  it('自动存档淘汰保护固定存档、分支尖端，并限制未固定自动存档数量上限', async () => {
    const total = AUTO_SNAPSHOT_LIMIT + 6;
    const metas = [];
    for (let i = 0; i < total; i += 1) {
      const meta = await saveSnapshot(
        makeTestWorld(`自动-${i}`, i),
        `自动存档 ${i}`,
        false,
        { isAuto: true, skipEviction: true }
      );
      metas.push(meta);
    }

    // Pin the 6th auto snapshot (index 5) so it must never be evicted.
    await togglePin(metas[5]!.id);
    const removed = await evictExcessAutoSnapshots(AUTO_SNAPSHOT_LIMIT);
    expect(removed).toBeGreaterThanOrEqual(5);

    const remaining = await listSnapshots();
    const autoNonPinned = remaining.filter((m) => m.isAuto && !m.pinned);
    expect(autoNonPinned.length).toBeLessThanOrEqual(AUTO_SNAPSHOT_LIMIT);

    // Oldest unpinned internal auto snapshots (FIFO 0..4) were evicted; pinned #5 survived.
    expect(await getSnapshotState(metas[0]!.id)).toBeNull();
    expect(await getSnapshotState(metas[4]!.id)).toBeNull();
    expect(await getSnapshotState(metas[5]!.id)).not.toBeNull();

    // Newest tip snapshot survived.
    expect(await getSnapshotState(metas[total - 1]!.id)).not.toBeNull();

    // Manual (non-auto) snapshots are never auto-evicted even when many exist.
    const manualMetas = [];
    for (let i = 0; i < 5; i += 1) {
      manualMetas.push(await saveSnapshot(makeTestWorld(`手动-${i}`, i), `手动存档 ${i}`, false, { isAuto: false }));
    }
    await evictExcessAutoSnapshots(5);
    for (const m of manualMetas) {
      expect(await getSnapshotState(m.id)).not.toBeNull();
    }
  }, 20_000);

  it('删除非父节点快照成功，而删除仍有子分支的父节点快照会给出中文保护提示', async () => {
    const m1 = await saveSnapshot(makeTestWorld('根', 1), '根存档', false);
    const m2 = await saveSnapshot(makeTestWorld('子', 2), '子存档', false);

    await expect(deleteSnapshot(m1.id)).rejects.toThrow(/父节点|子分支|时间线/);
    expect(await getSnapshotState(m1.id)).not.toBeNull();

    await expect(deleteSnapshot(m2.id)).resolves.toBeUndefined();
    expect(await getSnapshotState(m2.id)).toBeNull();
    const remainingNodes = await listBranches();
    expect(remainingNodes.some((b) => b.snapshotId === m2.id)).toBe(false);
    // Active head fell back to parent node cleanly.
    expect(remainingNodes.some((b) => b.isCurrentHead)).toBe(true);
  });

  it('last-session-world 与 LocalStoreAdapter 接口完整可用', async () => {
    expect(await getLastSessionWorld()).toBeNull();
    const w = makeTestWorld('会话世界', 42);
    await setLastSessionWorld(w);
    const restored = await getLastSessionWorld();
    expect(restored?.name).toBe('会话世界');
    expect(restored?.tick).toBe(42);
    expect(typeof localStore.getBranchTree).toBe('function');
    expect(typeof localStore.togglePin).toBe('function');
  });
});
