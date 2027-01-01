import { useEffect, useState } from 'react';
import type { LanguageCode } from '../../contracts';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { SliderField } from '../../components/common';
import { Icon } from '../../icons/Icon';

const DEFAULT_SHORTCUTS: Record<string, string> = {
  pause: 'Space',
  save: 'Ctrl+S',
  geneEditor: 'g',
  baseEditor: 'b',
  branchTree: 't',
  gacha: 'r',
  professional: 'p',
  escapeClose: 'Escape'
};

export function SettingsControls({ showShortcuts = true }: { showShortcuts?: boolean }) {
  const { t, locale } = useT();
  const setLocale = useWorkbenchStore((s) => s.setLocale);
  const reducedMotion = useWorkbenchStore((s) => s.reducedMotion);
  const setReducedMotion = useWorkbenchStore((s) => s.setReducedMotion);
  const uiScale = useWorkbenchStore((s) => s.uiScale);
  const setUiScale = useWorkbenchStore((s) => s.setUiScale);
  const colorMode = useWorkbenchStore((s) => s.colorMode);
  const setColorMode = useWorkbenchStore((s) => s.setColorMode);
  const shortcuts = useWorkbenchStore((s) => s.shortcuts);
  const setShortcut = useWorkbenchStore((s) => s.setShortcut);

  const [listeningAction, setListeningAction] = useState<string | null>(null);

  useEffect(() => {
    if (!listeningAction) return;
    const onKey = (ev: KeyboardEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.key === 'Control' || ev.key === 'Shift' || ev.key === 'Alt' || ev.key === 'Meta') return;
      if (ev.key === 'Escape' && listeningAction !== 'escapeClose') {
        setListeningAction(null);
        return;
      }
      const parts: string[] = [];
      if (ev.ctrlKey || ev.metaKey) parts.push('Ctrl');
      if (ev.altKey) parts.push('Alt');
      if (ev.shiftKey) parts.push('Shift');
      const key = ev.key === ' ' ? 'Space' : ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
      parts.push(key);
      setShortcut(listeningAction, parts.join('+'));
      setListeningAction(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listeningAction, setShortcut]);

  return (
    <div data-testid="settings-controls">
      <div className="subcard">
        <div className="field">
          <span className="field-label">{t('settings.locale')}</span>
          <div className="row">
            <button type="button" className={`btn btn-sm${locale === 'zh' ? ' active' : ''}`} onClick={() => setLocale('zh')}>中文</button>
            <button type="button" className={`btn btn-sm${locale === 'en' ? ' active' : ''}`} onClick={() => setLocale('en' as LanguageCode)}>English</button>
          </div>
        </div>

        <label className="row" style={{ gap: 8, fontSize: 12, cursor: 'pointer', margin: '8px 0' }}>
          <input type="checkbox" checked={reducedMotion} onChange={(e) => setReducedMotion(e.target.checked)} data-testid="toggle-reduced-motion" />
          {t('settings.reducedMotion')}
        </label>

        <SliderField label={t('settings.uiScale')} value={Number(uiScale.toFixed(2))} min={0.85} max={1.25} step={0.05} onChange={(v) => setUiScale(Number(v.toFixed(2)))} />
        <div className="mono muted" style={{ fontSize: 11, marginTop: -2 }}>{Math.round(uiScale * 100)}%</div>

        <div className="field" style={{ marginTop: 8, marginBottom: 0 }}>
          <span className="field-label">{t('settings.colorMode')}</span>
          <select className="select" value={colorMode} onChange={(e) => setColorMode(e.target.value as 'bioluminescent' | 'high-contrast')}>
            <option value="bioluminescent">{t('settings.colorBioluminescent')}</option>
            <option value="high-contrast">{t('settings.colorHighContrast')}</option>
          </select>
        </div>
      </div>

      {showShortcuts ? (
        <>
          <div className="row" style={{ justifyContent: 'space-between', margin: '10px 0 6px' }}>
            <span className="section-title" style={{ margin: 0 }}>{t('settings.shortcuts')}</span>
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => {
                for (const [k, v] of Object.entries(DEFAULT_SHORTCUTS)) setShortcut(k, v);
              }}
            >
              <Icon name="refresh" size={12} />
              {locale === 'zh' ? '恢复默认键位' : 'Reset defaults'}
            </button>
          </div>
          <p className="muted" style={{ fontSize: 11, margin: '0 0 7px' }}>{t('settings.shortcutHint')}</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {Object.keys(DEFAULT_SHORTCUTS).map((action) => (
              <div key={action} className="shortcut-row">
                <span style={{ fontSize: 11.5 }}>{t(`shortcut.${action}`)}</span>
                <div className="row" style={{ gap: 7 }}>
                  <span className="kbd">{shortcuts[action] ?? DEFAULT_SHORTCUTS[action]}</span>
                  <button
                    type="button"
                    className={`btn btn-xs${listeningAction === action ? ' btn-amber' : ''}`}
                    onClick={() => setListeningAction(listeningAction === action ? null : action)}
                    data-testid={`rebind-${action}`}
                  >
                    {listeningAction === action ? t('settings.pressKey') : t('settings.rebind')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
