import { useState } from 'react';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { ProgressMeter, SectionTitle, SliderField } from '../../components/common';
import { clamp } from '../../components/uiHelpers';
import { Icon } from '../../icons/Icon';

export function EpigeneticsPanel() {
  const { locale } = useT();
  const selected = useWorkbenchStore((s) => s.selectedOrganism);
  const applyEpigenetic = useWorkbenchStore((s) => s.applyEpigenetic);
  const refreshWorld = useWorkbenchStore((s) => s.refreshWorld);

  const chromosomes = selected?.genome.chromosomes ?? [];
  const [chromId, setChromId] = useState('');
  const [position, setPosition] = useState(0.25);
  const [methylation, setMethylation] = useState(0.6);
  const [activation, setActivation] = useState(0.2);
  const [busy, setBusy] = useState(false);

  const activeChr = chromosomes.find((c) => c.id === chromId) ?? chromosomes[0] ?? null;
  const marks = (selected?.genome.epigenetics ?? []).filter((m) => !chromId || m.chromosomeId === chromId);

  const submit = async (chromosomeId: string, pos: number, meth: number, act: number) => {
    setBusy(true);
    try {
      await applyEpigenetic(chromosomeId, clamp(pos, 0, 1), clamp(meth, 0, 1), clamp(act, 0, 1));
      await refreshWorld();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="panel-epigenetics-body">
      <div className="notice" style={{ marginBottom: 8 }}>
        <Icon name="layers" size={16} />
        <span>
          {locale === 'zh'
            ? '表观遗传修饰不改变 ATCG 序列本身，而是调节基因启动子可及性。甲基化通常抑制表达，激活标记促进开放；它们可随细胞分裂传递数代后逐渐重置。'
            : 'Epigenetic marks tune promoter accessibility without changing ATCG bases. Methylation silences, activation opens chromatin, and marks decay over generations.'}
        </span>
      </div>

      {!selected ? (
        <div className="muted">{locale === 'zh' ? '请先在 3D 海域或生物名录中选择一只生物。' : 'Select an organism first.'}</div>
      ) : (
        <>
          <SectionTitle icon="sliders">{locale === 'zh' ? `为 ${selected.name} 添加或覆盖标记` : `Edit marks on ${selected.name}`}</SectionTitle>
          <div className="field">
            <span className="field-label">{locale === 'zh' ? '目标染色体' : 'Chromosome'}</span>
            <select className="select" value={activeChr?.id ?? ''} aria-label={locale === 'zh' ? '表观目标染色体' : 'Epigenetic chromosome'} onChange={(e) => setChromId(e.target.value)}>
              {chromosomes.map((c, idx) => (
                <option key={c.id} value={c.id}>{c.label || `Chr ${idx + 1}`}</option>
              ))}
            </select>
          </div>
          <SliderField label={locale === 'zh' ? '染色体相对位置 (0..1)' : 'Relative position (0..1)'} value={position} min={0} max={1} step={0.01} onChange={setPosition} />
          <SliderField label={locale === 'zh' ? '甲基化程度 (抑制)' : 'Methylation (silencing)'} value={methylation} min={0} max={1} step={0.01} onChange={setMethylation} />
          <SliderField label={locale === 'zh' ? '激活程度 (开放)' : 'Activation (opening)'} value={activation} min={0} max={1} step={0.01} onChange={setActivation} />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!activeChr || busy}
            onClick={() => activeChr && void submit(activeChr.id, position, methylation, activation)}
          >
            <Icon name="check" size={14} />
            {busy ? (locale === 'zh' ? '应用中' : 'Applying') : (locale === 'zh' ? '写入表观遗传标记' : 'Write epigenetic mark')}
          </button>
        </>
      )}

      <SectionTitle icon="layers" right={<span className="mono muted">{marks.length}</span>}>
        {locale === 'zh' ? '已有表观遗传标记' : 'Existing Marks'}
      </SectionTitle>
      {marks.length === 0 ? (
        <div className="muted" style={{ fontSize: 11.5 }}>{locale === 'zh' ? '当前筛选条件下暂无标记。上方设置参数即可添加第一条表观遗传修饰。' : 'No marks under current filter.'}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 260, overflowY: 'auto' }}>
          {marks.slice(0, 50).map((m, idx) => (
            <div key={`${m.chromosomeId}-${m.position}-${idx}`} className="subcard" style={{ marginBottom: 0, padding: '6px 8px' }}>
              <div className="row" style={{ justifyContent: 'space-between', fontSize: 11 }}>
                <span className="mono" style={{ color: 'var(--cyan)' }}>{m.chromosomeId.slice(-8)} @ {(m.position * 100).toFixed(1)}%</span>
                <span className="muted mono">{locale === 'zh' ? '稳定代数' : 'Stable'} {m.stabilityGenerations}</span>
              </div>
              <div className="grid-2" style={{ marginTop: 5, gap: 8 }}>
                <div>
                  <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '甲基化' : 'Methylation'} {m.methylation.toFixed(2)}</div>
                  <ProgressMeter value={m.methylation} color="#38bdf8" />
                </div>
                <div>
                  <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '激活' : 'Activation'} {m.activation.toFixed(2)}</div>
                  <ProgressMeter value={m.activation} color="#2dd4bf" />
                </div>
              </div>
              <div className="row" style={{ justifyContent: 'flex-end', marginTop: 5 }}>
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => {
                    setChromId(m.chromosomeId);
                    setPosition(m.position);
                    setMethylation(m.methylation);
                    setActivation(m.activation);
                  }}
                >
                  {locale === 'zh' ? '载入编辑' : 'Load into form'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default EpigeneticsPanel;
