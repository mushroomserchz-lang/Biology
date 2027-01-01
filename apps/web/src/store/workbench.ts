import { create } from 'zustand';
import { secureRandomFloat } from '@biology/shared';
import type {
  BicodeImportPreview,
  DockPanelId,
  LanguageCode,
  ModalKind,
  ToastTone,
  WorkbenchState,
  WorldSummaryStats
} from '../contracts';
import type {
  AuthUser,
  CloudSaveRequest,
  CloudSaveResponse,
  DslRuleGraph,
  EnvironmentSettings,
  GeneCardBlueprint,
  GeneCardCatalogEntry,
  LeaderboardEntry,
  MacroAdjustmentInput,
  Organism,
  RarityLevel,
  RetrievalCodeRecord,
  WorldRenderSnapshot,
  WorldState
} from '@biology/shared';
import { SimulationBridge } from '../engine/bridge';
import type { DemoWorldKind, WorldCommandPayload } from '../engine/protocol';
import { buildRenderSnapshot, computeWorldStatsSummary } from '../engine/renderSnapshot';
import {
  activateBranch,
  attachBranchFrom,
  deleteSnapshot,
  getActiveBranchId,
  getAllStoredSnapshots,
  getBranchNode,
  getKnownRetrievalCodes,
  getLastSessionWorld,
  getSnapshotState,
  getStoredSnapshot,
  listBranches,
  listSnapshots,
  loadUiSettings,
  localStore,
  saveKnownRetrievalCodes,
  saveSnapshot,
  saveUiSettings,
  setLastSessionWorld,
  togglePin,
  type BranchNode,
  type BranchSnapshotMeta
} from '../storage/localDb';
import {
  buildFullBackupPayloadFromArchive,
  dedupeById,
  getLocalArchive,
  importLocalArchive,
  mergeBlueprintLists,
  normalizeArchivePayload,
  type FullBackupPayload
} from '../storage/archive';
import {
  buildOrganismPayload,
  decodeBiocodeToWorld,
  downloadBiocodeFile,
  downloadBlobToFile,
  encodeBiocode,
  encodeBiocodeBytes,
  encodeFullBackupBiocode,
  encodeFullBackupBiocodeBytes,
  encodeOrganismBiocode,
  encodeWorldBiocode,
  previewBicodeImport as previewBiocodeImport,
  resolveBiocodePayload
} from '../api/biocode';
import { createDownloadBlob } from '@biology/shared';
import { ApiError, apiClient } from '../api/client';
import { DEFAULT_SHORTCUTS, resolveShortcutAction } from '../utils/shortcuts';
import { extractWorkerNotes, formatTraitDiffNotes } from '../utils/traitNotes';
import {
  ALL_DOCK_PANELS,
  CORE_OPEN_PANELS,
  INITIAL_UNLOCKED_PANELS,
  MODAL_UNLOCK_MAP,
  loadLocalPrefsSync,
  saveLocalPrefsSync,
  snapshotPrefsFromState,
  uniquePanels,
  unlocksFromWorld
} from './helpers';

type BridgeLike = SimulationBridge;

let externalBridge: BridgeLike | null = null;
let createdBridge: BridgeLike | null = null;

export function getSimulationBridge(): BridgeLike {
  if (externalBridge) return externalBridge;
  if (!createdBridge) createdBridge = new SimulationBridge();
  return createdBridge;
}

export function setSimulationBridgeForTesting(bridge: BridgeLike | null): void {
  externalBridge = bridge;
  if (!bridge && createdBridge) {
    try {
      createdBridge.terminate();
    } catch {
      // Ignore cleanup errors.
    }
    createdBridge = null;
  }
}

export function disposeWorkbenchRuntime(): void {
  if (autoSaveTimer) {
    clearInterval(autoSaveTimer);
    autoSaveTimer = null;
  }
  if (gachaRevealTimer) {
    clearTimeout(gachaRevealTimer);
    gachaRevealTimer = null;
  }
  if (prefsSaveTimer) {
    clearTimeout(prefsSaveTimer);
    prefsSaveTimer = null;
  }
  if (createdBridge) {
    createdBridge.terminate();
    createdBridge = null;
  }
}

let initPromise: Promise<void> | null = null;
let autoSaveTimer: ReturnType<typeof setInterval> | null = null;
let prefsSaveTimer: ReturnType<typeof setTimeout> | null = null;
let gachaRevealTimer: ReturnType<typeof setTimeout> | null = null;
let keyboardAttached = false;
let beforeUnloadAttached = false;
let toastSeq = 1;
let lastSessionPersistAt = 0;
let lastAutoSaveTick = -1;
let lastCloudAutoErrorAt = 0;
let lastOfflineToastAt = 0;
let lastRetrievedCodeCache = '';

export function getLastRetrievedCodeText(): string {
  return lastRetrievedCodeCache;
}

function errorMessage(err: unknown, fallback = '操作失败'): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err;
  return fallback;
}

function nowIso(): string {
  return new Date().toISOString();
}

function markExternalProvenance(world: WorldState): WorldState {
  const copy = structuredClone(world);
  const zm = copy.settings.zoneMeta;
  zm.externalImportCount = (zm.externalImportCount ?? 0) + 1;
  if (zm.origin === 'native') zm.origin = 'imported';
  return copy;
}

export const useWorkbenchStore = create<WorkbenchState>()((set, get) => {
  const wiredBridges = new WeakSet<object>();

  const getBridge = (): BridgeLike => {
    const bridge = getSimulationBridge();
    if (!wiredBridges.has(bridge as object)) {
      wiredBridges.add(bridge as object);
      const b = bridge as SimulationBridge;

      if (typeof b.onRenderSnapshot === 'function') {
        let lastRenderPush = 0;
        let pendingRender: WorldRenderSnapshot | null = null;
        let renderTimer: ReturnType<typeof setTimeout> | null = null;
        const applyRender = (snap: WorldRenderSnapshot) => {
          lastRenderPush = Date.now();
          set((s) => {
            const stats = computeStatsFromSnapshot(snap, s.world);
            return { renderSnapshot: snap, statsSummary: stats ?? s.statsSummary };
          });
        };
        b.onRenderSnapshot((snap) => {
          const now = Date.now();
          const wait = 95 - (now - lastRenderPush);
          if (wait <= 0 && !renderTimer) {
            applyRender(snap);
          } else {
            pendingRender = snap;
            if (!renderTimer) {
              renderTimer = setTimeout(() => {
                renderTimer = null;
                if (pendingRender) {
                  applyRender(pendingRender);
                  pendingRender = null;
                }
              }, Math.max(16, wait));
            }
          }
        });
      }

      if (typeof b.onStatePush === 'function') {
        b.onStatePush((world) => {
          set((s) => ({
            world,
            running: !world.paused,
            speed: world.speedMultiplier || s.speed,
            statsSummary: computeWorldStatsSummary(world),
            unlockedPanels: uniquePanels([...s.unlockedPanels, ...unlocksFromWorld(world)])
          }));
        });
      }

      b.onEvent((event) => {
        if (event.kind === 'milestones' && event.message) {
          const s = get();
          s.pushToast(`里程碑：${event.message}`, 'success');
          const unlocked: DockPanelId[] = ['codex', 'timeline'];
          if (/多细胞|分化|细胞团/i.test(event.message)) unlocked.push('phylogeny', 'macroEditor', 'bodyBlueprint', 'brain');
          set((cur) => ({ unlockedPanels: uniquePanels([...cur.unlockedPanels, ...unlocked]) }));
        } else if (event.kind === 'world-loaded' && event.message) {
          // Informational load notice already handled by initiating action; avoid duplicate toast spam.
        } else if (event.kind === 'error' && event.message) {
          get().pushToast(event.message, 'error');
        }
      });
    }
    return bridge;
  };

  const bridgeGetOrganism = async (organismId: string | null): Promise<Organism | null> => {
    if (!organismId) return null;
    const b = getBridge() as SimulationBridge;
    if (typeof b.getOrganism === 'function') {
      const org = await b.getOrganism(organismId);
      if (org) return org;
    }
    const world = await b.getState();
    return world.organisms.find((o) => o.id === organismId) ?? null;
  };

  const refreshLocalBranchState = async (): Promise<void> => {
    try {
      const [nodes, metas, activeBranchId] = await Promise.all([
        listBranches(),
        listSnapshots(),
        getActiveBranchId()
      ]);
      set({ branchNodes: nodes, localSnapshots: metas, activeBranchId });
    } catch (err) {
      get().pushToast(errorMessage(err, '读取本地分支存档失败'), 'warning');
    }
  };

  const persistPrefsDebounced = (): void => {
    const prefs = snapshotPrefsFromState(get());
    saveLocalPrefsSync(prefs);
    if (prefsSaveTimer) clearTimeout(prefsSaveTimer);
    prefsSaveTimer = setTimeout(() => {
      prefsSaveTimer = null;
      void saveUiSettings(prefs);
    }, 400);
  };

  const getFullWorldSafe = async (): Promise<WorldState | null> => {
    const bridge = getBridge() as unknown as { getFullState?: () => Promise<WorldState>; getState: () => Promise<WorldState> };
    if (typeof bridge.getFullState === 'function') return bridge.getFullState();
    return bridge.getState();
  };

  const maybePersistSessionWorld = (world: WorldState, force = false): void => {
    const now = Date.now();
    const bridge = getBridge() as SimulationBridge;
    if (typeof bridge.persistSessionInWorker === 'function') {
      if (!force && now - lastSessionPersistAt < 60_000) return;
      lastSessionPersistAt = now;
      void bridge.persistSessionInWorker().catch(() => undefined);
      return;
    }
    if (!force && now - lastSessionPersistAt < 5000) return;
    lastSessionPersistAt = now;
    void setLastSessionWorld(world).catch(() => undefined);
  };

  const saveWorldSnapshotForUi = async (
    label: string,
    pinned: boolean,
    isAuto: boolean,
    fallbackWorld: WorldState | null
  ) => {
    const bridge = getBridge() as SimulationBridge;
    if (typeof bridge.saveSnapshotInWorker === 'function') {
      const result = await bridge.saveSnapshotInWorker(label, pinned, isAuto);
      return result as unknown as Awaited<ReturnType<typeof saveSnapshot>>;
    }
    if (!fallbackWorld) throw new Error('当前没有可保存的世界');
    return saveSnapshot(fallbackWorld, label, pinned, { isAuto });
  };

  const refreshWorldInternal = async (): Promise<void> => {
    const b = getBridge();
    const world = await b.getState();
    const snap = await b.getRenderSnapshot().catch(() => buildRenderSnapshot(world));
    const selectedId = get().selectedOrganismId;
    const selectedOrganism = selectedId
      ? await bridgeGetOrganism(selectedId)
      : world.selectedOrganismId
        ? await bridgeGetOrganism(world.selectedOrganismId)
        : null;

    const effectiveSelectedId = selectedOrganism?.id ?? null;
    set((s) => ({
      world,
      renderSnapshot: snap,
      selectedOrganism,
      selectedOrganismId: effectiveSelectedId,
      running: !world.paused,
      speed: world.speedMultiplier || s.speed,
      statsSummary: computeWorldStatsSummary(world),
      unlockedPanels: uniquePanels([...s.unlockedPanels, ...unlocksFromWorld(world)])
    }));
    maybePersistSessionWorld(world);
  };

  const runCommandAndRefresh = async (
    type: WorldCommandPayload['type'],
    payload: WorldCommandPayload,
    options?: { successMessage?: string; errorPrefix?: string }
  ): Promise<unknown> => {
    try {
      const bridge = getBridge();
      const result = await bridge.execute(type as never, payload as never);
      await refreshWorldInternal();
      if (options?.successMessage) get().pushToast(options.successMessage, 'success');
      return result;
    } catch (err) {
      const msg = `${options?.errorPrefix ?? '操作失败'}：${errorMessage(err)}`;
      get().pushToast(msg, 'error');
      throw new Error(msg);
    }
  };

  const pushSystemErrorToastThrottled = (message: string): void => {
    const now = Date.now();
    if (now - lastOfflineToastAt < 30_000) return;
    lastOfflineToastAt = now;
    get().pushToast(message, 'warning');
  };

  const startAutoSaveTimersOnce = (): void => {
    if (autoSaveTimer || typeof setInterval === 'undefined') return;
    autoSaveTimer = setInterval(() => {
      const s = get();
      const world = s.world;
      if (!world || initializingInProgress(s) || world.paused) return;
      if (world.tick === lastAutoSaveTick) return;
      lastAutoSaveTick = world.tick;

      void (async () => {
        try {
          await saveWorldSnapshotForUi('自动存档', false, true, world);
          maybePersistSessionWorld(world, true);
          await refreshLocalBranchState();
        } catch (err) {
          s.pushToast(errorMessage(err, '自动本地存档失败'), 'warning');
        }

        if (get().cloudUser) {
          try {
            await get().uploadCloudSnapshot('auto');
          } catch (err) {
            const now = Date.now();
            if (now - lastCloudAutoErrorAt > 10 * 60_000) {
              lastCloudAutoErrorAt = now;
              get().pushToast(`云端自动同步暂未完成：${errorMessage(err)}（本地存档已正常保存）`, 'warning');
            }
          }
        }
      })();
    }, 90_000);
  };

  const attachBrowserListenersOnce = (): void => {
    if (typeof window === 'undefined') return;
    if (!keyboardAttached) {
      keyboardAttached = true;
      window.addEventListener('keydown', (event) => {
        const action = resolveShortcutAction(event, get().shortcuts);
        if (!action) return;
        switch (action) {
          case 'pause':
            event.preventDefault();
            void get().setPaused(get().running);
            break;
          case 'save':
            event.preventDefault();
            void get().createManualSave('快捷键手动存档');
            break;
          case 'geneEditor':
            get().togglePanel('cards');
            break;
          case 'baseEditor':
            get().togglePanel('baseEditor');
            break;
          case 'branchTree':
            get().setBranchTreeVisible(!get().branchTreeVisible);
            break;
          case 'gacha':
            get().setActiveModal('gacha');
            break;
          case 'professional':
            get().setProfessionalMode(!get().professionalMode);
            break;
          case 'escapeClose':
            if (get().activeModal) get().setActiveModal(null);
            else if (get().branchTreeVisible) get().setBranchTreeVisible(false);
            break;
          default:
            break;
        }
      });
    }
    if (!beforeUnloadAttached) {
      beforeUnloadAttached = true;
      window.addEventListener('beforeunload', () => {
        const world = get().world;
        if (world) void setLastSessionWorld(world).catch(() => undefined);
      });
    }
  };

  const loadRetrievalCodesMerged = async (): Promise<RetrievalCodeRecord[]> => {
    const localKnown = await getKnownRetrievalCodes().catch(() => [] as RetrievalCodeRecord[]);
    let serverRecords: RetrievalCodeRecord[] = [];
    try {
      const raw = await apiClient.listRetrievalCodes();
      if (Array.isArray(raw)) serverRecords = raw as RetrievalCodeRecord[];
      else if (raw && typeof raw === 'object') {
        const obj = raw as Record<string, unknown>;
        for (const key of ['codes', 'records', 'items', 'retrievalCodes']) {
          if (Array.isArray(obj[key])) {
            serverRecords = obj[key] as RetrievalCodeRecord[];
            break;
          }
        }
      }
    } catch {
      // Listing endpoint may be optional; local known list still works.
    }
    const map = new Map<string, RetrievalCodeRecord>();
    for (const r of localKnown) if (r && r.id) map.set(r.id, r);
    for (const r of serverRecords) if (r && r.id) map.set(r.id, r);
    const merged = [...map.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    await saveKnownRetrievalCodes(merged).catch(() => undefined);
    return merged;
  };

  const findBlueprintByIdOrName = (blueprintId: string): GeneCardBlueprint | null => {
    const s = get();
    const world = s.world;
    if (world) {
      const byCatalog = world.geneCatalog?.[blueprintId]?.blueprint;
      if (byCatalog) return byCatalog;
      const byCustom = world.customGeneCards?.[blueprintId];
      if (byCustom) return byCustom;
      const catalogMatch = Object.values(world.geneCatalog ?? {}).find(
        (entry) => entry.blueprint.id === blueprintId || entry.blueprint.name === blueprintId
      );
      if (catalogMatch) return catalogMatch.blueprint;
      const customMatch = Object.values(world.customGeneCards ?? {}).find(
        (bp) => bp.id === blueprintId || bp.name === blueprintId
      );
      if (customMatch) return customMatch;
    }
    const listingMatch = s.marketListings.find((l) => l.blueprint.id === blueprintId || l.blueprint.name === blueprintId);
    return listingMatch?.blueprint ?? null;
  };

  const applyFullBackupPayloadToLiveMeta = async (payload: FullBackupPayload): Promise<unknown> => {
    const normalized = normalizeArchivePayload(payload);
    const mergedBlueprints = mergeBlueprintLists(normalized.customGeneCards, []);
    return getBridge().execute('merge-backup-meta', {
      type: 'merge-backup-meta',
      customGeneCards: mergedBlueprints,
      savedPresets: normalized.savedPresets,
      milestones: normalized.milestones
    });
  };

  return {
    world: null,
    renderSnapshot: null,
    selectedOrganism: null,
    selectedOrganismId: null,
    running: true,
    speed: 1,
    initializing: true,
    openPanels: [...CORE_OPEN_PANELS],
    unlockedPanels: [...INITIAL_UNLOCKED_PANELS],
    professionalMode: false,
    activeModal: null,
    toasts: [],
    locale: 'zh',
    reducedMotion: false,
    uiScale: 1,
    colorMode: 'bioluminescent',
    shortcuts: { ...DEFAULT_SHORTCUTS },
    cloudUser: null,
    oauthConfigured: false,
    authBusy: false,
    cloudSaves: [],
    cloudBusy: false,
    branchNodes: [],
    activeBranchId: null,
    localSnapshots: [],
    branchTreeVisible: false,
    marketListings: [],
    marketCurrency: 0,
    leaderboardEntries: [],
    retrievalCodes: [],
    lastDraws: [],
    gachaRevealing: false,
    statsSummary: null,

    initialize: async () => {
      if (initPromise) return initPromise;
      initPromise = (async () => {
        set({ initializing: true });
        try {
          const localPrefs = loadLocalPrefsSync();
          const kvPrefs = await loadUiSettings<Record<string, unknown>>().catch(() => null);

          const locale = (localPrefs.locale ?? (kvPrefs?.locale as LanguageCode | undefined) ?? 'zh') as LanguageCode;
          const reducedMotion = localPrefs.reducedMotion ?? (kvPrefs?.reducedMotion as boolean | undefined) ?? false;
          const uiScaleRaw = localPrefs.uiScale ?? (kvPrefs?.uiScale as number | undefined) ?? 1;
          const uiScale = Number.isFinite(uiScaleRaw) ? Math.max(0.8, Math.min(1.5, uiScaleRaw)) : 1;
          const colorMode = localPrefs.colorMode ?? ((kvPrefs?.colorMode as 'bioluminescent' | 'high-contrast' | undefined) ?? 'bioluminescent');
          const kvShortcuts = (kvPrefs?.shortcuts as Record<string, string> | undefined) ?? {};
          const shortcuts = { ...DEFAULT_SHORTCUTS, ...kvShortcuts, ...(localPrefs.shortcuts ?? {}) };
          const savedUnlocked = (localPrefs.unlockedPanels as DockPanelId[] | undefined) ?? [];
          const unlockedPanels = uniquePanels([...INITIAL_UNLOCKED_PANELS, ...savedUnlocked]);
          const professionalMode = Boolean(localPrefs.professionalMode);
          const openPanels = professionalMode
            ? [...ALL_DOCK_PANELS]
            : uniquePanels([...(localPrefs.openPanels ?? CORE_OPEN_PANELS), 'viewport']);
          const fixedOpenPanels = (openPanels.includes('viewport') ? openPanels : (['viewport', ...openPanels] as DockPanelId[])).filter((id) =>
            ALL_DOCK_PANELS.includes(id)
          );

          set({
            locale: locale === 'en' ? 'en' : 'zh',
            reducedMotion: Boolean(reducedMotion),
            uiScale,
            colorMode: colorMode === 'high-contrast' ? 'high-contrast' : 'bioluminescent',
            shortcuts,
            unlockedPanels,
            openPanels: fixedOpenPanels,
            professionalMode
          });

          // 1. Restore UI branches & last session snapshot from IndexedDB early.
          await refreshLocalBranchState();

          // 2. Auth session (offline-tolerant).
          await get().refreshAuth();

          // Handle OAuth redirect query ?login=success.
          if (typeof window !== 'undefined') {
            try {
              const url = new URL(window.location.href);
              if (url.searchParams.get('login') === 'success') {
                await get().refreshAuth();
                get().pushToast('GitHub 登录成功，云端存档与市场功能已解锁', 'success');
                url.searchParams.delete('login');
                if (window.history?.replaceState) {
                  window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
                }
              }
            } catch {
              // Ignore URL cleanup in non-standard environments.
            }
          }

          // 3. Restore simulation world in Worker.
          const b = getBridge();
          let restoredWorld: WorldState | null = null;
          try {
            restoredWorld = await getLastSessionWorld();
          } catch {
            restoredWorld = null;
          }

          if (restoredWorld) {
            try {
              await b.loadWorld(restoredWorld);
              await refreshWorldInternal();
            } catch (err) {
              get().pushToast(`恢复上次本地世界失败，将创建新世界：${errorMessage(err)}`, 'warning');
              restoredWorld = null;
            }
          }

          if (!restoredWorld || !get().world) {
            await get().startNewWorld({
              presetId: 'eukaryote-generalist',
              templateId: 'sunlit-reef',
              zoneMode: 'normal'
            });
          } else {
            set({ initializing: false });
          }

          // 4. Public market & leaderboard data are loaded opportunistically; user-only data only when logged in.
          void get().loadMarket().catch(() => undefined);
          void get().loadLeaderboard('diversity').catch(() => undefined);
          if (get().cloudUser) {
            void loadRetrievalCodesMerged()
              .then((records) => set({ retrievalCodes: records }))
              .catch(() => undefined);
          }

          attachBrowserListenersOnce();
          startAutoSaveTimersOnce();
        } catch (err) {
          get().pushToast(`初始化失败：${errorMessage(err)}`, 'error');
          set({ initializing: false });
        }
      })().finally(() => {
        initPromise = null;
      });
      return initPromise;
    },

    startNewWorld: async (options) => {
      try {
        const previousWorld = get().world;
        if (previousWorld) {
          await saveWorldSnapshotForUi('创建新世界前自动保存', false, true, previousWorld).catch(() => undefined);
        }
        const b = getBridge();
        const world = await b.start(options);
        lastAutoSaveTick = world.tick ?? -1;
        set({
          world,
          selectedOrganism: null,
          selectedOrganismId: null,
          running: !world.paused,
          speed: world.speedMultiplier || 1,
          lastDraws: [],
          gachaRevealing: false,
          statsSummary: computeWorldStatsSummary(world),
          renderSnapshot: buildRenderSnapshot(world),
          initializing: false,
          unlockedPanels: uniquePanels([
            ...get().unlockedPanels,
            ...(options.zoneMode === 'special' ? (['environment', 'disasters', 'incubator'] as DockPanelId[]) : [])
          ])
        });
        await b.getRenderSnapshot()
          .then((snap) => set({ renderSnapshot: snap }))
          .catch(() => undefined);

        await saveWorldSnapshotForUi(options.worldName || world.name || '新世界起点', true, false, world);
        maybePersistSessionWorld(world, true);
        await refreshLocalBranchState();
        get().pushToast(
          options.zoneMode === 'special'
            ? `已在特殊实验区创建世界「${world.name}」（特殊区与沙盒修改不会进入普通排行榜/市场）`
            : `已创建新世界「${world.name}」，演化开始`,
          'success'
        );
      } catch (err) {
        set({ initializing: false });
        get().pushToast(`创建世界失败：${errorMessage(err)}`, 'error');
      }
    },

    loadDemoWorld: async (kind) => {
      try {
        const prev = get().world;
        if (prev) await saveWorldSnapshotForUi('载入演示前自动保存', false, true, prev).catch(() => undefined);
        const b = getBridge() as SimulationBridge;
        if (typeof b.loadDemoWorld !== 'function') throw new Error('当前模拟桥接不支持演示世界');
        const world = await b.loadDemoWorld(kind as DemoWorldKind);
        const labels: Record<string, string> = {
          differentiation: '细胞分化与多细胞起源演示',
          'crisis-multicellular': '多细胞危机与癌症选择演示',
          hypermutation: '高突变率与适应性演化演示'
        };
        set({
          world,
          running: !world.paused,
          speed: world.speedMultiplier || 1,
          selectedOrganism: null,
          selectedOrganismId: null,
          statsSummary: computeWorldStatsSummary(world),
          renderSnapshot: buildRenderSnapshot(world),
          unlockedPanels: uniquePanels([
            ...get().unlockedPanels,
            ...(['phylogeny', 'macroEditor', 'bodyBlueprint', 'brain', 'epigenetics', 'incubator'] as DockPanelId[])
          ])
        });
        await refreshWorldInternal();
        await saveWorldSnapshotForUi(labels[kind] ?? '演示世界', true, false, world);
        maybePersistSessionWorld(world, true);
        await refreshLocalBranchState();
        get().pushToast(`已载入演示场景：${labels[kind] ?? kind}`, 'success');
      } catch (err) {
        get().pushToast(`载入演示世界失败：${errorMessage(err)}`, 'error');
      }
    },

    setPaused: async (paused) => {
      try {
        await getBridge().pause(paused);
        set((s) => ({
          running: !paused,
          world: s.world ? { ...s.world, paused } : s.world,
          renderSnapshot: s.renderSnapshot ? { ...s.renderSnapshot, paused } : s.renderSnapshot
        }));
      } catch (err) {
        get().pushToast(`切换暂停状态失败：${errorMessage(err)}`, 'error');
      }
    },

    setSpeed: async (speed) => {
      const clamped = Math.max(0.05, Math.min(100, Number.isFinite(speed) ? speed : 1));
      try {
        await getBridge().setSpeed(clamped);
        set((s) => ({
          speed: clamped,
          world: s.world ? { ...s.world, speedMultiplier: clamped } : s.world,
          renderSnapshot: s.renderSnapshot ? { ...s.renderSnapshot, speedMultiplier: clamped } : s.renderSnapshot
        }));
      } catch (err) {
        get().pushToast(`调整演化速度失败：${errorMessage(err)}`, 'error');
      }
    },

    stepTicks: async (ticks) => {
      try {
        const count = Math.max(1, Math.min(100_000, Math.floor(ticks)));
        await getBridge().stepTicks(count);
        await refreshWorldInternal();
      } catch (err) {
        get().pushToast(`步进模拟失败：${errorMessage(err)}`, 'error');
      }
    },

    advanceGenerations: async (generations) => {
      try {
        const count = Math.max(1, Math.min(500, Math.floor(generations)));
        get().pushToast(`正在快进 ${count} 代演化（模拟在后台 Worker 中运行，界面可继续操作）…`, 'info');
        const res = await getBridge().advanceGenerations(count);
        await refreshWorldInternal();
        get().pushToast(res.summary || `已完成 ${res.completedGenerations} 代快进`, 'success');
      } catch (err) {
        get().pushToast(`快进代数失败：${errorMessage(err)}`, 'error');
      }
    },

    refreshWorld: async () => {
      try {
        await refreshWorldInternal();
      } catch (err) {
        get().pushToast(`刷新世界状态失败：${errorMessage(err)}`, 'warning');
      }
    },

    selectOrganism: async (id) => {
      set((s) => ({
        selectedOrganismId: id,
        selectedOrganism: id && s.selectedOrganism?.id === id ? s.selectedOrganism : null,
        unlockedPanels: id
          ? uniquePanels([...s.unlockedPanels, 'baseEditor', 'macroEditor', 'brain', 'bodyBlueprint', 'epigenetics'])
          : s.unlockedPanels
      }));
      if (!id) {
        set({ selectedOrganism: null });
        return;
      }

      const localMatch = get().world?.organisms.find((o) => o.id === id) ?? null;
      if (localMatch && !get().selectedOrganism) set({ selectedOrganism: localMatch });

      try {
        const b = getBridge();
        // Inform worker selection state best-effort (does not block detail fetch).
        void b.execute('select-organism', { type: 'select-organism', id }).catch(() => undefined);
        const org = await bridgeGetOrganism(id);
        if (get().selectedOrganismId === id) set({ selectedOrganism: org });
      } catch {
        if (localMatch && get().selectedOrganismId === id) set({ selectedOrganism: localMatch });
      }
    },

    applyBaseEdit: async (edit) => {
      const beforeTraits = get().selectedOrganism?.expression?.traits?.values ?? null;
      try {
        const targetId = get().selectedOrganismId ?? undefined;
        const result = await getBridge().execute('base-edit', {
          type: 'base-edit',
          edit,
          ...(targetId ? { organismId: targetId } : {})
        });
        await refreshWorldInternal();
        const afterTraits = get().selectedOrganism?.expression?.traits?.values ?? null;
        const workerNotes = extractWorkerNotes(result);
        const notes = formatTraitDiffNotes(beforeTraits, afterTraits, workerNotes);
        const finalNotes = notes.length ? notes : ['碱基编辑已写入染色体，当前表型表达暂未出现明显偏移'];
        get().pushToast(finalNotes[0] ?? '碱基编辑完成', 'success');
        set((s) => ({ unlockedPanels: uniquePanels([...s.unlockedPanels, 'baseEditor', 'geneSummary', 'macroEditor']) }));
        return finalNotes;
      } catch (err) {
        get().pushToast(`碱基编辑失败：${errorMessage(err)}`, 'error');
        return [];
      }
    },

    applyMacroAdjustment: async (input) => {
      const beforeTraits = get().selectedOrganism?.expression?.traits?.values ?? null;
      try {
        const targetId = get().selectedOrganismId ?? undefined;
        const result = await getBridge().execute('macro-adjust', {
          type: 'macro-adjust',
          input: input as MacroAdjustmentInput,
          ...(targetId ? { organismId: targetId } : {})
        });
        await refreshWorldInternal();
        const afterTraits = get().selectedOrganism?.expression?.traits?.values ?? null;
        const notes = formatTraitDiffNotes(beforeTraits, afterTraits, extractWorkerNotes(result), { maxNotes: 4 });
        get().pushToast(notes.slice(0, 3).join('；') || '宏观性状调节已应用到基因组表达', 'success');
      } catch (err) {
        get().pushToast(`宏观性状调整失败：${errorMessage(err)}`, 'error');
      }
    },

    applyEpigenetic: async (chromosomeId, position, methylation, activation) => {
      try {
        await runCommandAndRefresh(
          'epigenetic',
          { type: 'epigenetic', chromosomeId, position, methylation, activation },
          { successMessage: '表观遗传修饰标记已更新' }
        );
        set((s) => ({ unlockedPanels: uniquePanels([...s.unlockedPanels, 'epigenetics']) }));
      } catch {
        // Toast already emitted by helper.
      }
    },

    tuneSynapse: async (layer, index, delta) => {
      const targetId = get().selectedOrganismId ?? undefined;
      try {
        await runCommandAndRefresh(
          'tune-synapse',
          { type: 'tune-synapse', layer, index, delta, ...(targetId ? { organismId: targetId } : {}) },
          { successMessage: '突触连接权重已直接微调' }
        );
        const refreshed = get().selectedOrganism;
        if (refreshed) set({ selectedOrganism: { ...refreshed } });
      } catch {
        // Toast already emitted by helper.
      }
    },

    trainBrain: async (rewardSignal, episodes = 10) => {
      const targetId = get().selectedOrganismId ?? undefined;
      try {
        await runCommandAndRefresh(
          'brain-train',
          { type: 'brain-train', rewardSignal, episodes, ...(targetId ? { organismId: targetId } : {}) },
          { successMessage: `已完成 ${Math.round(episodes)} 轮奖励塑形训练` }
        );
      } catch {
        // Toast already emitted by helper.
      }
    },

    injectGeneCard: async (blueprintId, targetIds, chromosomeId) => {
      const world = get().world;
      if (!world) {
        get().pushToast('世界尚未载入，无法注入基因卡', 'warning');
        return;
      }
      const blueprint = findBlueprintByIdOrName(blueprintId);
      if (!blueprint) {
        get().pushToast(`未找到蓝图「${blueprintId}」：请先解锁、抽卡或从市场购入后再注入`, 'error');
        return;
      }
      if (blueprint.originZone === 'special' && world.settings.zoneMeta.zone !== 'special') {
        get().pushToast('特殊区来源（originZone=special）的基因卡不能注入普通区世界，请先切换至特殊实验区', 'error');
        return;
      }
      try {
        await getBridge().execute('inject-card', {
          type: 'inject-card',
          blueprint,
          targetIds,
          ...(chromosomeId ? { chromosomeId } : {})
        });
        await refreshWorldInternal();
        set((s) => ({ unlockedPanels: uniquePanels([...s.unlockedPanels, 'cards', 'geneWorkshop']) }));
        get().pushToast(`基因卡「${blueprint.name}」已注入目标基因组`, 'success');
      } catch (err) {
        get().pushToast(`基因卡注入失败：${errorMessage(err)}`, 'error');
      }
    },

    drawGacha: async (options) => {
      try {
        const out = await getBridge().execute('draw-gacha', {
          type: 'draw-gacha',
          options: {
            count: options.count === 10 ? 10 : 1,
            pool: options.pool || 'standard',
            ...(options.useRareCurrency !== undefined ? { useRareCurrency: options.useRareCurrency } : {}),
            ...(options.targetedTrait ? { targetedKind: options.targetedTrait, targetedTrait: options.targetedTrait } : {})
          }
        });

        const rawList: unknown[] = Array.isArray(out)
          ? out
          : out && typeof out === 'object' && Array.isArray((out as Record<string, unknown>).draws)
            ? ((out as Record<string, unknown>).draws as unknown[])
            : out && typeof out === 'object' && Array.isArray((out as Record<string, unknown>).results)
              ? ((out as Record<string, unknown>).results as unknown[])
              : [];

        const draws: WorkbenchState['lastDraws'] = [];
        for (const item of rawList) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const bp = (rec.blueprint && typeof rec.blueprint === 'object' ? rec.blueprint : rec) as GeneCardBlueprint;
          if (!bp || !bp.id || !bp.dnaSegment) continue;
          draws.push({
            rarity: ((rec.rarity as RarityLevel | undefined) ?? bp.rarity ?? 'common') as RarityLevel,
            blueprint: bp,
            isNewUnlock: Boolean(rec.isNewUnlock ?? rec.isNew ?? false)
          });
        }

        if (draws.length === 0) {
          await refreshWorldInternal();
          get().pushToast('本次抽卡未获得基因卡：演化能量或定向货币不足，请继续演化积累资源', 'warning');
          return;
        }

        set((s) => ({
          lastDraws: draws,
          gachaRevealing: true,
          unlockedPanels: uniquePanels([...s.unlockedPanels, 'cards', 'gacha'])
        }));
        if (gachaRevealTimer) clearTimeout(gachaRevealTimer);
        gachaRevealTimer = setTimeout(() => {
          gachaRevealTimer = null;
          set({ gachaRevealing: false });
        }, get().reducedMotion ? 300 : 1800);

        await refreshWorldInternal();
        // Preserve reveal cards in case refresh ran after state set.
        set({ lastDraws: draws });
        get().pushToast(`抽取完成：获得 ${draws.length} 张基因卡（新解锁 ${draws.filter((d) => d.isNewUnlock).length} 张）`, 'success');
      } catch (err) {
        get().pushToast(`抽卡失败：${errorMessage(err)}`, 'error');
      }
    },

    finalizeCustomGeneGraph: async (graph, targetIds) => {
      try {
        await runCommandAndRefresh(
          'finalize-custom-gene',
          { type: 'finalize-custom-gene', graph, targetIds },
          { successMessage: '自定义基因回路已编译并注入目标基因组' }
        );
        set((s) => ({ unlockedPanels: uniquePanels([...s.unlockedPanels, 'geneWorkshop', 'cards']) }));
      } catch {
        // Toast handled.
      }
    },

    runCustomPhysicsRule: async (graph, targetIds) => {
      try {
        await runCommandAndRefresh(
          'custom-physics',
          { type: 'custom-physics', graph, ...(targetIds ? { targetIds } : {}) },
          { successMessage: '自定义规则图已执行' }
        );
      } catch {
        // Toast handled.
      }
    },

    mateOrganisms: async (parentAId, parentBId, artificial = true) => {
      try {
        await runCommandAndRefresh(
          'mate',
          { type: 'mate', parentAId, parentBId, artificial: artificial ?? true },
          { successMessage: artificial === false ? '自然交配过程已触发' : '人工授精配对已完成' }
        );
        set((s) => ({ unlockedPanels: uniquePanels([...s.unlockedPanels, 'incubator']) }));
      } catch {
        // Toast handled.
      }
    },

    collectGamete: async (organismId) => {
      try {
        await runCommandAndRefresh(
          'collect-gamete',
          { type: 'collect-gamete', organismId },
          { successMessage: '配子样本已采集至配子库' }
        );
        set((s) => ({ unlockedPanels: uniquePanels([...s.unlockedPanels, 'incubator']) }));
      } catch {
        // Toast handled.
      }
    },

    fertilizeFromBank: async (spermId, ovumId) => {
      try {
        await runCommandAndRefresh(
          'fertilize-bank',
          { type: 'fertilize-bank', spermId, ovumId, eggId: ovumId },
          { successMessage: '体外受精已完成，新个体已加入生态缸' }
        );
      } catch {
        // Toast handled.
      }
    },

    startEmbryoCulture: async (parentAId, parentBId, label) => {
      try {
        await runCommandAndRefresh(
          'embryo-culture',
          { type: 'embryo-culture', parentAId, parentBId, label },
          { successMessage: `胚胎培养「${label}」已启动` }
        );
        set((s) => ({ unlockedPanels: uniquePanels([...s.unlockedPanels, 'incubator']) }));
      } catch {
        // Toast handled.
      }
    },

    cloneOrganism: async (organismId) => {
      try {
        await runCommandAndRefresh(
          'clone',
          { type: 'clone', organismId },
          { successMessage: '克隆体已生成并放入当前世界' }
        );
      } catch {
        // Toast handled.
      }
    },

    triggerDisaster: async (kind) => {
      try {
        await runCommandAndRefresh(
          'disaster',
          { type: 'disaster', kind },
          { successMessage: `已触发环境灾变「${kind}」，观察种群适应与灭绝过程` }
        );
        set((s) => ({ unlockedPanels: uniquePanels([...s.unlockedPanels, 'disasters', 'environment']) }));
      } catch {
        // Toast handled.
      }
    },

    applySandboxTweak: async (kind, payload) => {
      try {
        await runCommandAndRefresh(
          'sandbox-tweak',
          { type: 'sandbox-tweak', kind, payload }
        );
        await getBridge().execute('mark-provenance', {
          type: 'mark-provenance',
          sandboxModified: true,
          origin: 'sandbox'
        });
        await refreshWorldInternal();
        set((s) => ({ unlockedPanels: uniquePanels([...s.unlockedPanels, 'disasters', 'environment']) }));
        get().pushToast('沙盒干预已生效：世界已标记为沙盒修改，云端同步或排行榜提交时将进入特殊区隔离', 'warning');
      } catch (err) {
        get().pushToast(`沙盒干预失败：${errorMessage(err)}`, 'error');
      }
    },

    updateEnvironment: async (patch) => {
      try {
        await runCommandAndRefresh(
          'environment',
          { type: 'environment', patch },
          { successMessage: '环境参数已更新' }
        );
      } catch {
        // Toast handled.
      }
    },

    saveCustomPreset: async (name, description, organismId) => {
      if (!name.trim()) {
        get().pushToast('请为预设填写名称', 'warning');
        return;
      }
      try {
        await runCommandAndRefresh(
          'save-preset',
          { type: 'save-preset', name: name.trim(), description: description || '', ...(organismId ? { organismId } : {}) }
        );
        set((s) => ({ unlockedPanels: uniquePanels([...s.unlockedPanels, 'presets']) }));
      } catch {
        // Toast handled.
      }
    },

    spawnPresetOrganism: async (presetId) => {
      try {
        await runCommandAndRefresh(
          'spawn-preset',
          { type: 'spawn-preset', presetId },
          { successMessage: '已从预设蓝图孵化新个体' }
        );
      } catch {
        // Toast handled.
      }
    },

    spawnImportedOrganism: async (organism) => {
      try {
        await getBridge().execute('spawn-imported-organism', { type: 'spawn-imported-organism', organism });
        await getBridge().execute('mark-provenance', {
          type: 'mark-provenance',
          externalImportIncrement: 0,
          origin: 'imported'
        });
        await refreshWorldInternal();
        set((s) => ({ unlockedPanels: uniquePanels([...s.unlockedPanels, 'biocode', 'codex']) }));
        get().pushToast(`已将「${organism.name}」放入当前世界（已记录外部导入标记，云端上传会自动隔离审查）`, 'success');
      } catch (err) {
        get().pushToast(`放入导入生物失败：${errorMessage(err)}`, 'error');
      }
    },

    togglePanel: (id) => {
      set((s) => {
        if (s.openPanels.includes(id)) {
          if (id === 'viewport') return { unlockedPanels: uniquePanels([...s.unlockedPanels, id]) };
          return { openPanels: s.openPanels.filter((p) => p !== id) };
        }
        return {
          openPanels: uniquePanels([...s.openPanels, id]),
          unlockedPanels: uniquePanels([...s.unlockedPanels, id])
        };
      });
      persistPrefsDebounced();
    },

    openPanel: (id) => {
      set((s) => ({
        openPanels: s.openPanels.includes(id) ? s.openPanels : [...s.openPanels, id],
        unlockedPanels: s.unlockedPanels.includes(id) ? s.unlockedPanels : [...s.unlockedPanels, id]
      }));
      persistPrefsDebounced();
    },

    closePanel: (id) => {
      if (id === 'viewport') return; // Keep main 3D viewport anchored.
      set((s) => ({ openPanels: s.openPanels.filter((p) => p !== id) }));
      persistPrefsDebounced();
    },

    setProfessionalMode: (enabled) => {
      set((s) => {
        if (enabled) {
          return {
            professionalMode: true,
            openPanels: uniquePanels([...ALL_DOCK_PANELS]),
            unlockedPanels: uniquePanels([...s.unlockedPanels, ...ALL_DOCK_PANELS])
          };
        }
        return {
          professionalMode: false,
          openPanels: [...CORE_OPEN_PANELS]
        };
      });
      persistPrefsDebounced();
    },

    setActiveModal: (modal) => {
      const unlocks = modal ? (MODAL_UNLOCK_MAP[modal] ?? []) : [];
      set((s) => ({
        activeModal: modal,
        unlockedPanels: unlocks.length ? uniquePanels([...s.unlockedPanels, ...unlocks]) : s.unlockedPanels
      }));
      if (modal === 'market') void get().loadMarket();
      if (modal === 'leaderboard') void get().loadLeaderboard();
      if (modal === 'cloud' && get().cloudUser) void get().loadCloudList();
      persistPrefsDebounced();
    },

    pushToast: (message, tone: ToastTone = 'info') => {
      const id = toastSeq++;
      set((s) => ({ toasts: [...s.toasts.slice(-5), { id, message: String(message), tone }] }));
      if (typeof setTimeout !== 'undefined') {
        setTimeout(() => {
          try {
            get().dismissToast(id);
          } catch {
            // Ignore timer after teardown.
          }
        }, 5000);
      }
    },

    dismissToast: (id) => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    },

    setLocale: (locale: LanguageCode) => {
      set({ locale });
      persistPrefsDebounced();
    },

    setReducedMotion: (enabled) => {
      set({ reducedMotion: enabled });
      persistPrefsDebounced();
    },

    setUiScale: (scale) => {
      const clamped = Number.isFinite(scale) ? Math.max(0.8, Math.min(1.5, scale)) : 1;
      set({ uiScale: clamped });
      persistPrefsDebounced();
    },

    setColorMode: (mode) => {
      set({ colorMode: mode });
      persistPrefsDebounced();
    },

    setShortcut: (action, key) => {
      set((s) => ({ shortcuts: { ...s.shortcuts, [action]: key } }));
      persistPrefsDebounced();
    },

    setBranchTreeVisible: (visible) => {
      set({ branchTreeVisible: visible });
    },

    createManualSave: async (label, alsoCloud = false) => {
      try {
        const fallbackWorld = get().world;
        const generation = fallbackWorld?.generationIndex ?? 0;
        if (!fallbackWorld && !(getBridge() as SimulationBridge).saveSnapshotInWorker) {
          get().pushToast('当前没有可保存的世界', 'warning');
          return;
        }
        const finalLabel = label.trim() || `手动存档 第 ${generation} 代`;
        await saveWorldSnapshotForUi(finalLabel, false, false, fallbackWorld);
        maybePersistSessionWorld(fallbackWorld ?? (await getBridge().getState()), true);
        await refreshLocalBranchState();
        get().pushToast(`本地存档「${finalLabel}」已保存`, 'success');

        if (alsoCloud) {
          if (!get().cloudUser) {
            get().pushToast('未登录 GitHub 账号，已仅保存到本地；登录后可在云端面板上传', 'warning');
          } else {
            await get().uploadCloudSnapshot('manual', finalLabel, true).catch(() => undefined);
          }
        }
      } catch (err) {
        get().pushToast(errorMessage(err, '保存本地存档失败'), 'error');
      }
    },

    rollbackToSnapshot: async (snapshotId) => {
      try {
        const stored = await getStoredSnapshot(snapshotId);
        if (!stored) {
          get().pushToast('未找到该本地存档，可能已被删除', 'error');
          return;
        }
        const currentWorld = get().world;
        if (currentWorld) {
          await saveWorldSnapshotForUi('回滚前当前进度自动保存', false, true, currentWorld).catch(() => undefined);
        }
        const loadedWorld = structuredClone(stored.state);
        const b = getBridge();
        await b.loadWorld(loadedWorld);
        const newNode = await attachBranchFrom(snapshotId, loadedWorld, '重演分支');
        lastAutoSaveTick = loadedWorld.tick ?? -1;
        await refreshWorldInternal();
        maybePersistSessionWorld(get().world ?? loadedWorld, true);
        await refreshLocalBranchState();
        set({ activeBranchId: newNode.id, selectedOrganismId: null, selectedOrganism: null });
        get().pushToast(
          `已回滚至「${stored.meta.label}」并创建「${newNode.label}」（分支编号 ${newNode.id.slice(0, 10)}），原时间线分支完整保留`,
          'success'
        );
      } catch (err) {
        get().pushToast(`回滚存档失败：${errorMessage(err)}`, 'error');
      }
    },

    jumpToBranch: async (branchId) => {
      try {
        const node = (await getBranchNode(branchId)) ?? get().branchNodes.find((n) => n.id === branchId) ?? null;
        if (!node) {
          get().pushToast('未找到该分支节点', 'error');
          return;
        }
        const snapState = await getSnapshotState(node.snapshotId);
        if (!snapState) {
          get().pushToast('该分支指向的存档快照已被清理，无法载入', 'warning');
          return;
        }
        const b = getBridge();
        await b.loadWorld(snapState);
        await activateBranch(branchId);
        await refreshWorldInternal();
        maybePersistSessionWorld(get().world ?? snapState, true);
        await refreshLocalBranchState();
        set({ activeBranchId: branchId });
        get().pushToast(`已跳转并激活分支「${node.label}」`, 'success');
      } catch (err) {
        get().pushToast(`切换分支失败：${errorMessage(err)}`, 'error');
      }
    },

    pinLocalSnapshot: async (snapshotId) => {
      try {
        await togglePin(snapshotId);
        await refreshLocalBranchState();
        const updated = get().localSnapshots.find((m) => m.id === snapshotId);
        get().pushToast(updated?.pinned ? '已固定该存档（不会被自动清理）' : '已取消固定', 'info');
      } catch (err) {
        get().pushToast(`固定存档失败：${errorMessage(err)}`, 'error');
      }
    },

    deleteLocalSnapshot: async (snapshotId) => {
      try {
        await deleteSnapshot(snapshotId);
        await refreshLocalBranchState();
        get().pushToast('本地存档已删除', 'info');
      } catch (err) {
        get().pushToast(`删除存档失败：${errorMessage(err)}`, 'error');
      }
    },

    exportSelectedOrganismCode: async (password) => {
      const s = get();
      const org =
        s.selectedOrganism ??
        (s.selectedOrganismId ? s.world?.organisms.find((o) => o.id === s.selectedOrganismId) : undefined) ??
        null;
      if (!org) {
        get().pushToast('请先选择一个生物个体，再导出单生物生物码', 'warning');
        throw new Error('未选择生物个体');
      }
      const world = s.world;
      const speciesName = world?.species?.[org.speciesId]
        ? (world.species[org.speciesId]!.commonName || world.species[org.speciesId]!.scientificName)
        : undefined;
      const code = await encodeOrganismBiocode(org, {
        ...(password ? { password } : {}),
        originZone: world?.settings.zoneMeta.zone ?? 'normal',
        sandboxModified: world?.settings.zoneMeta.sandboxModified ?? false,
        ...(speciesName ? { speciesName } : {}),
        sourceNote: `来自本地世界「${world?.name ?? '未知'}」第 ${org.generationIndex} 代个体导出`
      });
      get().pushToast(password ? '已生成加密单生物生物码（请牢记密码）' : '单生物生物码已生成（纯离线可用，可直接复制）', 'success');
      return code;
    },

    exportWorldCode: async (password) => {
      const world = (await getBridge().getState().catch(() => get().world)) ?? get().world;
      if (!world) {
        get().pushToast('当前没有可导出的世界', 'warning');
        throw new Error('当前没有世界');
      }
      const bridge = getBridge() as SimulationBridge;
      const code = typeof bridge.exportWorldCodeInWorker === 'function'
        ? await bridge.exportWorldCodeInWorker(password)
        : await encodeWorldBiocode(world, password ? { password } : {});
      get().pushToast(password ? '已生成加密世界快照生物码' : '世界快照生物码已生成', 'success');
      return code;
    },

    downloadSelectedOrganismFile: async (password) => {
      try {
        const org = get().selectedOrganism;
        if (!org) {
          get().pushToast('请先选择要导出的生物个体', 'warning');
          return;
        }
        const world = get().world;
        const payload = buildOrganismPayload(org, {
          sourceNote: `导出生物个体 ${org.name}（离线完整蓝图）`,
          originZone: world?.settings.zoneMeta.zone ?? 'normal',
          sandboxModified: world?.settings.zoneMeta.sandboxModified ?? false
        });
        const bytes = await encodeBiocodeBytes(payload, 'organism', password ? { password } : {});
        const blob = createDownloadBlob(bytes, 'application/octet-stream');
        downloadBlobToFile(blob, `biology-organism-${nowIso().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-')}.bio`);
        get().pushToast('单生物 .bio 二进制文件已下载', 'success');
      } catch (err) {
        get().pushToast(`下载单生物文件失败：${errorMessage(err)}`, 'error');
      }
    },

    downloadFullBackupFile: async (password) => {
      try {
        const archive = await getLocalArchive();
        const currentWorld = (await getFullWorldSafe().catch(() => null)) ?? get().world;
        const extraWorlds = currentWorld ? [{ world: currentWorld, branchLabel: `${currentWorld.name}（导出时实时世界）` }] : [];
        const payload = buildFullBackupPayloadFromArchive(archive, extraWorlds, 30);
        if (currentWorld) {
          payload.customGeneCards = mergeBlueprintLists(payload.customGeneCards, currentWorld.customGeneCards ?? {});
          payload.savedPresets = dedupeById([...payload.savedPresets, ...(currentWorld.savedPresets ?? [])]);
        }

        const bytes = await encodeFullBackupBiocodeBytes(payload, password ? { password } : {});
        const fileName = `biology-full-backup-${nowIso().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-')}.bio`;
        const blob = createDownloadBlob(bytes, 'application/octet-stream');
        downloadBlobToFile(blob, fileName);
        get().pushToast(
          `完整备份已导出（${payload.worlds.length} 个世界，约 ${(bytes.length / 1024 / 1024).toFixed(2)} MB，不含云端货币与市场数据）`,
          'success'
        );
      } catch (err) {
        get().pushToast(`导出完整备份失败：${errorMessage(err)}`, 'error');
      }
    },

    previewBicodeImport: async (input: string | File, password?: string) => {
      try {
        const preview = await previewBiocodeImport(input, password);
        if (preview.requiresPassword) {
          set((s) => ({ unlockedPanels: uniquePanels([...s.unlockedPanels, 'biocode']) }));
        }
        return preview;
      } catch (err) {
        const msg = errorMessage(err, '无法解析生物码');
        get().pushToast(msg, 'error');
        throw err instanceof Error ? err : new Error(msg);
      }
    },

    confirmBicodeImport: async (preview, password, mode) => {
      try {
        const { kind, payload } = await resolveBiocodePayload(preview, password);

        if (kind === 'organism') {
          const p = payload as import('../api/biocode').OrganismBiocodePayload;
          const org = p.organism;
          const s = get();
          const world = s.world;
          if (!world) throw new Error('当前世界尚未载入，无法导入生物');

          if (mode === 'merge') {
            const targetId = s.selectedOrganismId ?? world.organisms[0]?.id;
            if (targetId) {
              const res = await getBridge().execute('replace-organism-genome', {
                type: 'replace-organism-genome',
                organismId: targetId,
                sourceOrganism: org
              });
              await refreshWorldInternal();
              await getBridge().execute('select-organism', { type: 'select-organism', id: targetId });
              await get().selectOrganism(targetId);
              const notes = extractWorkerNotes(res);
              get().pushToast(
                `已按 merge 模式导入：${notes[0] ?? `替换选中个体基因组/身体/脑（${org.name}）`}，已标记外部导入来源`,
                'success'
              );
            } else {
              await getBridge().execute('spawn-imported-organism', { type: 'spawn-imported-organism', organism: org });
              await refreshWorldInternal();
              get().pushToast(`当前无现存个体，已作为新个体加入「${org.name}」`, 'success');
            }
          } else if (mode === 'spawn-new') {
            await get().spawnImportedOrganism(org);
          } else {
            // overwrite: auto-save current world safety snapshot BEFORE replacing organisms with the imported one.
            const currentWorld = (await getFullWorldSafe()) ?? world;
            await saveSnapshot(currentWorld, '单生物覆盖导入前自动保护备份', true, { isAuto: false });

            const nextWorld = markExternalProvenance(currentWorld);
            const clonedOrg = structuredClone(org);
            clonedOrg.id = `${org.id}_imp_${secureRandomFloat().toString(36).slice(2, 6)}`;
            clonedOrg.alive = true;
            clonedOrg.deathCause = null;
            nextWorld.organisms = [clonedOrg];
            nextWorld.name = `${currentWorld.name} · 导入生物世界`;
            nextWorld.selectedOrganismId = clonedOrg.id;
            if (!nextWorld.species[clonedOrg.speciesId]) {
              nextWorld.species[clonedOrg.speciesId] = {
                id: clonedOrg.speciesId,
                scientificName: `Species importata ${clonedOrg.speciesId.slice(0, 4)}`,
                commonName: org.name,
                parentSpeciesId: null,
                originGeneration: clonedOrg.generationIndex ?? 0,
                extinctionGeneration: null,
                extantCount: 1,
                peakPopulation: 1,
                chromosomeCount: clonedOrg.genome.chromosomes.length,
                meanPloidy: 2,
                representativeGenome: structuredClone(clonedOrg.genome),
                meanMorphology: { length: 1, appendages: 0, flagella: clonedOrg.body.flagellaCount ?? 0, multicellularityIndex: 0 },
                traitsSummary: {},
                reproductiveIsolationFromParent: false,
                colorHue: Math.floor(secureRandomFloat() * 360),
                milestoneTags: []
              };
            }
            await getBridge().loadWorld(nextWorld);
            await saveWorldSnapshotForUi('单生物覆盖导入结果', true, false, nextWorld);
            await refreshWorldInternal();
            maybePersistSessionWorld(get().world ?? nextWorld, true);
            await refreshLocalBranchState();
            get().pushToast(`已覆盖当前世界个体为「${org.name}」（原世界已自动置顶保护备份；外部导入隔离标记已记录）`, 'success');
          }
          set((s2) => ({ unlockedPanels: uniquePanels([...s2.unlockedPanels, 'biocode']) }));
          return;
        }

        if (kind === 'world-snapshot') {
          const p = payload as import('../api/biocode').WorldBiocodePayload;
          const importedWorld = markExternalProvenance(p.world);

          if (mode === 'overwrite') {
            await saveWorldSnapshotForUi('外部世界覆盖前自动保护备份', true, false, get().world);
            await getBridge().loadWorld(importedWorld);
            await saveWorldSnapshotForUi(`${importedWorld.name}（导入快照）`, true, false, importedWorld);
            await refreshWorldInternal();
            maybePersistSessionWorld(get().world ?? importedWorld, true);
            await refreshLocalBranchState();
            get().pushToast(`已覆盖载入外部世界「${importedWorld.name}」（覆盖前世界已保存为置顶保护分支；已记录外部导入标记）`, 'success');
          } else if (mode === 'merge') {
            const res = (await getBridge().execute('merge-world', {
              type: 'merge-world',
              importedWorld
            })) as Record<string, unknown> | null;
            await refreshWorldInternal();
            const currentAfter = get().world;
            if (currentAfter) await saveWorldSnapshotForUi('合并外部世界后自动存档', false, true, currentAfter).catch(() => undefined);
            await refreshLocalBranchState();
            const mergedOrgs = Number(res?.mergedOrganisms ?? '若干');
            get().pushToast(
              `已合并外部世界：新增约 ${mergedOrgs} 个个体及独特物种/蓝图，外部导入隔离标记已累加（云端上传将自动进入特殊区审查）`,
              'success'
            );
          } else {
            const currentWorld = await getFullWorldSafe().catch(() => get().world);
            if (currentWorld) {
              await saveSnapshot(currentWorld, '载入独立导入副本前自动保存', false, { isAuto: true }).catch(() => undefined);
            }
            await getBridge().loadWorld(importedWorld);
            const meta = await saveWorldSnapshotForUi(`${importedWorld.name}（导入副本）`, true, false, importedWorld);
            await refreshWorldInternal();
            maybePersistSessionWorld(get().world ?? importedWorld, true);
            await refreshLocalBranchState();
            set({ activeBranchId: meta.branchId ?? null });
            get().pushToast(`已将外部世界载入为独立分支副本「${importedWorld.name}」，原世界已自动保存`, 'success');
          }
          return;
        }

        if (kind === 'full-backup') {
          const fullPayload = payload as FullBackupPayload;
          const normalized = normalizeArchivePayload(fullPayload);

          if (mode === 'merge') {
            const summary = await importLocalArchive(normalized, 'merge');
            await applyFullBackupPayloadToLiveMeta(fullPayload);
            await refreshWorldInternal();
            await refreshLocalBranchState();
            get().pushToast(
              `完整备份已合并：导入 ${summary.importedSnapshots} 个本地世界存档分支并合并基因卡/预设${summary.remappedIds ? `（自动重映射 ${summary.remappedIds} 个冲突编号）` : ''}；云端货币、市场交易与账号令牌均未导入`,
              'success'
            );
          } else if (mode === 'overwrite') {
            // Preserve current world as an extra pinned safety branch AFTER replacing local branch tables.
            const currentWorld = await getFullWorldSafe().catch(() => get().world);
            const summary = await importLocalArchive(normalized, 'overwrite');
            if (currentWorld) {
              await saveSnapshot(currentWorld, '完整备份覆盖前原世界安全备份（自动保护）', true, {
                isAuto: false,
                parentBranchNodeId: null
              });
            }
            const primarySnap = normalized.snapshots[0]?.state ?? null;
            const primaryLoaded = primarySnap ? markExternalProvenance(primarySnap) : currentWorld;
            if (primaryLoaded) {
              await getBridge().loadWorld(primaryLoaded);
            }
            if (summary.headBranchId) await activateBranch(summary.headBranchId).catch(() => undefined);
            await refreshWorldInternal();
            maybePersistSessionWorld(get().world ?? primaryLoaded!, true);
            await refreshLocalBranchState();
            get().pushToast(
              `已用备份覆盖本地世界库并载入主备份世界（原世界已保留为「自动保护」置顶分支；云端钱包与市场数据未改动）`,
              'success'
            );
          } else {
            const summary = await importLocalArchive(normalized, 'merge');
            await applyFullBackupPayloadToLiveMeta(fullPayload);
            const primarySnap = normalized.snapshots[0]?.state;
            if (primarySnap) {
              const importedPrimary = markExternalProvenance(primarySnap);
              await getBridge().loadWorld(importedPrimary);
              const meta = await saveWorldSnapshotForUi(`${importedPrimary.name}（备份独立副本）`, true, false, importedPrimary);
              await refreshWorldInternal();
              set({ activeBranchId: meta.branchId ?? null });
            }
            await refreshLocalBranchState();
            get().pushToast(
              `已导入备份中 ${summary.importedSnapshots} 个世界分支并载入主世界副本（不含任何云端货币或账号信息）`,
              'success'
            );
          }
          return;
        }

        if (kind === 'gene-pack') {
          const cards = (payload as Record<string, unknown>).blueprints ?? (payload as Record<string, unknown>).customGeneCards ?? [];
          await getBridge().execute('merge-backup-meta', {
            type: 'merge-backup-meta',
            customGeneCards: Array.isArray(cards) ? (cards as GeneCardBlueprint[]) : Object.values(cards as Record<string, GeneCardBlueprint>)
          });
          await refreshWorldInternal();
          get().pushToast('基因卡资源包已合并到当前世界本地卡库', 'success');
          return;
        }

        throw new Error(`暂不支持自动确认导入该生物码类型：${kind}`);
      } catch (err) {
        get().pushToast(`导入失败：${errorMessage(err)}`, 'error');
      }
    },

    createCloudRetrievalCode: async (input) => {
      try {
        let encodedData = input.encodedData?.trim() ?? '';
        if (!encodedData) {
          if (input.kind === 'organism') {
            encodedData = await get().exportSelectedOrganismCode();
          } else if (input.kind === 'world-snapshot') {
            encodedData = await get().exportWorldCode();
          } else if (input.kind === 'full-backup') {
            const payload = buildFullBackupPayloadFromArchive(await getLocalArchive(), [], 30);
            encodedData = await encodeFullBackupBiocode(payload);
            get().pushToast('完整备份内容较大，已压缩为生物码文本；推荐同时下载 .bio 文件备份', 'info');
          } else if (input.kind === 'gene-pack') {
            const world = get().world;
            const blueprints = world ? Object.values(world.customGeneCards ?? {}) : [];
            encodedData = await encodeBiocode({ schema: 'biology.gene-pack.v1', blueprints }, 'gene-pack');
          }
        }
        if (!encodedData) throw new Error('检索码内容为空');

        const res = await apiClient.createRetrievalCode({
          kind: input.kind,
          visibility: input.visibility,
          ...(input.recipientGithubUsername !== undefined ? { recipientGithubUsername: input.recipientGithubUsername } : {}),
          encodedData
        });

        const existing = get().retrievalCodes;
        const nextRecords = [res.record, ...existing.filter((r) => r.id !== res.record.id)];
        set({ retrievalCodes: nextRecords });
        await saveKnownRetrievalCodes(nextRecords).catch(() => undefined);
        get().pushToast(`检索码已生成（${input.visibility === 'public' ? '公开' : '私密'}）：请立即复制保存，系统不会重复展示完整口令`, 'success');
        return res.code;
      } catch (err) {
        get().pushToast(`创建检索码失败：${errorMessage(err)}`, 'error');
        throw err;
      }
    },

    fetchRetrievalCode: async (code) => {
      const clean = code.trim();
      if (!clean) {
        get().pushToast('请输入检索码', 'warning');
        return;
      }
      try {
        const { record, encodedData } = await apiClient.resolveRetrievalCode(clean);
        if (record.revokedAt) {
          get().pushToast('该检索码已被吊销，无法导入', 'error');
          return;
        }
        lastRetrievedCodeCache = encodedData;

        const mergedRecords = [record, ...get().retrievalCodes.filter((r) => r.id !== record.id)];
        set({ retrievalCodes: mergedRecords });
        void saveKnownRetrievalCodes(mergedRecords).catch(() => undefined);

        const preview = await previewBiocodeImport(encodedData);
        if (preview.requiresPassword) {
          get().pushToast('已获取检索码数据，但内容经过密码加密：请复制下方检索码文本到「导入/导出」面板输入密码确认导入', 'info');
          set({ activeModal: 'import-export' });
          return;
        }

        // Non-destructive defaults: spawn organism, independent branch for world, merge for full backup.
        const defaultMode: 'merge' | 'spawn-new' =
          preview.kind === 'organism' ? 'spawn-new' : preview.kind === 'world-snapshot' ? 'spawn-new' : 'merge';
        await get().confirmBicodeImport(preview, undefined, defaultMode);
      } catch (err) {
        get().pushToast(`获取检索码失败：${errorMessage(err)}`, 'error');
      }
    },

    revokeRetrievalCode: async (id) => {
      try {
        await apiClient.revokeRetrievalCode(id);
        const next = get().retrievalCodes.map((r) => (r.id === id ? { ...r, revokedAt: nowIso() } : r));
        set({ retrievalCodes: next });
        await saveKnownRetrievalCodes(next).catch(() => undefined);
        get().pushToast('检索码已吊销，后续将无法通过该码拉取数据', 'success');
      } catch (err) {
        get().pushToast(`吊销检索码失败：${errorMessage(err)}`, 'error');
      }
    },

    refreshAuth: async () => {
      set({ authBusy: true });
      try {
        const session = await apiClient.getSession();
        set({
          cloudUser: session.user ?? null,
          oauthConfigured: Boolean(session.oauthConfigured)
        });
        if (session.user) {
          await Promise.all([
            get().loadCloudList().catch(() => undefined),
            get().loadMarket().catch(() => undefined),
            loadRetrievalCodesMerged()
              .then((records) => set({ retrievalCodes: records }))
              .catch(() => undefined)
          ]);
        }
      } catch (err) {
        set({ oauthConfigured: false, cloudUser: null });
        pushSystemErrorToastThrottled('当前处于离线游客模式：本地演化、存档与生物码导入导出完全可用，云端登录暂不可用');
        void err;
      } finally {
        set({ authBusy: false });
      }
    },

    loginWithGithub: () => {
      const url = apiClient.getGithubLoginUrl();
      if (typeof window !== 'undefined') {
        window.location.href = url;
      }
    },

    logoutCloud: async () => {
      set({ authBusy: true });
      try {
        await apiClient.logout();
      } catch (err) {
        get().pushToast(`退出登录请求异常（已清除本地会话状态）：${errorMessage(err)}`, 'warning');
      } finally {
        set({
          cloudUser: null,
          cloudSaves: [],
          marketCurrency: 0,
          authBusy: false
        });
        get().pushToast('已退出云端账号，本地世界与分支存档不受影响', 'info');
      }
    },

    uploadCloudSnapshot: async (kind, label, pinned) => {
      const user: AuthUser | null = get().cloudUser;
      if (!user) {
        const msg = '请先登录 GitHub 云端账号后再上传云端存档';
        if (kind === 'manual') get().pushToast(msg, 'warning');
        throw new Error(msg);
      }

      if (kind === 'manual') set({ cloudBusy: true });
      try {
        const world = (await getBridge().getState()) ?? get().world;
        if (!world) throw new Error('当前没有可上传的世界');
        const zm = world.settings.zoneMeta;
        const zoneMeta = {
          zone: zm.zone,
          origin: zm.origin,
          sandboxModified: Boolean(zm.sandboxModified),
          externalImportCount: zm.externalImportCount ?? 0
        };

        const bridgeForCloud = getBridge() as SimulationBridge;
        const encodedSnapshot = typeof bridgeForCloud.exportWorldCodeInWorker === 'function'
          ? await bridgeForCloud.exportWorldCodeInWorker()
          : await encodeWorldBiocode(world);
        const body: CloudSaveRequest = {
          localWorldId: world.id,
          name: (label ?? '').trim() || world.name,
          kind,
          ...(pinned !== undefined ? { pinned } : {}),
          tick: world.tick,
          simTimeSeconds: world.simTimeSeconds,
          generationIndex: world.generationIndex,
          organismCount: world.organisms.length,
          speciesCount: Object.keys(world.species ?? {}).length,
          encodedSnapshot,
          zone: zoneMeta.zone,
          declaredOrigin: zoneMeta.origin,
          sandboxModified: zoneMeta.sandboxModified,
          importedFromExternalCode: zoneMeta.externalImportCount > 0
        };

        const res: CloudSaveResponse = await apiClient.saveCloudSnapshot(body);
        set({ cloudSaves: res.saved?.length ? res.saved : get().cloudSaves });
        if (kind === 'manual') await get().loadCloudList().catch(() => undefined);

        if (res.forcedZone === 'special' && get().world?.settings.zoneMeta.zone !== 'special') {
          await getBridge().execute('mark-provenance', { type: 'mark-provenance', zone: 'special' }).catch(() => undefined);
          set((s) => ({
            world: s.world
              ? {
                  ...s.world,
                  settings: { ...s.world.settings, zoneMeta: { ...s.world.settings.zoneMeta, zone: 'special' } }
                }
              : s.world
          }));
        }

        if (res.quarantined) {
          get().pushToast(`云端已隔离存储（${res.reason || '外部导入或沙盒修改触发隔离规则'}）`, 'warning');
        } else if (kind === 'manual') {
          get().pushToast(`云端存档已上传（目标分区：${res.forcedZone === 'special' ? '特殊区' : '普通区'}）`, 'success');
        }
        return res;
      } catch (err) {
        if (kind === 'manual') get().pushToast(`云端上传失败：${errorMessage(err)}`, 'error');
        throw err;
      } finally {
        if (kind === 'manual') set({ cloudBusy: false });
      }
    },

    loadCloudSave: async (id) => {
      try {
        set({ cloudBusy: true });
        const { snapshot, encodedSnapshot } = await apiClient.getCloudSnapshot(id);
        const world = await decodeBiocodeToWorld(encodedSnapshot);

        const currentWorld = get().world;
        if (currentWorld) {
          await saveWorldSnapshotForUi('载入云端存档前自动保护备份', true, false, currentWorld).catch(() => undefined);
        }

        await getBridge().loadWorld(world);
        const meta = await saveWorldSnapshotForUi(`云端载入：${snapshot.name || world.name}`, true, false, world);
        await refreshWorldInternal();
        maybePersistSessionWorld(get().world ?? world, true);
        await refreshLocalBranchState();
        set({ activeBranchId: meta.branchId ?? null });
        get().pushToast(`已下载并载入云端存档「${snapshot.name}」到本地新分支（云端原档保留）`, 'success');
      } catch (err) {
        get().pushToast(`载入云端存档失败：${errorMessage(err)}`, 'error');
      } finally {
        set({ cloudBusy: false });
      }
    },

    loadCloudList: async () => {
      try {
        const res = await apiClient.listCloudSnapshots();
        set({ cloudSaves: res.snapshots ?? [] });
      } catch (err) {
        if (get().cloudUser) {
          get().pushToast(`获取云端存档列表失败：${errorMessage(err)}`, 'warning');
        }
      }
    },

    deleteCloudSave: async (id) => {
      try {
        set({ cloudBusy: true });
        await apiClient.deleteCloudSnapshot(id);
        set({ cloudSaves: get().cloudSaves.filter((s) => s.id !== id) });
        get().pushToast('云端存档已删除（本地分支不受影响）', 'success');
      } catch (err) {
        get().pushToast(`删除云端存档失败：${errorMessage(err)}`, 'error');
      } finally {
        set({ cloudBusy: false });
      }
    },

    loadMarket: async () => {
      try {
        const res = await apiClient.getMarketListings();
        set({ marketListings: res.listings ?? [] });
      } catch (err) {
        if (get().marketListings.length === 0) {
          pushSystemErrorToastThrottled(`市场列表暂不可用（${errorMessage(err)}），本地演化不受影响`);
        }
      }
      if (get().cloudUser) {
        try {
          const ledger = await apiClient.getMarketLedger();
          set({ marketCurrency: ledger.balance });
        } catch {
          // Ledger balance requires auth; ignore silent background failures.
        }
      }
    },

    publishMarketListing: async (blueprintId, priceEnergy) => {
      const world = get().world;
      if (!get().cloudUser) {
        get().pushToast('请先登录 GitHub 云端账号后再发布市场交易', 'warning');
        return;
      }
      if (!world) {
        get().pushToast('世界尚未载入，无法发布蓝图', 'warning');
        return;
      }
      if (world.settings.zoneMeta.zone === 'special') {
        get().pushToast('当前处于特殊实验区世界：特殊区蓝图禁止发布到普通市场，请在普通区原生世界中操作', 'error');
        return;
      }
      if (world.settings.zoneMeta.sandboxModified) {
        get().pushToast('当前世界带有沙盒修改标记：其产物不能进入普通市场', 'error');
        return;
      }
      const blueprint = findBlueprintByIdOrName(blueprintId);
      if (!blueprint) {
        get().pushToast('未找到要上架的基因卡蓝图', 'error');
        return;
      }
      if (blueprint.originZone === 'special') {
        get().pushToast('特殊区来源（originZone=special）的基因卡禁止进入普通市场', 'error');
        return;
      }
      if (!Number.isInteger(priceEnergy) || priceEnergy < 1) {
        get().pushToast('上架价格必须为不小于 1 的整数能量', 'warning');
        return;
      }

      try {
        try {
          const ledger = await apiClient.getMarketLedger();
          set({ marketCurrency: ledger.balance });
        } catch {
          // Continue: backend validates balance on write.
        }
        const { listing } = await apiClient.createMarketListing({ blueprint, priceEnergy });
        set((s) => ({ marketListings: [listing, ...s.marketListings.filter((l) => l.id !== listing.id)] }));
        get().pushToast(`基因卡「${blueprint.name}」已上架普通市场（标价 ${priceEnergy}）`, 'success');
      } catch (err) {
        get().pushToast(`发布市场挂单失败：${errorMessage(err)}`, 'error');
      }
    },

    buyMarketListing: async (listingId) => {
      if (!get().cloudUser) {
        get().pushToast('请先登录 GitHub 云端账号后再购买市场蓝图', 'warning');
        return;
      }
      try {
        // Sync authoritative server wallet balance before executing buy.
        const ledger = await apiClient.getMarketLedger();
        set({ marketCurrency: ledger.balance });

        const res = await apiClient.buyMarketListing(listingId);
        set((s) => ({
          marketCurrency: res.balance,
          marketListings: s.marketListings.map((l) => (l.id === res.listing.id ? res.listing : l))
        }));

        const acquired: GeneCardBlueprint = {
          ...res.acquiredBlueprint,
          origin: 'market',
          originZone: 'normal'
        };
        await getBridge().execute('unlock-blueprint', {
          type: 'unlock-blueprint',
          blueprint: acquired,
          source: 'market' as GeneCardCatalogEntry['source']
        });
        await refreshWorldInternal();
        const updatedWorld = get().world;
        if (updatedWorld) {
          await saveWorldSnapshotForUi(`购入市场蓝图「${acquired.name}」后自动存档`, false, true, updatedWorld).catch(() => undefined);
          maybePersistSessionWorld(updatedWorld, true);
          await refreshLocalBranchState();
        }
        set((s) => ({ unlockedPanels: uniquePanels([...s.unlockedPanels, 'market', 'cards']) }));
        get().pushToast(`已购入「${acquired.name}」，已解锁至当前世界基因卡库并写入本地快照`, 'success');
      } catch (err) {
        get().pushToast(`购买市场蓝图失败：${errorMessage(err)}`, 'error');
      }
    },

    cancelMarketListing: async (listingId) => {
      if (!get().cloudUser) {
        get().pushToast('请先登录后再管理市场挂单', 'warning');
        return;
      }
      try {
        const { listing } = await apiClient.cancelMarketListing(listingId);
        set((s) => ({
          marketListings: s.marketListings.map((l) => (l.id === listing.id ? listing : l))
        }));
        await apiClient.getMarketLedger()
          .then((ledger) => set({ marketCurrency: ledger.balance }))
          .catch(() => undefined);
        get().pushToast('已取消该市场挂单', 'success');
      } catch (err) {
        get().pushToast(`取消挂单失败：${errorMessage(err)}`, 'error');
      }
    },

    loadLeaderboard: async (category = 'diversity') => {
      try {
        const entries = await apiClient.getLeaderboards(category);
        set({ leaderboardEntries: entries });
      } catch (err) {
        get().pushToast(`加载排行榜失败：${errorMessage(err)}`, 'warning');
      }
    },

    submitLeaderboardScore: async (category) => {
      const world = get().world;
      if (!world) {
        get().pushToast('当前没有可提交成绩的世界', 'warning');
        return;
      }
      if (world.settings.zoneMeta.zone !== 'normal') {
        get().pushToast('特殊实验区/隔离区世界不能进入普通区排行榜：请在普通原生区世界取得成绩后提交', 'error');
        return;
      }
      if (world.settings.zoneMeta.sandboxModified) {
        get().pushToast('带有沙盒修改标记的世界不能提交普通区排行榜', 'error');
        return;
      }
      if (!get().cloudUser) {
        get().pushToast('请先登录 GitHub 账号后再提交排行榜成绩', 'warning');
        return;
      }

      const stats = get().statsSummary ?? computeWorldStatsSummary(world);
      const speciesCount = Object.values(world.species ?? {}).filter((s) => (s.extantCount ?? 0) > 0 || s.extinctionGeneration === null).length || Object.keys(world.species ?? {}).length;
      const maxCells = Math.max(1, ...world.organisms.map((o) => Math.max(1, o.body?.cells?.length ?? 1)));

      const scoreByCategory: Record<LeaderboardEntry['category'], number> = {
        diversity: Number(Math.max(stats.diversityIndex, speciesCount * 0.1).toFixed(4)),
        generations: world.generationIndex ?? 0,
        'neural-complexity': Math.max(0, stats.neuralComplexity),
        longevity: Math.max(0, Math.round(world.simTimeSeconds ?? 0)),
        morphology: Math.max(1, Math.round(stats.meanCells || 1))
      };

      try {
        await apiClient.submitLeaderboard({
          category,
          score: scoreByCategory[category] ?? stats.diversityIndex,
          speciesCount: Math.max(0, speciesCount),
          generationIndex: Math.max(0, world.generationIndex ?? 0),
          maxCellsPerOrganism: maxCells,
          worldYears: Math.max(0, world.geologicalYears ?? 0),
          zone: 'normal'
        });
        get().pushToast('成绩已提交普通区排行榜审核（外部导入与沙盒隔离校验已通过）', 'success');
        await get().loadLeaderboard(category);
      } catch (err) {
        get().pushToast(`提交排行榜成绩失败：${errorMessage(err)}`, 'error');
      }
    }
  };
});

function computeStatsFromSnapshot(snap: WorldRenderSnapshot, world: WorldState | null): WorldSummaryStats {
  if (world) return computeWorldStatsSummary(world);
  let cells = 0;
  let multicell = 0;
  let bioMass = 0;
  for (const o of snap.organisms) {
    cells += o.cellCount;
    if (o.cellCount > 1) multicell += 1;
    bioMass += o.radius * o.radius * 3;
  }
  const n = snap.organisms.length || 1;
  return {
    diversityIndex: Number((snap.speciesCount * 0.5).toFixed(2)),
    meanCells: Number((cells / n).toFixed(2)),
    multicellularCount: multicell,
    neuralComplexity: snap.speciesCount,
    totalBiomass: Number(bioMass.toFixed(1))
  };
}

function initializingInProgress(s: WorkbenchState): boolean {
  return s.initializing;
}

export type { BranchNode, BranchSnapshotMeta, SavePreview } from '../storage/localDb';
export { downloadBiocodeFile };

export default useWorkbenchStore;
