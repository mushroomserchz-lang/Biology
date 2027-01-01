import { useState } from 'react';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { EmptyState, ProgressMeter, SectionTitle } from '../../components/common';
import { Icon } from '../../icons/Icon';
import { formatSimTime } from '../../components/uiHelpers';

function genomeBp(orgOrSampleGenome: { chromosomes: Array<{ homologs: string[] }> }): number {
  return orgOrSampleGenome.chromosomes.reduce((acc, c) => acc + c.homologs.reduce((s, h) => s + h.length, 0), 0);
}

export function IncubatorPanel() {
  const { locale, t } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const fertilizeFromBank = useWorkbenchStore((s) => s.fertilizeFromBank);
  const startEmbryoCulture = useWorkbenchStore((s) => s.startEmbryoCulture);
  const mateOrganisms = useWorkbenchStore((s) => s.mateOrganisms);
  const collectGamete = useWorkbenchStore((s) => s.collectGamete);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);

  const [spermId, setSpermId] = useState('');
  const [ovumId, setOvumId] = useState('');
  const [parentAId, setParentAId] = useState(selectedId ?? '');
  const [parentBId, setParentBId] = useState('');
  const [embryoAId, setEmbryoAId] = useState(selectedId ?? '');
  const [embryoBId, setEmbryoBId] = useState('');
  const [embryoLabel, setEmbryoLabel] = useState('');

  if (!world) return null;
  const sperm = world.gameteBank.filter((g) => g.kind === 'sperm');
  const ova = world.gameteBank.filter((g) => g.kind === 'ovum');
  const effectiveSperm = sperm.some((s) => s.id === spermId) ? spermId : (sperm[0]?.id ?? '');
  const effectiveOvum = ova.some((o) => o.id === ovumId) ? ovumId : (ova[0]?.id ?? '');
  const aliveOrgs = world.organisms.filter((o) => o.alive).slice(0, 300);

  return (
    <div data-testid="panel-incubator-body">
      <div className="grid-3" style={{ marginBottom: 8 }}>
        <div className="subcard" style={{ marginBottom: 0, padding: 6 }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '配子库样本' : 'Gametes'}</div>
          <div className="mono" style={{ fontSize: 14, fontWeight: 700, color: 'var(--teal-soft)' }}>{world.gameteBank.length}</div>
        </div>
        <div className="subcard" style={{ marginBottom: 0, padding: 6 }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '精子 / 卵细胞' : 'Sperm / Ova'}</div>
          <div className="mono" style={{ fontSize: 14 }}>{sperm.length} / {ova.length}</div>
        </div>
        <div className="subcard" style={{ marginBottom: 0, padding: 6 }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '培养中胚胎' : 'Cultures'}</div>
          <div className="mono" style={{ fontSize: 14, color: 'var(--amber-soft)' }}>{world.embryoCultures.filter((c) => c.status === 'incubating').length}</div>
        </div>
      </div>

      <SectionTitle icon="drop">{locale === 'zh' ? '配子库体外受精' : 'In Vitro Fertilization'}</SectionTitle>
      {world.gameteBank.length === 0 ? (
        <EmptyState icon="drop" text={locale === 'zh' ? '配子库暂为空' : 'Gamete bank is empty'} hint={locale === 'zh' ? '在下方输入个体编号或前往生物名录点击「收集配子」即可采集精子或卵细胞。' : 'Collect gametes from the organism roster first.'} />
      ) : (
        <div className="subcard">
          <div className="field">
            <span className="field-label">{locale === 'zh' ? '精子样本 (sperm)' : 'Sperm sample'}</span>
            <select className="select" value={effectiveSperm} onChange={(e) => setSpermId(e.target.value)} aria-label="选择精子样本">
              {sperm.map((s) => (
                <option key={s.id} value={s.id}>{s.id.slice(0, 14)} | {genomeBp(s.genome)} bp | {formatSimTime(s.createdAtSimSeconds)}</option>
              ))}
              {sperm.length === 0 ? <option value="">{locale === 'zh' ? '暂无精子样本' : 'No sperm samples'}</option> : null}
            </select>
          </div>
          <div className="field">
            <span className="field-label">{locale === 'zh' ? '卵细胞样本 (ovum)' : 'Ovum sample'}</span>
            <select className="select" value={effectiveOvum} onChange={(e) => setOvumId(e.target.value)} aria-label="选择卵细胞样本">
              {ova.map((s) => (
                <option key={s.id} value={s.id}>{s.id.slice(0, 14)} | {genomeBp(s.genome)} bp | {formatSimTime(s.createdAtSimSeconds)}</option>
              ))}
              {ova.length === 0 ? <option value="">{locale === 'zh' ? '暂无卵细胞样本' : 'No ovum samples'}</option> : null}
            </select>
          </div>
          <button type="button" className="btn btn-primary btn-sm" disabled={!effectiveSperm || !effectiveOvum} onClick={() => void fertilizeFromBank(effectiveSperm, effectiveOvum)}>
            <Icon name="flask" size={14} />
            {locale === 'zh' ? '精卵结合' : 'Fertilize'}
          </button>
        </div>
      )}

      <SectionTitle icon="cell">{locale === 'zh' ? '快速采集当前个体配子' : 'Collect Gamete by ID'}</SectionTitle>
      <div className="row" style={{ marginBottom: 8 }}>
        <select className="select" value={selectedId ?? ''} onChange={(e) => e.target.value && void collectGamete(e.target.value)} aria-label={locale === 'zh' ? '选择个体采集配子' : 'Collect gamete from organism'}>
          <option value="">{locale === 'zh' ? '从下拉选择个体立即采集配子...' : 'Pick an organism to collect gamete...'}</option>
          {aliveOrgs.map((o) => (
            <option key={o.id} value={o.id}>{o.name} (G{o.generationIndex})</option>
          ))}
        </select>
      </div>

      <SectionTitle icon="cell">{locale === 'zh' ? '人工授精配对' : 'Artificial Breeding Pair'}</SectionTitle>
      <div className="grid-2">
        <select className="select" value={parentAId} onChange={(e) => setParentAId(e.target.value)} aria-label={locale === 'zh' ? '配对亲本甲' : 'Parent A'}>
          <option value="">{locale === 'zh' ? '亲本 A' : 'Parent A'}</option>
          {aliveOrgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        <select className="select" value={parentBId} onChange={(e) => setParentBId(e.target.value)} aria-label={locale === 'zh' ? '配对亲本乙' : 'Parent B'}>
          <option value="">{locale === 'zh' ? '亲本 B' : 'Parent B'}</option>
          {aliveOrgs.filter((o) => o.id !== parentAId).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </div>
      <button type="button" className="btn btn-sm btn-primary" disabled={!parentAId || !parentBId} onClick={() => void mateOrganisms(parentAId, parentBId, true)}>
        {locale === 'zh' ? '触发人工配对' : 'Mate pair'}
      </button>

      <div className="divider" />
      <SectionTitle icon="flask">{locale === 'zh' ? '启动胚胎体外培养' : 'Start Embryo Culture'}</SectionTitle>
      <div className="grid-2">
        <select className="select" value={embryoAId} onChange={(e) => setEmbryoAId(e.target.value)} aria-label={locale === 'zh' ? '培养亲本甲' : 'Culture parent A'}>
          <option value="">{locale === 'zh' ? '亲本 A (必选)' : 'Parent A (required)'}</option>
          {aliveOrgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        <select className="select" value={embryoBId} onChange={(e) => setEmbryoBId(e.target.value)} aria-label={locale === 'zh' ? '培养亲本乙' : 'Culture parent B'}>
          <option value="">{locale === 'zh' ? '亲本 B (留空则无性单培养)' : 'Parent B (optional)'}</option>
          {aliveOrgs.filter((o) => o.id !== embryoAId).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </div>
      <input className="input" style={{ marginBottom: 7 }} placeholder={locale === 'zh' ? '培养皿标签（可选）' : 'Culture label (optional)'} value={embryoLabel} onChange={(e) => setEmbryoLabel(e.target.value)} />
      <button
        type="button"
        className="btn btn-sm btn-primary"
        disabled={!embryoAId}
        onClick={() => {
          void startEmbryoCulture(embryoAId, embryoBId || null, embryoLabel.trim() || `培养皿 G${world.generationIndex}`);
          setEmbryoLabel('');
        }}
      >
        <Icon name="plus" size={14} />
        {locale === 'zh' ? '开始胚胎培养' : 'Start culture'}
      </button>

      <SectionTitle icon="layers" right={<span className="mono muted">{world.embryoCultures.length}</span>}>
        {locale === 'zh' ? '胚胎培养列表' : 'Embryo Cultures'}
      </SectionTitle>
      {world.embryoCultures.length === 0 ? (
        <div className="muted" style={{ fontSize: 11 }}>{t('common.none')}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {[...world.embryoCultures].slice(-16).reverse().map((c) => (
            <div key={c.id} className="subcard" style={{ marginBottom: 0, padding: '6px 8px' }}>
              <div className="row" style={{ justifyContent: 'space-between', fontSize: 11.5 }}>
                <strong>{c.label}</strong>
                <span className={`badge${c.status === 'completed' ? '' : c.status === 'failed' ? ' badge-coral' : ' badge-amber'}`}>
                  {c.status === 'incubating' ? '孵化中' : c.status === 'completed' ? '已完成' : '失败'}
                </span>
              </div>
              <ProgressMeter value={c.progress} max={1} label={`${Math.round(c.progress * 100)}%`} />
              {c.notes.length > 0 ? <div className="muted" style={{ fontSize: 10.5, marginTop: 3 }}>{c.notes[c.notes.length - 1]}</div> : null}
            </div>
          ))}
        </div>
      )}

      {world.gameteBank.length > 0 ? (
        <>
          <SectionTitle icon="book">{locale === 'zh' ? '配子样本档案' : 'Gamete Bank Table'}</SectionTitle>
          <div className="table-scroll" style={{ maxHeight: 170 }}>
            <table className="data-table" style={{ fontSize: 10.5 }}>
              <thead><tr><th>ID</th><th>类型</th><th>bp</th><th>来源</th></tr></thead>
              <tbody>
                {world.gameteBank.slice(-25).reverse().map((g) => (
                  <tr key={g.id}>
                    <td className="mono">{g.id.slice(0, 11)}</td>
                    <td>{g.kind === 'sperm' ? '精子' : '卵细胞'}</td>
                    <td className="mono">{genomeBp(g.genome)}</td>
                    <td className="mono">{g.sourceOrganismId.slice(0, 10)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}

export default IncubatorPanel;
