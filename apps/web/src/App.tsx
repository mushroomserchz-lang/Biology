import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useWorkbenchStore } from './store/workbench';
import { useT } from './i18n';
import { WorkbenchUiContext } from './components/uiContext';
import { TopBar } from './components/TopBar';
import { ToolRail } from './components/ToolRail';
import { WorkspaceShell } from './components/WorkspaceShell';
import { StatusBar } from './components/StatusBar';
import { ToastStack } from './components/ToastStack';
import { ModalHost } from './components/ModalHost';
import { NewWorldModal } from './components/NewWorldModal';
import { OnboardingCard, ONBOARDING_RESET_EVENT } from './components/OnboardingCard';
import type { DockPanelId } from './contracts';

export default function App() {
  const { locale, t } = useT();
  const initialize = useWorkbenchStore((s) => s.initialize);
  const initializing = useWorkbenchStore((s) => s.initializing);
  const world = useWorkbenchStore((s) => s.world);
  const selectedOrganismId = useWorkbenchStore((s) => s.selectedOrganismId);
  const selectOrganism = useWorkbenchStore((s) => s.selectOrganism);
  const uiScale = useWorkbenchStore((s) => s.uiScale);
  const reducedMotion = useWorkbenchStore((s) => s.reducedMotion);
  const colorMode = useWorkbenchStore((s) => s.colorMode);

  const [newWorldOpen, setNewWorldOpen] = useState(false);
  const [maximizedPanel, setMaximizedPanel] = useState<DockPanelId | null>(null);
  const autoSelectedRef = useRef<string | null>(null);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
    document.documentElement.classList.toggle('high-contrast', colorMode === 'high-contrast');
  }, [locale, colorMode]);

  useEffect(() => {
    if (!world || initializing || selectedOrganismId) return;
    const key = `${world.id}:${world.organisms.length > 0 ? 'ready' : 'empty'}`;
    if (autoSelectedRef.current === key || world.organisms.length === 0) return;
    const first = world.organisms.find((o) => o.alive) ?? world.organisms[0];
    if (first) {
      autoSelectedRef.current = key;
      void selectOrganism(first.id);
    }
  }, [world, initializing, selectedOrganismId, selectOrganism]);

  useEffect(() => {
    if (!world || initializing || !selectedOrganismId || world.organisms.length === 0) return;
    if (world.organisms.some((o) => o.id === selectedOrganismId)) return;
    const fallback = world.organisms.find((o) => o.alive) ?? world.organisms[0];
    if (fallback) void selectOrganism(fallback.id);
  }, [world, initializing, selectedOrganismId, selectOrganism]);

  const uiActions = useMemo(
    () => ({
      openNewWorld: () => setNewWorldOpen(true),
      maximizedPanel,
      setMaximizedPanel,
      restartTutorial: () => {
        window.dispatchEvent(new Event(ONBOARDING_RESET_EVENT));
      }
    }),
    [maximizedPanel]
  );

  const rootStyle: CSSProperties = {
    zoom: uiScale,
    width: `${100 / uiScale}vw`,
    height: `${100 / uiScale}vh`
  };

  return (
    <WorkbenchUiContext.Provider value={uiActions}>
      <div className={`workbench-root${reducedMotion ? ' reduced-motion' : ''}`} style={rootStyle} data-testid="workbench-root">
        <TopBar />
        {initializing && !world ? (
          <div style={{ position: 'absolute', top: 102, left: '50%', transform: 'translateX(-50%)', zIndex: 40, pointerEvents: 'none' }}>
            <div className="glass-card" style={{ padding: '10px 18px', fontSize: 13, color: 'var(--teal-soft)', boxShadow: '0 10px 40px rgba(0,0,0,0.5)' }}>
              <span className="row" style={{ gap: 10 }}>
                <span className="dot" />
                {t('app.initializing')}
              </span>
            </div>
          </div>
        ) : null}
        <div className="workbench-body">
          <ToolRail />
          <WorkspaceShell />
        </div>
        <StatusBar />
        <OnboardingCard />
        <ModalHost />
        {newWorldOpen ? <NewWorldModal onClose={() => setNewWorldOpen(false)} /> : null}
        <ToastStack />
      </div>
    </WorkbenchUiContext.Provider>
  );
}
