import type { Organism, WorldRenderSnapshot, WorldState } from '@biology/shared';
import { secureRandomFloat } from '@biology/shared';
import type { SimulationBridgeContract } from '../contracts';
import type {
  DemoWorldKind,
  SimulationStartConfig,
  SimulationWorldStart,
  WorldCommandPayload,
  WorldEventEnvelope,
  WorldWorkerRequest
} from './protocol';

export type { SimulationWorldStart };

export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: { message?: string; error?: unknown } | unknown) => void) | null;
  onmessageerror?: ((event: unknown) => void) | null;
}

export interface SimulationBridgeOptions {
  worker?: WorkerLike;
  defaultTimeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 60_000;
const HEAVY_TIMEOUT_MS = 120_000;

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function isWorldStateValue(value: unknown): value is WorldState {
  return Boolean(value && typeof value === 'object' && Array.isArray((value as WorldState).organisms) && (value as WorldState).settings);
}

export class SimulationBridge implements SimulationBridgeContract {
  private readonly worker: WorkerLike;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly eventListeners = new Set<(event: WorldEventEnvelope) => void>();
  private readonly renderListeners = new Set<(snapshot: WorldRenderSnapshot) => void>();
  private readonly stateListeners = new Set<(world: WorldState) => void>();
  private readonly defaultTimeoutMs: number;
  private seq = 0;
  private terminated = false;

  constructor(options: SimulationBridgeOptions = {}) {
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (options.worker) {
      this.worker = options.worker;
    } else {
      if (typeof Worker === 'undefined') {
        throw new Error('当前环境不支持 Web Worker，模拟引擎需要在浏览器中运行');
      }
      this.worker = new Worker(new URL('./sim.worker.ts', import.meta.url), {
        type: 'module',
        name: 'biology-simulation-worker'
      }) as unknown as WorkerLike;
    }

    this.worker.onmessage = (event: MessageEvent) => {
      this.handleIncoming(event.data);
    };
    this.worker.onerror = (event: unknown) => {
      const raw = (event as { message?: string; error?: unknown }) ?? {};
      const message = raw.message || (raw.error instanceof Error ? raw.error.message : '') || '模拟引擎 Worker 发生未知错误';
      this.failAll(new Error(`模拟引擎进程异常：${message}`));
      this.emitEvent({ kind: 'error', message });
    };
    if ('onmessageerror' in this.worker) {
      this.worker.onmessageerror = () => {
        const err = new Error('引擎消息序列化失败（structured clone 无法传输该数据）');
        this.failAll(err);
        this.emitEvent({ kind: 'error', message: err.message });
      };
    }
  }

  private nextId(): string {
    this.seq += 1;
    return `req_${this.seq}_${secureRandomFloat().toString(36).slice(2, 8)}`;
  }

  private handleIncoming(data: unknown): void {
    if (!data || typeof data !== 'object') return;
    const msg = data as Record<string, unknown>;

    if (msg.kind === 'render-snapshot' && msg.snapshot && typeof msg.snapshot === 'object') {
      const snap = msg.snapshot as WorldRenderSnapshot;
      for (const listener of this.renderListeners) {
        try {
          listener(snap);
        } catch {
          // Keep listener isolation.
        }
      }
      return;
    }

    if (msg.kind === 'full-state' && isWorldStateValue(msg.world)) {
      const world = msg.world;
      for (const listener of this.stateListeners) {
        try {
          listener(world);
        } catch {
          // Keep listener isolation.
        }
      }
      return;
    }

    if (msg.kind === 'event' && msg.event && typeof msg.event === 'object') {
      this.emitEvent(msg.event as WorldEventEnvelope);
      return;
    }

    if (typeof msg.id === 'string') {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      this.pending.delete(msg.id);
      if (msg.ok === true) entry.resolve(msg.result);
      else entry.reject(new Error(typeof msg.error === 'string' ? msg.error : '模拟引擎返回了未知错误'));
    }
  }

  private emitEvent(event: WorldEventEnvelope): void {
    for (const listener of this.eventListeners) {
      try {
        listener(event);
      } catch {
        // Listener errors must never break the bridge.
      }
    }
  }

  private failAll(err: Error): void {
    const entries = [...this.pending.values()];
    this.pending.clear();
    for (const entry of entries) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
  }

  private request<T>(build: (id: string) => WorldWorkerRequest, timeoutMs = this.defaultTimeoutMs): Promise<T> {
    if (this.terminated) {
      return Promise.reject(new Error('模拟引擎桥接已关闭（terminate），请重新创建实例'));
    }
    const id = this.nextId();
    const message = build(id);
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.delete(id)) return;
        reject(new Error(`模拟引擎请求超时（${Math.round(timeoutMs / 1000)} 秒）：${message.kind}${'command' in message ? ` / ${message.command.type}` : ''}`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer
      });

      try {
        this.worker.postMessage(message);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new Error(`无法向模拟引擎发送请求（数据可能不可序列化）：${err instanceof Error ? err.message : String(err)}`));
      }
    });
  }

  async start(config: SimulationWorldStart): Promise<WorldState> {
    return this.request<WorldState>((id) => ({ id, kind: 'start', config: config as SimulationStartConfig }), HEAVY_TIMEOUT_MS);
  }

  async loadWorld(world: WorldState): Promise<void> {
    await this.request<unknown>((id) => ({ id, kind: 'load-world', world }), HEAVY_TIMEOUT_MS);
  }

  async loadDemoWorld(kind: DemoWorldKind): Promise<WorldState> {
    return this.request<WorldState>((id) => ({ id, kind: 'load-demo', demoKind: kind }), HEAVY_TIMEOUT_MS);
  }

  async getState(): Promise<WorldState> {
    return this.request<WorldState>((id) => ({ id, kind: 'get-state' }));
  }

  async exportWorldCodeInWorker(password?: string): Promise<string> {
    const out = await this.request<string>(
      (id) => ({ id, kind: 'export-world-code', ...(password ? { password } : {}) }),
      HEAVY_TIMEOUT_MS
    );
    return String(out);
  }

  async exportOrganismCodeInWorker(organismId: string, password?: string): Promise<string> {
    const out = await this.request<string>(
      (id) => ({ id, kind: 'export-organism-code', organismId, ...(password ? { password } : {}) }),
      HEAVY_TIMEOUT_MS
    );
    return String(out);
  }

  async saveSnapshotInWorker(label: string, pinned?: boolean, isAuto?: boolean) {
    return this.request((id) => ({
      id,
      kind: 'save-snapshot-worker',
      label,
      ...(pinned !== undefined ? { pinned } : {}),
      ...(isAuto !== undefined ? { isAuto } : {})
    }), HEAVY_TIMEOUT_MS);
  }

  async persistSessionInWorker(): Promise<void> {
    await this.request<unknown>((id) => ({ id, kind: 'save-session-worker' }), HEAVY_TIMEOUT_MS);
  }

  async getFullState(): Promise<WorldState> {
    return this.request<WorldState>((id) => ({ id, kind: 'get-full-state' }), HEAVY_TIMEOUT_MS);
  }

  async getRenderSnapshot(): Promise<WorldRenderSnapshot> {
    return this.request<WorldRenderSnapshot>((id) => ({ id, kind: 'get-render-snapshot' }));
  }

  async getOrganism(organismId: string | null): Promise<Organism | null> {
    const out = await this.request<Organism | null>((id) => ({ id, kind: 'get-organism', organismId }));
    return out ?? null;
  }

  async pause(paused: boolean): Promise<void> {
    await this.request<unknown>((id) => ({ id, kind: 'command', command: { type: 'pause', paused } }));
  }

  async setSpeed(speed: number): Promise<void> {
    await this.request<unknown>((id) => ({ id, kind: 'command', command: { type: 'set-speed', speed } }));
  }

  async stepTicks(ticks: number): Promise<WorldState> {
    const out = await this.request<unknown>(
      (id) => ({ id, kind: 'command', command: { type: 'step-ticks', ticks } }),
      HEAVY_TIMEOUT_MS
    );
    if (isWorldStateValue(out)) return out;
    return this.getState();
  }

  async advanceGenerations(generations: number): Promise<{ completedGenerations: number; summary: string }> {
    const out = await this.request<unknown>(
      (id) => ({ id, kind: 'command', command: { type: 'advance-generations', generations } }),
      HEAVY_TIMEOUT_MS
    );
    if (out && typeof out === 'object' && 'completedGenerations' in (out as Record<string, unknown>)) {
      const obj = out as Record<string, unknown>;
      return {
        completedGenerations: Number(obj.completedGenerations ?? 0),
        summary: typeof obj.summary === 'string' ? obj.summary : ''
      };
    }
    if (typeof out === 'number') return { completedGenerations: out, summary: `已快进 ${out} 代` };
    return { completedGenerations: generations, summary: '代数快进已完成' };
  }

  async execute<K extends WorldCommandPayload['type']>(
    type: K,
    payload: Extract<WorldCommandPayload, { type: K }>
  ): Promise<unknown> {
    const command = { ...payload, type } as WorldCommandPayload;
    const timeoutMs = command.type === 'advance-generations' || command.type === 'step-ticks' ? HEAVY_TIMEOUT_MS : this.defaultTimeoutMs;
    return this.request<unknown>((id) => ({ id, kind: 'command', command }), timeoutMs);
  }

  onEvent(listener: (event: WorldEventEnvelope) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  subscribe(listener: (event: WorldEventEnvelope) => void): () => void {
    return this.onEvent(listener);
  }

  onRenderSnapshot(listener: (snapshot: WorldRenderSnapshot) => void): () => void {
    this.renderListeners.add(listener);
    return () => {
      this.renderListeners.delete(listener);
    };
  }

  onStatePush(listener: (world: WorldState) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  terminate(): void {
    if (this.terminated) return;
    this.terminated = true;
    this.failAll(new Error('模拟引擎桥接已终止（terminate）'));
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.terminate();
    this.eventListeners.clear();
    this.renderListeners.clear();
    this.stateListeners.clear();
  }
}

export default SimulationBridge;
