import { useMemo, useRef, useState, type DragEvent } from 'react';
import type { DockPanelId } from '../contracts';
import { useWorkbenchStore } from '../store/workbench';
import { useT } from '../i18n';
import { PANEL_META, panelTitle } from '../i18n/panelMeta';
import { Icon } from '../icons/Icon';
import { WorldViewport } from '../renderer/WorldViewport';
import { MODAL_PANEL_MAP, PANEL_COMPONENTS } from '../views/panelRegistry';
import { BranchDrawer } from './BranchDrawer';
import { useUiActions } from './uiContext';
import { clamp } from './uiHelpers';

const DRAG_MIME = 'application/x-biology-panel-id';

interface FrameProps {
  id: DockPanelId;
  side: 'left' | 'right';
  maximized?: boolean;
  collapsed?: boolean;
  dragOver?: boolean;
  onToggleCollapse: (id: DockPanelId) => void;
  onMoveSide: (id: DockPanelId, side: 'left' | 'right') => void;
  onReorder: (id: DockPanelId, delta: number) => void;
  onDropPanel: (draggedId: DockPanelId, targetId: DockPanelId) => void;
}

function PanelFrame({ id, side, maximized = false, collapsed = false, dragOver = false, onToggleCollapse, onMoveSide, onReorder, onDropPanel }: FrameProps) {
  const { t, locale } = useT();
  const closePanel = useWorkbenchStore((s) => s.closePanel);
  const { maximizedPanel, setMaximizedPanel } = useUiActions();
  const [localDragOver, setLocalDragOver] = useState(false);

  const meta = PANEL_META[id];
  const Component = PANEL_COMPONENTS[id];
  const isCollapsed = collapsed && !maximized;
  const isMax = maximized || maximizedPanel === id;

  const handleClose = () => {
    if (maximizedPanel === id) setMaximizedPanel(null);
    closePanel(id);
  };

  return (
    <section
      className={`dock-panel${isCollapsed ? ' collapsed' : ''}${dragOver || localDragOver ? ' drag-over' : ''}`}
      data-testid={`panel-${id}`}
      data-panel-id={id}
      onDragOver={(e) => {
        if (maximized) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        setLocalDragOver(true);
      }}
      onDragLeave={() => setLocalDragOver(false)}
      onDrop={(e) => {
        if (maximized) return;
        e.preventDefault();
        e.stopPropagation();
        setLocalDragOver(false);
        const dragged = e.dataTransfer.getData(DRAG_MIME) as DockPanelId | '';
        if (dragged) onDropPanel(dragged, id);
      }}
    >
      <header
        className="panel-header"
        draggable={!maximized}
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_MIME, id);
          e.dataTransfer.setData('text/plain', id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDoubleClick={() => onToggleCollapse(id)}
        title={locale === 'zh' ? '拖拽面板标题可移动到其他停靠栏；双击折叠或展开' : 'Drag header to dock elsewhere; double-click to collapse'}
      >
        <button
          type="button"
          className="panel-collapse-btn"
          aria-label={isCollapsed ? t('action.expand') : t('action.collapse')}
          title={isCollapsed ? t('action.expand') : t('action.collapse')}
          onClick={() => onToggleCollapse(id)}
        >
          <Icon name={isCollapsed ? 'chevronRight' : 'chevronDown'} size={14} />
        </button>
        <span style={{ color: 'var(--teal-soft)' }}><Icon name={meta.icon} size={16} /></span>
        <span className="panel-title" style={{ flex: 1, minWidth: 0 }} title={panelTitle(id, locale)}>{panelTitle(id, locale)}</span>

        <div className="row" style={{ gap: 1, flexShrink: 0 }}>
          {!maximized ? (
            <>
              <button
                type="button"
                className="panel-collapse-btn"
                aria-label={side === 'left' ? t('action.moveRight') : t('action.moveLeft')}
                title={side === 'left' ? t('action.moveRight') : t('action.moveLeft')}
                onClick={() => onMoveSide(id, side === 'left' ? 'right' : 'left')}
              >
                <Icon name={side === 'left' ? 'right' : 'left'} size={14} />
              </button>
              <button type="button" className="panel-collapse-btn" aria-label={t('action.moveUp')} title={t('action.moveUp')} onClick={() => onReorder(id, -1)}>
                <Icon name="up" size={14} />
              </button>
              <button type="button" className="panel-collapse-btn" aria-label={t('action.moveDown')} title={t('action.moveDown')} onClick={() => onReorder(id, 1)}>
                <Icon name="down" size={14} />
              </button>
            </>
          ) : null}
          <button
            type="button"
            className="panel-collapse-btn"
            aria-label={isMax ? t('action.restore') : t('action.maximize')}
            title={isMax ? t('action.restore') : t('action.maximize')}
            onClick={() => setMaximizedPanel(isMax ? null : id)}
          >
            <Icon name={isMax ? 'minimize' : 'maximize'} size={14} />
          </button>
          {id !== 'viewport' ? (
            <button type="button" className="panel-collapse-btn" aria-label={t('dock.closePanel')} title={t('dock.closePanel')} onClick={handleClose} style={{ color: 'var(--text-muted)' }}>
              <Icon name="close" size={14} />
            </button>
          ) : null}
        </div>
      </header>
      {!isCollapsed ? (
        <div className="panel-body" data-testid={`panel-body-${id}`}>
          <Component />
        </div>
      ) : null}
    </section>
  );
}

function DockResizeHandle({ side, onResize, label }: { side: 'left' | 'right'; onResize: (deltaX: number) => void; label: string }) {
  const [active, setActive] = useState(false);
  const startRef = useRef<{ x: number } | null>(null);

  return (
    <div
      className={`resize-handle${active ? ' dragging' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      title={label}
      onPointerDown={(e) => {
        e.preventDefault();
        startRef.current = { x: e.clientX };
        setActive(true);
        const onMove = (ev: PointerEvent) => {
          if (!startRef.current) return;
          const dx = ev.clientX - startRef.current.x;
          startRef.current.x = ev.clientX;
          onResize(side === 'left' ? dx : -dx);
        };
        const onUp = () => {
          startRef.current = null;
          setActive(false);
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      }}
    />
  );
}

export function WorkspaceShell() {
  const { t, locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const openPanels = useWorkbenchStore((s) => s.openPanels);
  const closePanel = useWorkbenchStore((s) => s.closePanel);
  const activeModal = useWorkbenchStore((s) => s.activeModal);
  const selectedOrganism = useWorkbenchStore((s) => s.selectedOrganism);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const openPanel = useWorkbenchStore((s) => s.openPanel);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const { maximizedPanel, setMaximizedPanel } = useUiActions();

  const [leftWidth, setLeftWidth] = useState(338);
  const [rightWidth, setRightWidth] = useState(348);
  const [sideOverrides, setSideOverrides] = useState<Partial<Record<DockPanelId, 'left' | 'right'>>>({});
  const [customOrder, setCustomOrder] = useState<DockPanelId[]>([]);
  const [collapsed, setCollapsed] = useState<Partial<Record<DockPanelId, boolean>>>({});
  const [dockDragOver, setDockDragOver] = useState<'left' | 'right' | null>(null);

  const sideOf = (id: DockPanelId): 'left' | 'right' => sideOverrides[id] ?? PANEL_META[id]?.defaultDock ?? 'left';

  const { leftList, rightList, maximizedSide } = useMemo(() => {
    const nonVp: DockPanelId[] = [];
    for (const id of openPanels) {
      if (id !== 'viewport' && !nonVp.includes(id)) nonVp.push(id);
    }
    const orderRank = (id: DockPanelId) => {
      const idx = customOrder.indexOf(id);
      return idx === -1 ? 10000 + nonVp.indexOf(id) : idx;
    };
    const sortFn = (a: DockPanelId, b: DockPanelId) => orderRank(a) - orderRank(b);
    const isShownInModal = (id: DockPanelId) => Boolean(activeModal && MODAL_PANEL_MAP[activeModal] === id);

    const allLeft = nonVp.filter((id) => sideOf(id) === 'left').sort(sortFn);
    const allRight = nonVp.filter((id) => sideOf(id) === 'right').sort(sortFn);
    const left = allLeft.filter((id) => id !== maximizedPanel && !isShownInModal(id));
    const right = allRight.filter((id) => id !== maximizedPanel && !isShownInModal(id));
    return { leftList: left, rightList: right, maximizedSide: maximizedPanel ? sideOf(maximizedPanel) : 'left' };
  }, [openPanels, customOrder, sideOverrides, maximizedPanel, activeModal]);

  const modalPanel = activeModal ? MODAL_PANEL_MAP[activeModal] : undefined;

  const toggleCollapse = (id: DockPanelId) => setCollapsed((s) => ({ ...s, [id]: !s[id] }));

  const moveToSide = (id: DockPanelId, target: 'left' | 'right') => {
    setSideOverrides((s) => ({ ...s, [id]: target }));
    setCustomOrder((prev) => [...prev.filter((x) => x !== id), id]);
  };

  const reorder = (id: DockPanelId, delta: number) => {
    const list = sideOf(id) === 'left' ? leftList : rightList;
    const idx = list.indexOf(id);
    if (idx < 0) return;
    const nextIdx = clamp(idx + delta, 0, list.length - 1);
    if (nextIdx === idx) return;
    const next = [...list];
    next.splice(idx, 1);
    next.splice(nextIdx, 0, id);
    setCustomOrder((prev) => [...next, ...prev.filter((x) => !next.includes(x))]);
  };

  const handleDropPanel = (draggedId: DockPanelId, targetId: DockPanelId) => {
    if (!PANEL_META[draggedId] || draggedId === targetId || draggedId === 'viewport') return;
    const targetSide = sideOf(targetId);
    setSideOverrides((s) => ({ ...s, [draggedId]: targetSide }));
    const currentDockList = (sideOf(targetId) === 'left' ? leftList : rightList).filter((x) => x !== draggedId && x !== modalPanel);
    const insertAt = Math.max(0, currentDockList.indexOf(targetId));
    currentDockList.splice(insertAt, 0, draggedId);
    setCustomOrder((prev) => [...currentDockList, ...prev.filter((x) => !currentDockList.includes(x))]);
    setDockDragOver(null);
  };

  const handleDropColumn = (side: 'left' | 'right', e: DragEvent) => {
    e.preventDefault();
    setDockDragOver(null);
    const id = (e.dataTransfer.getData(DRAG_MIME) || e.dataTransfer.getData('text/plain')) as DockPanelId;
    if (PANEL_META[id] && id !== 'viewport') moveToSide(id, side);
  };

  const renderDock = (side: 'left' | 'right', list: DockPanelId[], width: number) => {
    if (side === 'right' && list.length === 0 && maximizedPanel === null) {
      // Keep an invisible drop rail of minimal width only during active HTML5 drags is unnecessary; render nothing.
      return null;
    }
    return (
      <aside
        className={`dock-column${side === 'right' ? ' right' : ''}`}
        style={{ width }}
        aria-label={side === 'left' ? t('dock.left') : t('dock.right')}
        data-testid={side === 'left' ? 'left-dock' : 'right-dock'}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          setDockDragOver(side);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDockDragOver(null);
        }}
        onDrop={(e) => handleDropColumn(side, e)}
      >
        <div className="dock-header">
          <span className="row" style={{ gap: 6 }}>
            <Icon name={side === 'left' ? 'layers' : 'sliders'} size={14} />
            {side === 'left' ? t('dock.left') : t('dock.right')}
          </span>
          <span className="mono">{list.length}</span>
        </div>
        <div className={`dock-stack${dockDragOver === side ? ' drag-over' : ''}`}>
          {list.map((id) => (
            <PanelFrame
              key={id}
              id={id}
              side={side}
              collapsed={Boolean(collapsed[id])}
              onToggleCollapse={toggleCollapse}
              onMoveSide={moveToSide}
              onReorder={reorder}
              onDropPanel={handleDropPanel}
            />
          ))}
          {list.length === 0 ? (
            <div className="dock-empty">{t('dock.emptyHint')}</div>
          ) : null}
        </div>
      </aside>
    );
  };

  const selectedName = selectedOrganism?.name ?? (selectedId ? world?.organisms.find((o) => o.id === selectedId)?.name : undefined);
  const rightDockElement = renderDock('right', rightList, rightWidth);

  return (
    <>
      {renderDock('left', leftList, leftWidth)}
      <DockResizeHandle side="left" label="调整左侧停靠栏宽度" onResize={(dx) => setLeftWidth((w) => clamp(w + dx, 260, 560))} />

      <main className="center-column" aria-label={locale === 'zh' ? '中央生命演化舞台' : 'Central Evolution Stage'}>
        <div className="world-stage" data-testid="world-stage">
          <WorldViewport className="world-viewport-fill" />
          <div className="stage-hud">
            <div className="stage-hud-pill">
              <span className="dot" />
              <span className="ellipsis">
                {selectedName
                  ? `${locale === 'zh' ? '选中个体' : 'Selected'}: ${selectedName}`
                  : (world?.settings.environment.worldTemplateName ?? (locale === 'zh' ? '深海生态缸' : 'Abyssal Ecosystem'))}
              </span>
            </div>
            <div className="stage-hud-actions">
              <button type="button" className="btn btn-xs" onClick={() => openPanel('baseEditor')} style={{ background: 'rgba(5,19,34,0.82)' }}>
                <Icon name="edit" size={14} />
                {locale === 'zh' ? '碱基编辑' : 'Base Editor'}
              </button>
              <button type="button" className="btn btn-xs" onClick={() => openPanel('cards')} style={{ background: 'rgba(5,19,34,0.82)' }}>
                <Icon name="box" size={14} />
                {locale === 'zh' ? '基因卡库' : 'Cards'}
              </button>
              {selectedOrganism || selectedId ? (
                <button
                  type="button"
                  className="btn btn-xs"
                  style={{ background: 'rgba(5,19,34,0.82)' }}
                  onClick={() => openPanel('organisms')}
                >
                  {locale === 'zh' ? '个体名录' : 'Roster'}
                </button>
              ) : null}
              <button type="button" className="btn btn-xs btn-amber" style={{ background: 'rgba(40,24,6,0.85)' }} onClick={() => setActiveModal('gacha')}>
                <Icon name="gacha" size={14} />
                {locale === 'zh' ? '基因池' : 'Gene Pool'}
              </button>
            </div>
          </div>
        </div>

        {maximizedPanel && openPanels.includes(maximizedPanel) ? (
          <div className="maximized-panel-host" data-testid="maximized-panel-host">
            <div className="notice" style={{ margin: 6, padding: '4px 8px', fontSize: 11 }}>
              <Icon name="info" size={14} />
              <span>{t('dock.maximizedNotice')}</span>
              <span className="spacer" />
              <button type="button" className="btn btn-xs btn-primary" onClick={() => setMaximizedPanel(null)}>{t('action.restore')}</button>
              <button type="button" className="btn btn-xs" onClick={() => { closePanel(maximizedPanel); setMaximizedPanel(null); }}>{t('action.close')}</button>
            </div>
            <PanelFrame
              id={maximizedPanel}
              side={maximizedSide}
              maximized
              onToggleCollapse={toggleCollapse}
              onMoveSide={moveToSide}
              onReorder={reorder}
              onDropPanel={handleDropPanel}
            />
          </div>
        ) : null}

        <BranchDrawer />
      </main>

      {rightDockElement ? <DockResizeHandle side="right" label="调整右侧停靠栏宽度" onResize={(dx) => setRightWidth((w) => clamp(w + dx, 260, 560))} /> : null}
      {rightDockElement}
    </>
  );
}
