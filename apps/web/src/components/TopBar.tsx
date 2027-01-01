import { useEffect, useRef, useState } from 'react';
import { useWorkbenchStore } from '../store/workbench';
import { useT } from '../i18n';
import { Icon } from '../icons/Icon';
import { formatGeologicalYears, formatNumber, formatSimTime } from './uiHelpers';
import { openGachaModalWithPool } from '../views/panels/GachaPanel';
import { useUiActions } from './uiContext';

const SPEEDS = [0.5, 1, 2, 5, 10, 50];

export function TopBar() {
  const { t, locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const running = useWorkbenchStore((s) => s.running);
  const speed = useWorkbenchStore((s) => s.speed);
  const professionalMode = useWorkbenchStore((s) => s.professionalMode);
  const branchTreeVisible = useWorkbenchStore((s) => s.branchTreeVisible);

  const setPaused = useWorkbenchStore((s) => s.setPaused);
  const setSpeed = useWorkbenchStore((s) => s.setSpeed);
  const stepTicks = useWorkbenchStore((s) => s.stepTicks);
  const advanceGenerations = useWorkbenchStore((s) => s.advanceGenerations);
  const createManualSave = useWorkbenchStore((s) => s.createManualSave);
  const setBranchTreeVisible = useWorkbenchStore((s) => s.setBranchTreeVisible);
  const setProfessionalMode = useWorkbenchStore((s) => s.setProfessionalMode);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const loadDemoWorld = useWorkbenchStore((s) => s.loadDemoWorld);
  const openPanel = useWorkbenchStore((s) => s.openPanel);
  const { openNewWorld } = useUiActions();

  const [saveLabel, setSaveLabel] = useState('');
  const [demoOpen, setDemoOpen] = useState(false);
  const demoRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!demoOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!demoRef.current?.contains(e.target as Node)) setDemoOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [demoOpen]);

  const isSpecial = world?.settings.zoneMeta.zone === 'special';
  const zoneTip = isSpecial ? t('zone.specialTip') : t('zone.normalTip');
  const speciesAlive = world
    ? Object.values(world.species).filter((s) => s.extantCount > 0 || s.extinctionGeneration === null).length || Object.keys(world.species).length
    : 0;

  return (
    <>
      <header className="topbar" data-testid="workbench-header">
        <div className="brand-block">
          <div className="brand-emblem">
            <Icon name="dna" size={24} />
          </div>
          <div>
            <div className="brand-title">{t('app.title')}</div>
            <div className="brand-sub mono">{t('app.version')} | {t('app.subtitle')}</div>
          </div>
        </div>

        <div className="world-identity">
          <div className="world-name" title={world?.name ?? t('app.initializing')}>{world?.name ?? t('app.initializing')}</div>
          <div className="row" style={{ gap: 4 }}>
            <span className={`zone-badge${isSpecial ? ' special' : ''}`} title={zoneTip} data-testid="zone-badge">
              <Icon name={isSpecial ? 'lock' : 'leaf'} size={12} />
              {isSpecial ? t('zone.special') : t('zone.normal')}
            </span>
            {world?.settings.zoneMeta.sandboxModified ? <span className="badge badge-amber" style={{ fontSize: 9.5 }} title={t('zone.specialTip')}>{t('zone.sandboxModified')}</span> : null}
            {world && (world.settings.zoneMeta.externalImportCount ?? 0) > 0 ? (
              <span className="badge badge-blue" style={{ fontSize: 9.5 }} title={t('zone.normalTip')}>{t('zone.imported')}</span>
            ) : null}
          </div>
        </div>

        <div className="top-metrics">
          <div className="metric-cell">
            <span className="metric-label">{t('stat.generation')}</span>
            <span className="metric-value">G{world?.generationIndex ?? 0}</span>
          </div>
          <div className="metric-cell" title={`${t('stat.time')}: ${formatSimTime(world?.simTimeSeconds ?? 0)}`}>
            <span className="metric-label">{t('stat.time')}</span>
            <span className="metric-value">{formatSimTime(world?.simTimeSeconds ?? 0)}</span>
          </div>
          <div className="metric-cell">
            <span className="metric-label">{t('stat.years')}</span>
            <span className="metric-value">{formatGeologicalYears(world?.geologicalYears ?? 0)}</span>
          </div>
          <div className="metric-cell">
            <span className="metric-label">{t('stat.species')}</span>
            <span className="metric-value">{speciesAlive}</span>
          </div>
          <div className="metric-cell" title={locale === 'zh' ? '详细模拟个体数（背景池群落另计）' : 'Detailed simulated organisms'}>
            <span className="metric-label">{t('stat.organisms')}</span>
            <span className="metric-value">{formatNumber(world?.organisms.length ?? 0)}</span>
          </div>
          <div className="metric-cell">
            <span className="metric-label">{t('stat.energy')}</span>
            <span className="metric-value text-teal">{formatNumber(world?.resources.evolutionEnergy ?? 0)}</span>
          </div>
          <div className="metric-cell">
            <span className="metric-label">{t('stat.targeted')}</span>
            <span className="metric-value amber">{formatNumber(world?.resources.targetedCurrency ?? 0)}</span>
          </div>
        </div>

        <div className="omen-bar" title={world?.resources.lastLuckHint ?? ''}>
          <Icon name="sun" size={14} />
          <span className="omen-text">{world?.resources.lastLuckHint ?? (locale === 'zh' ? '深海静水流深，命途尚未显形。' : 'Still currents run deep.')}</span>
        </div>
      </header>

      <div className="ribbon" role="toolbar" aria-label="工作台操作带" data-testid="action-ribbon">
        <div className="ribbon-group">
          <button type="button" className={`btn btn-sm${running ? '' : ' btn-primary'}`} onClick={() => void setPaused(!running)} data-testid="pause-play-button" title={running ? t('action.pause') : t('action.play')}>
            <Icon name={running ? 'pause' : 'play'} size={14} />
            {running ? t('action.pause') : t('action.play')}
          </button>
        </div>

        <div className="ribbon-group" role="group" aria-label={t('action.speed')}>
          <span className="muted" style={{ fontSize: 10.5, padding: '0 3px' }}>{t('action.speed')}</span>
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className={`speed-btn${Math.abs(speed - s) < 0.001 ? ' active' : ''}`}
              aria-pressed={Math.abs(speed - s) < 0.001}
              aria-label={`${t('action.speed')} ${s}`}
              onClick={() => void setSpeed(s)}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="ribbon-group">
          <button
            type="button"
            className={`btn btn-sm${professionalMode ? ' active btn-primary' : ''}`}
            aria-pressed={professionalMode}
            onClick={() => setProfessionalMode(!professionalMode)}
            data-testid="professional-mode-button"
            style={{ fontWeight: 700 }}
          >
            <Icon name="layers" size={16} />
            {t('action.professional')}
          </button>

          <button type="button" className="btn btn-sm btn-primary" onClick={openNewWorld} data-testid="new-world-button" style={{ fontWeight: 700 }}>
            <Icon name="plus" size={16} />
            {t('action.newWorld')}
          </button>

          <div ref={demoRef} style={{ position: 'relative', flexShrink: 0 }}>
            <button type="button" className="btn btn-sm btn-amber" aria-expanded={demoOpen} onClick={() => setDemoOpen(!demoOpen)} data-testid="demo-menu-button">
              <Icon name="flask" size={16} />
              {t('action.demo')}
              <Icon name="chevronDown" size={14} />
            </button>
            {demoOpen ? (
              <div className="rail-flyout" style={{ position: 'absolute', left: 0, top: 'calc(100% + 6px)', width: 310, zIndex: 90 }} role="menu" aria-label={t('demo.title')} data-testid="demo-menu">
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <strong style={{ fontSize: 12, color: 'var(--amber-soft)' }}>{t('demo.title')}</strong>
                  <button type="button" className="btn btn-xs" onClick={() => setDemoOpen(false)}>{t('action.close')}</button>
                </div>
                <p className="muted" style={{ fontSize: 10.5, margin: '0 0 8px' }}>{t('demo.hint')}</p>
                {([
                  ['differentiation', t('demo.differentiation'), t('demo.differentiationDesc')],
                  ['crisis-multicellular', t('demo.crisis'), t('demo.crisisDesc')],
                  ['hypermutation', t('demo.hypermutation'), t('demo.hypermutationDesc')]
                ] as const).map(([kind, title, desc]) => (
                  <button
                    key={kind}
                    type="button"
                    className="rail-tool-item"
                    role="menuitem"
                    onClick={() => {
                      setDemoOpen(false);
                      void loadDemoWorld(kind);
                    }}
                    data-testid={`demo-item-${kind}`}
                  >
                    <span style={{ color: 'var(--amber-soft)' }}><Icon name="flask" size={18} /></span>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 12 }}>{title}</div>
                      <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>{desc}</div>
                    </div>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="ribbon-group" role="group" aria-label={t('action.step')}>
          <span className="muted" style={{ fontSize: 10.5, padding: '0 3px' }}>{t('action.step')}</span>
          {[1, 10, 100].map((n) => (
            <button key={n} type="button" className="btn btn-xs" style={{ minWidth: 26 }} aria-label={`${t('action.step')} ${n}`} title={`${t('action.step')} ${n}`} onClick={() => void stepTicks(n)}>
              {n}
            </button>
          ))}
        </div>

        <div className="ribbon-group" role="group" aria-label={t('action.advanceGen')}>
          <span style={{ fontSize: 11, color: 'var(--teal-soft)', padding: '0 4px', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Icon name="fastForward" size={14} />
            {t('action.advanceGen')}
          </span>
          {[1, 10, 100].map((n) => (
            <button key={n} type="button" className="btn btn-xs btn-primary" style={{ minWidth: 28 }} aria-label={`推进 ${n} 世代`} onClick={() => void advanceGenerations(n)} data-testid={`advance-gen-${n}`}>
              {n}
            </button>
          ))}
        </div>

        <div className="ribbon-sep" />

        <div className="ribbon-group">
          <input className="input save-inline-input" value={saveLabel} placeholder={t('action.saveLabelPlaceholder')} aria-label={t('action.saveLabelPlaceholder')} onChange={(e) => setSaveLabel(e.target.value)} />
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              void createManualSave(saveLabel.trim() || `手动存档 G${world?.generationIndex ?? 0}`);
              setSaveLabel('');
            }}
            data-testid="manual-save-button"
          >
            <Icon name="save" size={14} />
            {t('action.manualSave')}
          </button>
          <button
            type="button"
            className={`btn btn-sm${branchTreeVisible ? ' active' : ''}`}
            aria-pressed={branchTreeVisible}
            onClick={() => setBranchTreeVisible(!branchTreeVisible)}
            data-testid="branch-tree-toggle"
          >
            <Icon name="branch" size={14} />
            {t('action.branchTree')}
          </button>
        </div>

        <button type="button" className="btn btn-sm btn-primary" onClick={() => openGachaModalWithPool('standard')} data-testid="gacha-ribbon-button">
          <Icon name="gacha" size={16} />
          {t('action.gacha')}
        </button>

        <div className="ribbon-sep" />

        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            openPanel('biocode');
            setActiveModal('import-export');
          }}
        >
          <Icon name="key" size={16} />
          {t('action.importExport')}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => setActiveModal('cloud')}>
          <Icon name="cloud" size={16} />
          {t('action.cloud')}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => setActiveModal('market')}>
          <Icon name="market" size={16} />
          {t('action.market')}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => setActiveModal('leaderboard')}>
          <Icon name="trophy" size={16} />
          {t('action.leaderboard')}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => { openPanel('codex'); setActiveModal('codex'); }}>
          <Icon name="book" size={16} />
          {t('action.codex')}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => { openPanel('phylogeny'); setActiveModal('phylogeny'); }}>
          <Icon name="tree" size={16} />
          {t('action.phylogeny')}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => setActiveModal('settings')}>
          <Icon name="settings" size={16} />
          {t('action.settings')}
        </button>
      </div>
    </>
  );
}

export default TopBar;
