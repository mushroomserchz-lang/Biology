import type { Organism, WorldState } from '@biology/shared';
import { SimulationEngineHost } from './engineAdapter';
import { encodeBiocodeBytes } from '@biology/shared';
import { buildUiWorldProjection } from './uiProjection';
import { saveSnapshot as saveLocalSnapshot, setLastSessionPacked } from '../storage/localDb';
import { encodeOrganismBiocode, encodeWorldBiocode } from '../api/biocode';
import type {
  DemoWorldKind,
  WorldCommandPayload,
  WorldEventEnvelope,
  WorldWorkerOutbound,
  WorldWorkerRequest
} from './protocol';

interface WorkerScopeLike {
  onmessage: ((event: MessageEvent<WorldWorkerRequest>) => void) | null;
  postMessage(message: WorldWorkerOutbound): void;
}

const SIM_LOOP_INTERVAL_MS = 33; // ~30 Hz simulation scheduling
const RENDER_SNAPSHOT_INTERVAL_MS = 66; // ~15 Hz compact snapshots for Three.js
const FULL_STATE_MIN_INTERVAL_MS = 1500; // Never flood structured clone with full world state

const host = new SimulationEngineHost();
const seenMilestoneIds = new Set<string>();

let suspendedCount = 0;
let accumulator = 0;
let lastLoopAt = Date.now();
let lastRenderPostAt = 0;
let lastFullStatePostAt = 0;
let lastFullStateTick = -1;
let closed = false;

function postOutbound(message: WorldWorkerOutbound): void {
  if (closed) return;
  scope.postMessage(message);
}

function seedMilestones(world: WorldState): void {
  seenMilestoneIds.clear();
  for (const m of world.milestones ?? []) seenMilestoneIds.add(m.id);
}

function collectNewMilestones(world: WorldState): void {
  const fresh = (world.milestones ?? []).filter((m) => m && m.id && !seenMilestoneIds.has(m.id));
  for (const m of world.milestones ?? []) {
    if (m?.id) seenMilestoneIds.add(m.id);
  }
  if (seenMilestoneIds.size > 8000) {
    seenMilestoneIds.clear();
    for (const m of world.milestones ?? []) if (m?.id) seenMilestoneIds.add(m.id);
  }
  if (fresh.length > 0) {
    const event: WorldEventEnvelope = {
      kind: 'milestones',
      message: fresh.slice(0, 5).map((m) => m.title).join('；')
    };
    postOutbound({ kind: 'event', event });
  }
}

function pushRenderNow(world: WorldState): void {
  lastRenderPostAt = Date.now();
  postOutbound({ kind: 'render-snapshot', snapshot: host.getRenderSnapshot() });
}

function pushFullStateNow(world: WorldState): void {
  lastFullStatePostAt = Date.now();
  lastFullStateTick = world.tick;
  postOutbound({ kind: 'full-state', world: buildUiWorldProjection(world) });
}

function pushRenderAfterAction(world: WorldState, alsoFullState: boolean): void {
  pushRenderNow(world);
  if (alsoFullState) pushFullStateNow(world);
}

function tickLoop(): void {
  if (closed || suspendedCount > 0 || !host.hasWorld()) {
    lastLoopAt = Date.now();
    return;
  }

  const now = Date.now();
  const elapsedSec = Math.min(0.25, Math.max(0, (now - lastLoopAt) / 1000));
  lastLoopAt = now;

  let world: WorldState;
  try {
    world = host.getWorld();
  } catch {
    return;
  }

  const speed = Math.max(0.05, Math.min(200, world.speedMultiplier || 1));
  if (!world.paused) {
    accumulator += elapsedSec * speed * 30;
    const steps = Math.min(80, Math.floor(accumulator));
    if (steps >= 1) {
      accumulator = Math.max(0, accumulator - steps);
      try {
        world = host.stepSync(steps);
        collectNewMilestones(world);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        postOutbound({ kind: 'event', event: { kind: 'error', message: `模拟步进异常：${message}` } });
      }
    }
  }

  if (now - lastRenderPostAt >= RENDER_SNAPSHOT_INTERVAL_MS) {
    pushRenderNow(world);
  }
  if (now - lastFullStatePostAt >= FULL_STATE_MIN_INTERVAL_MS && world.tick !== lastFullStateTick) {
    pushFullStateNow(world);
  }
}

async function handleRequest(req: WorldWorkerRequest): Promise<unknown> {
  switch (req.kind) {
    case 'start': {
      suspendedCount += 1;
      try {
        const w = await host.start(req.config);
        seedMilestones(w);
        pushRenderAfterAction(w, true);
        postOutbound({ kind: 'event', event: { kind: 'world-loaded', message: `已创建世界「${w.name}」` } });
        return w;
      } finally {
        suspendedCount -= 1;
      }
    }

    case 'load-world': {
      suspendedCount += 1;
      try {
        const w = await host.loadWorld(req.world);
        seedMilestones(w);
        pushRenderAfterAction(w, true);
        postOutbound({ kind: 'event', event: { kind: 'world-loaded', message: `已载入世界「${w.name}」` } });
        return undefined;
      } finally {
        suspendedCount -= 1;
      }
    }

    case 'load-demo': {
      suspendedCount += 1;
      try {
        const w = await host.loadDemo(req.demoKind as DemoWorldKind);
        seedMilestones(w);
        pushRenderAfterAction(w, true);
        postOutbound({ kind: 'event', event: { kind: 'world-loaded', message: `已载入演示世界「${w.name}」` } });
        return w;
      } finally {
        suspendedCount -= 1;
      }
    }

    case 'get-state':
      return buildUiWorldProjection(host.getWorld());

    case 'get-full-state':
      return host.getWorld();

    case 'get-render-snapshot':
      return host.getRenderSnapshot();

    case 'get-selected': {
      const w = host.getWorld();
      const targetId = req.idValue ?? w.selectedOrganismId;
      const found: Organism | undefined = targetId ? w.organisms.find((o) => o.id === targetId) : undefined;
      return found ?? null;
    }

    case 'get-organism': {
      const w = host.getWorld();
      const targetId = req.organismId ?? w.selectedOrganismId;
      const found: Organism | undefined = targetId ? w.organisms.find((o) => o.id === targetId) : undefined;
      return found ?? null;
    }

    case 'pause': {
      host.pause(req.paused);
      const w = host.getWorld();
      pushRenderAfterAction(w, false);
      return undefined;
    }

    case 'set-speed': {
      host.setSpeed(req.speed);
      const w = host.getWorld();
      pushRenderNow(w);
      return undefined;
    }

    case 'step-ticks': {
      const w = await host.stepTicks(req.ticks);
      pushRenderAfterAction(w, true);
      return buildUiWorldProjection(w);
    }

    case 'advance-generations': {
      suspendedCount += 1;
      try {
        const out = await host.advanceGenerations(req.generations);
        const w = host.getWorld();
        pushRenderAfterAction(w, true);
        return out;
      } finally {
        suspendedCount -= 1;
      }
    }

    case 'command': {
      const cmd: WorldCommandPayload = req.command;
      const isFastForward = cmd.type === 'advance-generations';
      if (isFastForward) suspendedCount += 1;
      try {
        const result = await host.executeCommand(cmd);
        const w = host.getWorld();
        const quiet = cmd.type === 'select-organism' || cmd.type === 'set-speed' || cmd.type === 'pause';
        pushRenderAfterAction(w, !quiet);
        return result;
      } finally {
        if (isFastForward) suspendedCount -= 1;
      }
    }

    case 'export-world-code': {
      suspendedCount += 1;
      try {
        return await encodeWorldBiocode(host.getWorld(), req.password ? { password: req.password } : {});
      } finally {
        suspendedCount -= 1;
      }
    }

    case 'export-organism-code': {
      suspendedCount += 1;
      try {
        const world = host.getWorld();
        const org = world.organisms.find((o) => o.id === req.organismId) ?? world.organisms[0];
        if (!org) throw new Error('当前没有可导出的生物个体');
        return await encodeOrganismBiocode(org, {
          originZone: world.settings.zoneMeta.zone,
          sandboxModified: world.settings.zoneMeta.sandboxModified,
          ...(req.password ? { password: req.password } : {})
        });
      } finally {
        suspendedCount -= 1;
      }
    }

    case 'save-snapshot-worker': {
      const world = host.getWorld();
      const packed = await encodeBiocodeBytes(world, 'world-snapshot');
      const stub = {
        id: world.id,
        name: world.name,
        tick: world.tick,
        simTimeSeconds: world.simTimeSeconds,
        generationIndex: world.generationIndex,
        organisms: world.organisms,
        species: world.species,
        settings: world.settings
      } as unknown as WorldState;
      return saveLocalSnapshot(stub, req.label, Boolean(req.pinned), { isAuto: Boolean(req.isAuto), prepacked: packed });
    }

    case 'save-session-worker': {
      suspendedCount += 1;
      try {
        const packed = await encodeBiocodeBytes(host.getWorld(), 'world-snapshot');
        await setLastSessionPacked(packed);
        return { ok: true };
      } finally {
        suspendedCount -= 1;
      }
    }

    default:
      throw new Error('未知的 Worker 请求类型');
  }
}

const scope: WorkerScopeLike =
  typeof self !== 'undefined'
    ? (self as unknown as WorkerScopeLike)
    : {
        onmessage: null,
        postMessage: () => undefined
      };

const isWorkerContext =
  typeof self !== 'undefined' &&
  typeof (self as unknown as { importScripts?: unknown; postMessage?: unknown }).postMessage === 'function' &&
  typeof window === 'undefined';

if (isWorkerContext) {
  scope.onmessage = (event: MessageEvent<WorldWorkerRequest>) => {
    const req = event.data;
    if (!req || typeof req.id !== 'string') return;
    handleRequest(req)
      .then((result) => {
        postOutbound({ id: req.id, ok: true, result });
      })
      .catch((err) => {
        const message = err instanceof Error ? err.message : String(err ?? '未知错误');
        postOutbound({ id: req.id, ok: false, error: message });
        postOutbound({ kind: 'event', event: { kind: 'error', message } });
      });
  };

  setInterval(tickLoop, SIM_LOOP_INTERVAL_MS);
}
