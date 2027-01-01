import { useState } from 'react';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { SectionTitle } from '../../components/common';
import { Icon } from '../../icons/Icon';
import { STARTER_PRESETS } from '../worldPresets';
import { useUiActions } from '../../components/uiContext';

export function PresetsPanel() {
  const { locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const spawnPresetOrganism = useWorkbenchStore((s) => s.spawnPresetOrganism);
  const saveCustomPreset = useWorkbenchStore((s) => s.saveCustomPreset);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const selected = useWorkbenchStore((s) => s.selectedOrganism);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const { openNewWorld } = useUiActions();

  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');

  if (!world) return null;
  const customPresets = world.savedPresets ?? [];

  return (
    <div data-testid="panel-presets-body">
      <SectionTitle icon="spawn">{locale === 'zh' ? '六种经典单细胞起始祖细胞' : 'Six Classic Single-Cell Starters'}</SectionTitle>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginBottom: 10 }}>
        {STARTER_PRESETS.map((p) => (
          <div key={p.id} className="blueprint-card" data-testid={`starter-preset-${p.id}`}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong style={{ fontSize: 12.5, color: 'var(--teal-soft)' }}>{locale === 'zh' ? p.nameZh : p.nameEn}</strong>
              <span className="mono muted" style={{ fontSize: 9.5 }}>{p.id}</span>
            </div>
            <div className="sub" style={{ fontSize: 11, lineHeight: 1.45 }}>{locale === 'zh' ? p.descZh : p.descEn}</div>
            <div className="row-wrap" style={{ gap: 3 }}>
              {p.tags.map((t) => <span key={t} className="badge badge-muted" style={{ fontSize: 9.5 }}>{t}</span>)}
            </div>
            <div className="row-wrap" style={{ gap: 5, marginTop: 2 }}>
              <button type="button" className="btn btn-xs btn-primary" onClick={() => void spawnPresetOrganism(p.id)}>
                <Icon name="plus" size={14} />
                {locale === 'zh' ? '孵化到当前世界' : 'Spawn here'}
              </button>
              <button
                type="button"
                className="btn btn-xs"
                onClick={() => {
                  try {
                    sessionStorage.setItem('biology-newworld-preset', p.id);
                    sessionStorage.setItem('biology-newworld-template', p.recommendedTemplate);
                  } catch {
                    // Ignore.
                  }
                  openNewWorld();
                }}
              >
                {locale === 'zh' ? '以此祖细胞建新世界' : 'New world with this'}
              </button>
            </div>
          </div>
        ))}
      </div>

      <SectionTitle icon="box" right={<span className="mono muted">{customPresets.length}</span>}>
        {locale === 'zh' ? '世界内玩家自定义预设' : 'Saved Custom Presets'}
      </SectionTitle>
      {customPresets.length === 0 ? (
        <div className="muted" style={{ fontSize: 11.5, marginBottom: 8 }}>{locale === 'zh' ? '暂无保存的自定义预设。可在下方保存选中个体，或在生物名录点击「存为预制」。' : 'No custom presets yet. Save the selected organism below.'}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
          {customPresets.map((p) => (
            <div key={p.id} className="subcard" style={{ marginBottom: 0 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <strong style={{ fontSize: 12 }}>{p.name}</strong>
                  <div className="muted" style={{ fontSize: 10.5 }}>{p.description || p.category}</div>
                </div>
                <button type="button" className="btn btn-xs btn-primary" onClick={() => void spawnPresetOrganism(p.id)}>
                  {locale === 'zh' ? '孵化' : 'Spawn'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <SectionTitle icon="save">{locale === 'zh' ? '将当前选中生物存为预制' : 'Save Selected as Preset'}</SectionTitle>
      <div className="field">
        <input className="input" placeholder={locale === 'zh' ? '预设名称（必填）' : 'Preset name (required)'} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <textarea className="textarea" style={{ minHeight: 52, fontFamily: 'inherit' }} placeholder={locale === 'zh' ? '蓝本特性与培育笔记（可选）' : 'Notes (optional)'} value={desc} onChange={(e) => setDesc(e.target.value)} />
      </div>
      <div className="row-wrap">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={!selected || !name.trim()}
          onClick={() => {
            void saveCustomPreset(name, desc, selected?.id ?? selectedId ?? undefined);
            setName('');
            setDesc('');
          }}
        >
          <Icon name="save" size={14} />
          {locale === 'zh' ? '保存蓝本预设' : 'Save preset'}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => setActiveModal('import-export')}>
          <Icon name="upload" size={14} />
          {locale === 'zh' ? '导入单生物生物码' : 'Import organism biocode'}
        </button>
      </div>
    </div>
  );
}

export default PresetsPanel;
