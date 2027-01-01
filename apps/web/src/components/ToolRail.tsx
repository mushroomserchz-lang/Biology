import { useEffect, useRef, useState } from 'react';
import { useWorkbenchStore } from '../store/workbench';
import { useT } from '../i18n';
import { Icon } from '../icons/Icon';
import { PANEL_META, TOOL_GROUPS, panelDesc, panelTitle, type ToolGroupId } from '../i18n/panelMeta';

const GROUP_SHORT_ZH: Record<ToolGroupId, string> = {
  geneLab: '基因',
  morphology: '形态',
  neural: '神经',
  evolution: '演化',
  worldLaw: '法则',
  archive: '档案'
};

const GROUP_SHORT_EN: Record<ToolGroupId, string> = {
  geneLab: 'Gene',
  morphology: 'Form',
  neural: 'Brain',
  evolution: 'Evo',
  worldLaw: 'World',
  archive: 'Data'
};

export function ToolRail() {
  const { t, locale } = useT();
  const openPanel = useWorkbenchStore((s) => s.openPanel);
  const pushToast = useWorkbenchStore((s) => s.pushToast);
  const openPanels = useWorkbenchStore((s) => s.openPanels);
  const professionalMode = useWorkbenchStore((s) => s.professionalMode);
  const setProfessionalMode = useWorkbenchStore((s) => s.setProfessionalMode);

  const [activeGroup, setActiveGroup] = useState<ToolGroupId | null>(null);
  const flyoutRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!activeGroup) return;
    const onDocDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (flyoutRef.current?.contains(target)) return;
      const railEl = (target as HTMLElement)?.closest?.('.tool-rail');
      if (railEl) return;
      setActiveGroup(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveGroup(null);
    };
    document.addEventListener('pointerdown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [activeGroup]);

  const openToolWithToast = (id: (typeof TOOL_GROUPS)[number]['panels'][number]) => {
    openPanel(id);
    pushToast(t('unlock.toast', { name: panelTitle(id, locale), desc: panelDesc(id, locale) }), 'info');
  };

  const groupTitle = (id: ToolGroupId, desc?: boolean) => {
    const key = `group.${id}${desc ? 'Desc' : ''}`;
    return t(key);
  };

  return (
    <nav className="tool-rail" aria-label={t('dock.tools')} data-testid="tool-rail">
      <div className="muted" style={{ fontSize: 9, writingMode: 'vertical-rl', letterSpacing: 1, marginBottom: 2 }}>TOOLS</div>
      {TOOL_GROUPS.map((g) => {
        const isActive = activeGroup === g.id || g.panels.some((p) => openPanels.includes(p));
        return (
          <button
            key={g.id}
            type="button"
            className={`rail-btn${activeGroup === g.id ? ' active' : ''}`}
            title={`${groupTitle(g.id)}：${groupTitle(g.id, true)}`}
            aria-label={groupTitle(g.id)}
            aria-expanded={activeGroup === g.id}
            data-testid={`tool-group-${g.id}`}
            onClick={() => {
              const targetPanel = g.panels.find((p) => !openPanels.includes(p)) ?? g.panels[0]!;
              openToolWithToast(targetPanel);
              setActiveGroup((cur) => (cur === g.id ? null : g.id));
            }}
            style={isActive && activeGroup !== g.id ? { color: 'var(--teal-soft)' } : undefined}
          >
            <Icon name={g.icon} size={18} />
            <span className="rail-btn-label">{locale === 'zh' ? GROUP_SHORT_ZH[g.id] : GROUP_SHORT_EN[g.id]}</span>
          </button>
        );
      })}

      <div style={{ flex: 1 }} />
      <button
        type="button"
        className={`rail-btn${professionalMode ? ' active' : ''}`}
        style={{ borderColor: professionalMode ? undefined : 'rgba(245,158,11,0.32)', color: professionalMode ? undefined : 'var(--amber-soft)' }}
        title={t('action.professional')}
        aria-label={t('action.professional')}
        onClick={() => setProfessionalMode(!professionalMode)}
      >
        <Icon name="layers" size={18} />
        <span className="rail-btn-label">{locale === 'zh' ? '全展开' : 'Pro'}</span>
      </button>

      {activeGroup ? (() => {
        const group = TOOL_GROUPS.find((g) => g.id === activeGroup)!;
        return (
          <div ref={flyoutRef} className="rail-flyout" role="menu" aria-label={groupTitle(group.id)} data-testid="tool-rail-flyout">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <div className="row" style={{ gap: 7, fontWeight: 700, fontSize: 13, color: 'var(--teal-soft)' }}>
                <Icon name={group.icon} size={16} />
                <span>{groupTitle(group.id)}</span>
              </div>
              <button type="button" className="btn btn-icon btn-xs" style={{ width: 22, height: 22, minHeight: 22 }} aria-label={t('action.close')} onClick={() => setActiveGroup(null)}>
                <Icon name="close" size={14} />
              </button>
            </div>
            <p className="muted" style={{ fontSize: 11, margin: '0 0 8px' }}>{groupTitle(group.id, true)}</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              {group.panels.map((pid) => {
                const meta = PANEL_META[pid];
                const isOpen = openPanels.includes(pid);
                return (
                  <button
                    key={pid}
                    type="button"
                    className="rail-tool-item"
                    role="menuitem"
                    data-testid={`launch-panel-${pid}`}
                    onClick={() => {
                      openToolWithToast(pid);
                    }}
                  >
                    <span style={{ color: 'var(--teal-soft)', marginTop: 1 }}><Icon name={meta.icon} size={18} /></span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <strong style={{ fontSize: 12.5 }}>{panelTitle(pid, locale)}</strong>
                        {isOpen ? <span className="badge" style={{ fontSize: 9, padding: '0 5px' }}>{locale === 'zh' ? '已打开' : 'Open'}</span> : null}
                      </div>
                      <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>{panelDesc(pid, locale)}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })() : null}
    </nav>
  );
}

export default ToolRail;
