import { useMemo, useState } from 'react';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { Icon } from '../../icons/Icon';
import { RarityBadge, SectionTitle, StatBox } from '../../components/common';
import { formatSimTime } from '../../components/uiHelpers';

const MILESTONE_KIND_LABELS: Record<string, string> = {
  first_multicellular: '首次多细胞',
  multicellular: '多细胞演化',
  speciation: '物种形成',
  extinction: '物种灭绝',
  endosymbiosis: '内共生事件',
  hgt: '水平基因转移',
  neural: '神经跃迁',
  cancer: '癌变爆发',
  disaster: '环境灾变',
  origin: '生命起源'
};

export function CodexPanel() {
  const { locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const loadDemoWorld = useWorkbenchStore((s) => s.loadDemoWorld);
  const selectOrganism = useWorkbenchStore((s) => s.selectOrganism);

  const [kindFilter, setKindFilter] = useState('all');
  const [speciesQuery, setSpeciesQuery] = useState('');

  const milestones = useMemo(() => {
    if (!world) return [];
    return [...world.milestones].sort((a, b) => b.tick - a.tick);
  }, [world]);

  const kinds = useMemo(() => Array.from(new Set(milestones.map((m) => m.kind))), [milestones]);

  if (!world) return null;
  const st = world.stats;
  const filteredMs = milestones.filter((m) => kindFilter === 'all' || m.kind === kindFilter).slice(0, 80);
  const species = Object.values(world.species)
    .filter((s) => !speciesQuery.trim() || `${s.commonName} ${s.scientificName}`.toLowerCase().includes(speciesQuery.trim().toLowerCase()))
    .sort((a, b) => a.originGeneration - b.originGeneration);

  const statItems = [
    { label: locale === 'zh' ? '出生总数' : 'Births', value: st.births, tone: 'teal' as const },
    { label: locale === 'zh' ? '死亡总数' : 'Deaths', value: st.deaths, tone: 'amber' as const },
    { label: locale === 'zh' ? '突变事件' : 'Mutations', value: st.mutations },
    { label: locale === 'zh' ? '物种形成' : 'Speciations', value: st.speciations, tone: 'cyan' as const },
    { label: locale === 'zh' ? '物种灭绝' : 'Extinctions', value: st.extinctions, tone: 'coral' as const },
    { label: locale === 'zh' ? '内共生次数' : 'Endosymbiosis', value: st.endosymbiosisCount },
    { label: locale === 'zh' ? '水平转移' : 'HGT events', value: st.hgtEvents },
    { label: locale === 'zh' ? '癌症病例' : 'Cancer cases', value: st.cancerCases, tone: st.cancerCases > 0 ? 'coral' as const : undefined },
    { label: locale === 'zh' ? '首次多细胞刻度' : 'First multicell tick', value: st.firstMulticellularTick === null ? '-' : st.firstMulticellularTick }
  ];

  return (
    <div data-testid="panel-codex-body">
      <div className="subcard" style={{ background: 'linear-gradient(135deg, rgba(20,184,166,0.12), rgba(56,189,248,0.08))' }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 5 }}>
          <strong style={{ fontSize: 12.5 }}>{locale === 'zh' ? '快速载入富含里程碑的演示世界' : 'Load Milestone-Rich Demo Worlds'}</strong>
          <span className="badge badge-blue mono">当前 G{world.generationIndex}</span>
        </div>
        <div className="row-wrap">
          <button type="button" className="btn btn-xs btn-primary" onClick={() => void loadDemoWorld('differentiation')}>
            <Icon name="flask" size={14} />
            {locale === 'zh' ? '分化演示' : 'Differentiation'}
          </button>
          <button type="button" className="btn btn-xs btn-amber" onClick={() => void loadDemoWorld('crisis-multicellular')}>
            <Icon name="warning" size={14} />
            {locale === 'zh' ? '癌症危机演示' : 'Cancer Crisis'}
          </button>
          <button type="button" className="btn btn-xs" onClick={() => void loadDemoWorld('hypermutation')}>
            <Icon name="dna" size={14} />
            {locale === 'zh' ? '高突变演示' : 'Hypermutation'}
          </button>
        </div>
      </div>

      <SectionTitle icon="layers">{locale === 'zh' ? '宏观生态统计' : 'Evolution Statistics'}</SectionTitle>
      <div className="grid-3" style={{ marginBottom: 10 }}>
        {statItems.map((it) => <StatBox key={it.label} label={it.label} value={it.value} tone={it.tone} />)}
      </div>

      <SectionTitle icon="clock" right={<span className="mono muted" style={{ fontSize: 11 }}>{milestones.length}</span>}>
        {locale === 'zh' ? '地质里程碑编年史' : 'Milestone Timeline'}
      </SectionTitle>
      <div className="row-wrap" style={{ marginBottom: 8, gap: 4 }}>
        <button type="button" className={`btn btn-xs${kindFilter === 'all' ? ' active' : ''}`} onClick={() => setKindFilter('all')}>
          {locale === 'zh' ? '全部类型' : 'All'}
        </button>
        {kinds.map((k) => (
          <button key={k} type="button" className={`btn btn-xs${kindFilter === k ? ' active' : ''}`} onClick={() => setKindFilter(k)}>
            {MILESTONE_KIND_LABELS[k] ?? k}
          </button>
        ))}
      </div>

      {filteredMs.length === 0 ? (
        <div className="muted" style={{ fontSize: 11.5, marginBottom: 10 }}>{locale === 'zh' ? '当前世界尚未诞生里程碑，可推进世代或载入上方演示场景。' : 'No milestones yet. Advance generations or load a demo.'}</div>
      ) : (
        <div className="milestone-timeline" style={{ marginBottom: 12, maxHeight: 300, overflowY: 'auto' }}>
          {filteredMs.map((m) => (
            <div key={m.id} className={`milestone-entry${m.rarity === 'rare' || m.rarity === 'epic' || m.rarity === 'singularity' ? ' rare-ms' : ''}`}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 3 }}>
                <strong style={{ fontSize: 12, color: '#e2f3f8' }}>{m.title}</strong>
                <span className="row" style={{ gap: 4 }}>
                  <span className="badge badge-muted" style={{ fontSize: 9.5 }}>{MILESTONE_KIND_LABELS[m.kind] ?? m.kind}</span>
                  {m.rarity ? <RarityBadge rarity={m.rarity} /> : null}
                </span>
              </div>
              <div className="sub" style={{ fontSize: 11, lineHeight: 1.45 }}>{m.detail}</div>
              <div className="muted mono" style={{ fontSize: 10, marginTop: 4 }}>
                tick {m.tick} | simTime {formatSimTime(m.simTimeSeconds)} | {locale === 'zh' ? '地质时间约' : 'geo ~'} {Math.round(m.simTimeSeconds * 100)} yr
                {m.organismId ? (
                  <button type="button" className="btn btn-xs" style={{ marginLeft: 8 }} onClick={() => void selectOrganism(m.organismId!)}>
                    {locale === 'zh' ? '定位个体' : 'Locate'}
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      <SectionTitle icon="book" right={<span className="mono muted">{species.length}</span>}>
        {locale === 'zh' ? '物种百科卡片' : 'Species Encyclopedia'}
      </SectionTitle>
      <input className="input" style={{ marginBottom: 8, height: 28 }} placeholder={locale === 'zh' ? '搜索拉丁学名或中文名' : 'Search scientific or common name'} value={speciesQuery} onChange={(e) => setSpeciesQuery(e.target.value)} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {species.slice(0, 40).map((s) => {
          const traits = Object.entries(s.traitsSummary).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4);
          return (
            <div key={s.id} className="blueprint-card">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 12.5 }}>{s.commonName || s.scientificName}</div>
                  <div className="muted" style={{ fontStyle: 'italic', fontSize: 10.5 }}>{s.scientificName}</div>
                </div>
                <span className={`badge${s.extinctionGeneration !== null ? ' badge-muted' : ''}`}>
                  {s.extinctionGeneration !== null ? `灭绝于 G${s.extinctionGeneration}` : `现存 ${s.extantCount}`}
                </span>
              </div>
              <div className="kv-grid" style={{ fontSize: 10.5 }}>
                <span className="kv-key">{locale === 'zh' ? '染色体 / 倍性' : 'Chr / Ploidy'}</span><span className="kv-val">{s.chromosomeCount} / {s.meanPloidy.toFixed(1)}n</span>
                <span className="kv-key">{locale === 'zh' ? '体长 / 附肢' : 'Length / Appendages'}</span><span className="kv-val">{s.meanMorphology.length.toFixed(2)} / {s.meanMorphology.appendages.toFixed(1)}</span>
                <span className="kv-key">{locale === 'zh' ? '多细胞指数' : 'Multicell index'}</span><span className="kv-val">{s.meanMorphology.multicellularityIndex.toFixed(2)}</span>
              </div>
              {traits.length > 0 ? (
                <div className="muted mono" style={{ fontSize: 10 }}>
                  {traits.map(([k, v]) => `${k}: ${v.toFixed(2)}`).join('  |  ')}
                </div>
              ) : null}
              {s.milestoneTags.length > 0 ? (
                <div className="row-wrap" style={{ gap: 3 }}>
                  {s.milestoneTags.slice(0, 4).map((t) => <span key={t} className="badge badge-blue" style={{ fontSize: 9.5 }}>{t}</span>)}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default CodexPanel;
