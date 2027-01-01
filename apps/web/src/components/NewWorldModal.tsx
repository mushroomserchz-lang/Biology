import { useEffect, useState } from 'react';
import { useWorkbenchStore } from '../store/workbench';
import { useT } from '../i18n';
import { ModalShell } from './Modal';
import { Icon } from '../icons/Icon';
import { STARTER_PRESETS, WORLD_TEMPLATES } from '../views/worldPresets';

export function NewWorldModal({ onClose }: { onClose: () => void }) {
  const { t, locale } = useT();
  const startNewWorld = useWorkbenchStore((s) => s.startNewWorld);

  const [presetId, setPresetId] = useState('eukaryote-generalist');
  const [templateId, setTemplateId] = useState('sunlit-reef');
  const [zoneMode, setZoneMode] = useState<'normal' | 'special'>('normal');
  const [worldName, setWorldName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const prePreset = sessionStorage.getItem('biology-newworld-preset');
      const preTpl = sessionStorage.getItem('biology-newworld-template');
      if (prePreset && STARTER_PRESETS.some((p) => p.id === prePreset)) setPresetId(prePreset);
      if (preTpl && WORLD_TEMPLATES.some((t) => t.id === preTpl)) setTemplateId(preTpl);
      sessionStorage.removeItem('biology-newworld-preset');
      sessionStorage.removeItem('biology-newworld-template');
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const activeTemplate = WORLD_TEMPLATES.find((t) => t.id === templateId) ?? WORLD_TEMPLATES[1]!;

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await startNewWorld({
        presetId,
        templateId,
        zoneMode,
        ...(worldName.trim() ? { worldName: worldName.trim() } : {})
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title={t('newWorld.title')} icon="globe" onClose={onClose} size="default" testId="new-world-modal">
      <div className="field">
        <span className="field-label">{t('newWorld.name')}</span>
        <input className="input" value={worldName} placeholder={t('newWorld.namePlaceholder')} onChange={(e) => setWorldName(e.target.value)} data-testid="new-world-name-input" />
      </div>

      <div className="field">
        <span className="field-label">{t('newWorld.zone')}</span>
        <div className="grid-2">
          <label className="subcard" style={{ cursor: 'pointer', borderColor: zoneMode === 'normal' ? 'rgba(45,212,191,0.6)' : undefined, marginBottom: 0 }}>
            <div className="row" style={{ gap: 6, fontWeight: 600, color: 'var(--teal-soft)' }}>
              <input type="radio" name="zone-mode" checked={zoneMode === 'normal'} onChange={() => setZoneMode('normal')} data-testid="new-world-zone-normal" />
              {t('zone.normal')}
            </div>
            <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{t('newWorld.zoneNormalDesc')}</div>
          </label>
          <label className="subcard" style={{ cursor: 'pointer', borderColor: zoneMode === 'special' ? 'rgba(245,158,11,0.65)' : undefined, marginBottom: 0 }}>
            <div className="row" style={{ gap: 6, fontWeight: 600, color: 'var(--amber-soft)' }}>
              <input type="radio" name="zone-mode" checked={zoneMode === 'special'} onChange={() => setZoneMode('special')} data-testid="new-world-zone-special" />
              {t('zone.special')}
            </div>
            <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{t('newWorld.zoneSpecialDesc')}</div>
          </label>
        </div>
      </div>

      <div className="field">
        <span className="field-label">{t('newWorld.template')}</span>
        <div className="grid-2" style={{ gap: 6 }}>
          {WORLD_TEMPLATES.map((tpl) => {
            const selected = tpl.id === templateId;
            return (
              <button
                key={tpl.id}
                type="button"
                className={`pool-card${selected ? ' selected' : ''}`}
                style={{ padding: 8 }}
                onClick={() => {
                  setTemplateId(tpl.id);
                  if (tpl.recommendedPresets[0]) setPresetId(tpl.recommendedPresets[0]!);
                }}
                data-testid={`new-world-template-${tpl.id}`}
              >
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong style={{ fontSize: 12, color: selected ? 'var(--teal-soft)' : undefined }}>{locale === 'zh' ? tpl.nameZh : tpl.nameEn}</strong>
                  <span className="mono muted" style={{ fontSize: 10 }}>{tpl.environment.temperatureBase} C</span>
                </div>
                <div className="muted" style={{ fontSize: 10.5, marginTop: 3, lineHeight: 1.4 }}>{locale === 'zh' ? tpl.descZh : tpl.descEn}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="field">
        <span className="field-label">{t('newWorld.preset')}</span>
        <div className="grid-2" style={{ gap: 6 }}>
          {STARTER_PRESETS.map((p) => {
            const selected = p.id === presetId;
            const recommended = activeTemplate.recommendedPresets.includes(p.id);
            return (
              <button
                key={p.id}
                type="button"
                className={`pool-card${selected ? ' selected' : ''}`}
                style={{ padding: 8 }}
                onClick={() => setPresetId(p.id)}
                data-testid={`new-world-preset-${p.id}`}
              >
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong style={{ fontSize: 12, color: selected ? 'var(--teal-soft)' : undefined }}>{locale === 'zh' ? p.nameZh : p.nameEn}</strong>
                  {recommended ? <span className="badge" style={{ fontSize: 9.5 }}>{locale === 'zh' ? '模板推荐' : 'Recommended'}</span> : null}
                </div>
                <div className="mono muted" style={{ fontSize: 10 }}>{p.id}</div>
                <div className="muted" style={{ fontSize: 10.5, marginTop: 3, lineHeight: 1.4 }}>{locale === 'zh' ? p.descZh : p.descEn}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button type="button" className="btn" onClick={onClose}>{t('action.cancel')}</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void submit()} data-testid="new-world-submit">
          <Icon name="flask" size={16} />
          {busy ? '孕育中...' : t('newWorld.submit')}
        </button>
      </div>
    </ModalShell>
  );
}

export default NewWorldModal;
