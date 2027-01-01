import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimulationBridge, type WorkerLike } from '../../engine/bridge';
import type { WorldRenderSnapshot, WorldState } from '@biology/shared';
import { makeTestWorld } from './fixtures';

class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  sent: Array<Record<string, unknown>> = [];
  terminated = false;

  postMessage(message: unknown): void {
    this.sent.push(message as Record<string, unknown>);
  }

  terminate(): void {
    this.terminated = true;
  }

  respond(id: string, result: unknown): void {
    this.onmessage?.(new MessageEvent('message', { data: { id, ok: true, result } }));
  }

  fail(id: string, error: string): void {
    this.onmessage?.(new MessageEvent('message', { data: { id, ok: false, error } }));
  }
}

describe('SimulationBridge RPC 协议客户端', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('按请求 id 匹配 Promise（支持乱序返回），并在超时后拒绝请求', async () => {
    const w = new FakeWorker();
    const bridge = new SimulationBridge({ worker: w, defaultTimeoutMs: 50 });

    const p1 = bridge.getState();
    const p2 = bridge.getRenderSnapshot();
    expect(w.sent).toHaveLength(2);

    // Respond out of order.
    const fakeSnap = { tick: 7, organisms: [], backgroundTotalCount: 0 } as unknown as WorldRenderSnapshot;
    w.respond(w.sent[1]!.id as string, fakeSnap);
    w.respond(w.sent[0]!.id as string, { name: '世界A' } as unknown as WorldState);

    await expect(p2).resolves.toEqual(fakeSnap);
    await expect(p1).resolves.toMatchObject({ name: '世界A' });

    // Timeout rejection with readable Chinese message.
    await expect(bridge.getState()).rejects.toThrow(/超时/);

    bridge.terminate();
    expect(w.terminated).toBe(true);
  });

  it('Worker 错误响应与 onerror 会拒绝待处理 Promise，推送的 render/full-state/event 分发给订阅者', async () => {
    const w = new FakeWorker();
    const bridge = new SimulationBridge({ worker: w });
    const events: string[] = [];
    const renders: number[] = [];
    bridge.onEvent((e) => events.push(`${e.kind}:${e.message ?? ''}`));
    bridge.onRenderSnapshot((snap) => renders.push(snap.tick));

    const bad = bridge.execute('pause', { type: 'pause', paused: true });
    w.fail(w.sent[0]!.id as string, '染色体编号不存在');
    await expect(bad).rejects.toThrow('染色体编号不存在');

    // Push messages without request id.
    w.onmessage?.(
      new MessageEvent('message', {
        data: { kind: 'render-snapshot', snapshot: { tick: 42, organisms: [] } }
      })
    );
    expect(renders).toEqual([42]);

    w.onmessage?.(
      new MessageEvent('message', {
        data: { kind: 'event', event: { kind: 'milestones', message: '首次多细胞形成' } }
      })
    );
    expect(events).toContain('milestones:首次多细胞形成');

    const pending = bridge.getState();
    w.onerror?.({ message: 'Worker 脚本崩溃' });
    await expect(pending).rejects.toThrow(/Worker 脚本崩溃/);
    expect(events.some((e) => e.startsWith('error:'))).toBe(true);

    bridge.terminate();
  });
});
