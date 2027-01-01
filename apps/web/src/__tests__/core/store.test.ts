import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Organism,
  WorldRenderSnapshot,
  WorldState
} from '@biology/shared';
import type { SimulationBridgeContract } from '../../contracts';
import { SimulationEngineHost } from '../../engine/engineAdapter';
import type { SimulationBridge } from '../../engine/bridge';
import type { DemoWorldKind, WorldCommandPayload } from '../../engine/protocol';
import {
  disposeWorkbenchRuntime,
  setSimulationBridgeForTesting,
  useWorkbenchStore
} from '../../store/workbench';
import { clearAllLocalData, getLastSessionWorld, listSnapshots } from '../../storage/localDb';
import { decodeBiocodeToWorld } from '../../api/biocode';
import { CORE_OPEN_PANELS, INITIAL_UNLOCKED_PANELS } from '../../store/helpers';

/**
 * In-process SimulationBridge backed by the real SimulationEngineHost so WorkbenchState is tested
 * end-to-end against real @biology/sim simulation + real IndexedDB without needing browser Web Workers.
 */
class InProcessBridge implements SimulationBridgeContract {
  readonly host = new SimulationEngineHost();
  private listeners = new Set<(e: { kind: 'tick' | 'milestones' | 'world-loaded' | 'error'; world?: WorldState; message?: string }) => void>();

  async start(config: { presetId: string; templateId: string; zoneMode: 'normal' | 'special'; worldName?: string }): Promise<WorldState> {
    return this.host.start(config);
  }
  async loadWorld(world: WorldState): Promise<void> {
    await this.host.loadWorld(world);
  }
  async getState(): Promise<WorldState> {
    return this.host.getWorld();
  }
  async getRenderSnapshot(): Promise<WorldRenderSnapshot> {
    return this.host.getRenderSnapshot();
  }
  async getOrganism(organismId: string | null): Promise<Organism | null> {
    const id = organismId ?? this.host.getWorld().selectedOrganismId;
    return this.host.getWorld().organisms.find((o) => o.id === id) ?? null;
  }
  async pause(paused: boolean): Promise<void> {
    this.host.pause(paused);
  }
  async setSpeed(speed: number): Promise<void> {
    this.host.setSpeed(speed);
  }
  async stepTicks(ticks: number): Promise<WorldState> {
    return this.host.stepTicks(ticks);
  }
  async advanceGenerations(generations: number): Promise<{ completedGenerations: number; summary: string }> {
    return this.host.advanceGenerations(generations);
  }
  async execute<K extends WorldCommandPayload['type']>(type: K, payload: Extract<WorldCommandPayload, { type: K }>): Promise<unknown> {
    return this.host.executeCommand(payload);
  }
  onEvent(listener: (event: { kind: 'tick' | 'milestones' | 'world-loaded' | 'error'; world?: WorldState; message?: string }) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

describe('WorkbenchState Zustand store 集成测试（真实引擎 Host + IndexedDB）', () => {
  beforeEach(async () => {
    disposeWorkbenchRuntime();
    setSimulationBridgeForTesting(null);
    await clearAllLocalData();
    useWorkbenchStore.setState({
      world: null,
      renderSnapshot: null,
      selectedOrganism: null,
      selectedOrganismId: null,
      running: true,
      speed: 1,
      initializing: false,
      openPanels: [...CORE_OPEN_PANELS],
      unlockedPanels: [...INITIAL_UNLOCKED_PANELS],
      professionalMode: false,
      activeModal: null,
      toasts: [],
      cloudUser: null,
      marketCurrency: 0,
      marketListings: [],
      localSnapshots: [],
      branchNodes: [],
      activeBranchId: null,
      lastDraws: [],
      gachaRevealing: false,
      shortcuts: { pause: 'Space', save: 'Ctrl+S' }
    });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline test environment')));
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    disposeWorkbenchRuntime();
    setSimulationBridgeForTesting(null);
  });

  it('initialize 离线容错进入本地普通区世界并写入本地分支；选中、碱基编辑与抽卡均走真实引擎', async () => {
    const bridge = new InProcessBridge();
    setSimulationBridgeForTesting(bridge as unknown as SimulationBridge);

    await useWorkbenchStore.getState().initialize();
    let s = useWorkbenchStore.getState();
    expect(s.initializing).toBe(false);
    expect(s.world).not.toBeNull();
    expect(s.world!.settings.zoneMeta.zone).toBe('normal');
    expect(s.oauthConfigured).toBe(false);
    expect(s.cloudUser).toBeNull();
    expect(s.branchNodes.length).toBeGreaterThanOrEqual(1);
    expect(s.localSnapshots.length).toBeGreaterThanOrEqual(1);

    // Select first organism.
    const firstOrgId = s.world!.organisms[0]!.id;
    await s.selectOrganism(firstOrgId);
    s = useWorkbenchStore.getState();
    expect(s.selectedOrganism?.id).toBe(firstOrgId);

    // Pause simulation so step/advance assertions are deterministic.
    await s.setPaused(true);
    expect(useWorkbenchStore.getState().running).toBe(false);

    // Base edit returns Chinese notes array (worker notes + trait diff notes).
    const chrId = useWorkbenchStore.getState().selectedOrganism!.genome.chromosomes[0]!.id;
    const notes = await useWorkbenchStore.getState().applyBaseEdit({
      type: 'append-cassette',
      chromosomeId: chrId,
      value: 'ATGAAACCCGGGTTTTAA'
    });
    expect(Array.isArray(notes)).toBe(true);
    expect(notes.length).toBeGreaterThan(0);

    // Gacha draw populates lastDraws when evolution energy allows (or warns gracefully on 0 draws).
    await useWorkbenchStore.getState().drawGacha({ count: 1, pool: 'standard' });
    s = useWorkbenchStore.getState();
    expect(s.unlockedPanels).toContain('gacha');
    expect(s.unlockedPanels).toContain('cards');
    if (s.lastDraws.length > 0) {
      expect(s.gachaRevealing).toBe(true);
      expect(s.lastDraws[0]!.blueprint.dnaSegment.length).toBeGreaterThan(0);
    }
  }, 30_000);

  it('面板解锁、专业模式 24 面板、viewport 锚定保护及排行榜/特殊区市场隔离规则生效', async () => {
    const bridge = new InProcessBridge();
    setSimulationBridgeForTesting(bridge as unknown as SimulationBridge);
    await bridge.start({ presetId: 'eukaryote-generalist', templateId: 'sunlit-reef', zoneMode: 'special' });
    await useWorkbenchStore.getState().startNewWorld({
      presetId: 'eukaryote-generalist',
      templateId: 'sunlit-reef',
      zoneMode: 'special',
      worldName: '特殊区隔离测试'
    });

    const store = useWorkbenchStore.getState();
    expect(store.world?.settings.zoneMeta.zone).toBe('special');

    store.openPanel('brain');
    expect(useWorkbenchStore.getState().openPanels).toContain('brain');
    expect(useWorkbenchStore.getState().unlockedPanels).toContain('brain');

    store.closePanel('viewport');
    expect(useWorkbenchStore.getState().openPanels).toContain('viewport');

    store.setProfessionalMode(true);
    expect(useWorkbenchStore.getState().openPanels.length).toBe(24);
    expect(useWorkbenchStore.getState().openPanels).toContain('viewport');

    store.setProfessionalMode(false);
    expect(useWorkbenchStore.getState().openPanels).toEqual(['viewport', 'organisms', 'geneSummary']);
    expect(useWorkbenchStore.getState().professionalMode).toBe(false);

    // Special zone leaderboard submission refused without fetch call.
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockClear();
    await useWorkbenchStore.getState().submitLeaderboardScore('diversity');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useWorkbenchStore.getState().toasts.some((t) => t.tone === 'error' && t.message.includes('特殊'))).toBe(true);

    // Special zone market publish refused without fetch call.
    await useWorkbenchStore.getState().publishMarketListing('any_bp', 100);
    expect(fetchMock).not.toHaveBeenCalled();
  }, 30_000);

  it('云端上传请求携带准确 zone/declaredOrigin/sandboxModified/importedFromExternalCode 标记且 encodedSnapshot 可解码还原', async () => {
    const bridge = new InProcessBridge();
    setSimulationBridgeForTesting(bridge as unknown as SimulationBridge);
    useWorkbenchStore.setState({
      cloudUser: {
        id: 'u1',
        githubId: '123',
        username: 'bio-tester',
        avatarUrl: null,
        createdAt: new Date().toISOString()
      }
    });

    await useWorkbenchStore.getState().startNewWorld({
      presetId: 'eukaryote-generalist',
      templateId: 'sunlit-reef',
      zoneMode: 'normal'
    });

    // Apply sandbox tweak so sandboxModified = true -> quarantine flags must reflect it.
    await useWorkbenchStore.getState().applySandboxTweak('tweak_temperature', { temperatureBase: 40 });

    const captured: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
        captured.push({ url: String(url), body: parsedBody });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            saved: [],
            forcedZone: 'special',
            quarantined: true,
            reason: '沙盒修改世界进入特殊区'
          })
        } as Response;
      })
    );

    const zoneBeforeUpload = bridge.host.getWorld().settings.zoneMeta.zone;
    const res = await useWorkbenchStore.getState().uploadCloudSnapshot('manual', '隔离测试云端档', true);
    expect(res.quarantined).toBe(true);
    expect(res.forcedZone).toBe('special');

    const postCall = captured.find((c) => c.url.endsWith('/api/cloud/snapshots'));
    expect(postCall).toBeTruthy();
    const body = postCall!.body as Record<string, unknown>;
    expect(body.kind).toBe('manual');
    expect(body.zone).toBe(zoneBeforeUpload);
    expect(body.declaredOrigin).toBe(bridge.host.getWorld().settings.zoneMeta.origin);
    expect(body.sandboxModified).toBe(true);
    expect(typeof body.importedFromExternalCode).toBe('boolean');
    expect(typeof body.encodedSnapshot).toBe('string');
    expect(String(body.encodedSnapshot).startsWith('BIO')).toBe(true);

    const decodedWorld = await decodeBiocodeToWorld(String(body.encodedSnapshot));
    expect(decodedWorld.id).toBe(useWorkbenchStore.getState().world?.id);
    expect(decodedWorld.settings.zoneMeta.sandboxModified).toBe(true);

    // After server forcedZone=special, local world synced to special zone.
    expect(useWorkbenchStore.getState().world?.settings.zoneMeta.zone).toBe('special');

    // Manual save persisted locally.
    await useWorkbenchStore.getState().createManualSave('手动测试', false);
    const snaps = await listSnapshots();
    expect(snaps.some((m) => m.label === '手动测试')).toBe(true);
    const lastSession = await getLastSessionWorld();
    expect(lastSession).not.toBeNull();
  }, 30_000);
});
