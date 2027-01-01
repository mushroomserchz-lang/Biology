import { useMemo, useState } from 'react';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { SectionTitle, StatBox } from '../../components/common';
import { hueToCss, layoutPhylogeny } from '../../components/uiHelpers';
import { Icon } from '../../icons/Icon';

function genomeLengthOf(chromosomes: Array<{ homologs: string[] }>): number {
  return chromosomes.reduce((acc, c) => acc + c.homologs.reduce((s, h) => s + h.length, 0), 0);
}

export function PhylogenyPanel() {
  const { locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const selectOrganism = useWorkbenchStore((s) => s.selectOrganism);

  const [selectedSpeciesId, setSelectedSpeciesId] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const layout = useMemo(() => {
    if (!world) return null;
    const all = Object.values(world.phylogeny ?? {});
    const nodes = all.slice(0, 150);
    const computed = layoutPhylogeny(nodes, { colGap: 165, rowGap: 42 });
    return { ...computed, nodes, total: all.length };
  }, [world]);

  if (!world || !layout) return null;

  const speciesList = Object.values(world.species);
  const effectiveSelectedId = selectedSpeciesId && world.species[selectedSpeciesId]
    ? selectedSpeciesId
    : layout.items[0]?.node.speciesId ?? speciesList[0]?.id ?? null;
  const selectedSpecies = effectiveSelectedId ? world.species[effectiveSelectedId] : undefined;
  const selectedNode = effectiveSelectedId ? world.phylogeny?.[effectiveSelectedId] : undefined;
  const parentSpecies = selectedSpecies?.parentSpeciesId ? world.species[selectedSpecies.parentSpeciesId] : undefined;
  const livingOfSpecies = effectiveSelectedId ? world.organisms.filter((o) => o.speciesId === effectiveSelectedId) : [];
  const extantCount = selectedSpecies ? (livingOfSpecies.length > 0 ? livingOfSpecies.filter((o) => o.alive).length : selectedSpecies.extantCount) : 0;

  const filteredTable = speciesList.filter((s) => {
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return `${s.commonName} ${s.scientificName}`.toLowerCase().includes(q);
  });

  return (
    <div data-testid="panel-phylogeny-body">
      <div className="grid-3" style={{ marginBottom: 8 }}>
        <StatBox label={locale === 'zh' ? '物种总数' : 'Total species'} value={speciesList.length} tone="teal" />
        <StatBox label={locale === 'zh' ? '现存物种' : 'Extant species'} value={speciesList.filter((s) => s.extinctionGeneration === null).length} tone="cyan" />
        <StatBox label={locale === 'zh' ? '已灭绝物种' : 'Extinct species'} value={speciesList.filter((s) => s.extinctionGeneration !== null).length} tone="amber" />
      </div>

      <SectionTitle icon="tree" right={<span className="muted mono" style={{ fontSize: 10.5 }}>{layout.total}</span>}>
        {locale === 'zh' ? '演化系统树（横向分支拓扑）' : 'Phylogenetic Topology'}
      </SectionTitle>
      {layout.items.length === 0 ? (
        <div className="muted" style={{ fontSize: 11.5, marginBottom: 8 }}>{locale === 'zh' ? '尚未记录系统发育节点。' : 'No phylogeny nodes yet.'}</div>
      ) : (
        <div className="phylo-svg-wrap" style={{ maxHeight: 290, marginBottom: 8 }}>
          <svg width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} style={{ display: 'block', minWidth: Math.min(layout.width, 900) }}>
            {layout.edges.map((e) => (
              <path key={e.id} d={e.d} fill="none" stroke={e.extinct ? '#64748b' : '#2dd4bf'} strokeOpacity={e.extinct ? 0.45 : 0.75} strokeWidth="1.8" strokeDasharray={e.extinct ? '4 4' : undefined} />
            ))}
            {layout.items.map((item) => {
              const sp = world.species[item.node.speciesId];
              const color = hueToCss(sp?.colorHue ?? 190);
              const isSel = item.node.speciesId === effectiveSelectedId;
              const label = sp ? (sp.commonName || sp.scientificName) : item.node.speciesId;
              return (
                <g key={item.node.speciesId} className="phylo-node" onClick={() => setSelectedSpeciesId(item.node.speciesId)}>
                  <circle
                    cx={item.x}
                    cy={item.y}
                    r={isSel ? 9 : 6.5}
                    fill={item.node.extinct ? '#334155' : color}
                    stroke={isSel ? '#ffffff' : color}
                    strokeWidth={isSel ? 2.2 : 1.4}
                    opacity={item.node.extinct ? 0.75 : 1}
                  />
                  <text x={item.x + 12} y={item.y + 4} fill={item.node.extinct ? '#7f97ab' : isSel ? '#ffffff' : '#d3edf5'} fontSize="11" fontWeight={isSel ? 700 : 400}>
                    {label.length > 11 ? `${label.slice(0, 11)}..` : label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {selectedSpecies ? (
        <div className="subcard" style={{ borderColor: 'rgba(45,212,191,0.3)' }}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 5 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{selectedSpecies.commonName || selectedSpecies.scientificName}</div>
              <div className="muted" style={{ fontStyle: 'italic', fontSize: 11 }}>{selectedSpecies.scientificName}</div>
            </div>
            {selectedSpecies.extinctionGeneration === null
              ? <span className="badge">{locale === 'zh' ? '现存支系' : 'Extant'}</span>
              : <span className="badge badge-muted">{locale === 'zh' ? '已灭绝' : 'Extinct'} G{selectedSpecies.extinctionGeneration}</span>}
          </div>

          <div className="kv-grid" style={{ marginBottom: 6 }}>
            <span className="kv-key">{locale === 'zh' ? '代表基因组长度' : 'Genome length'}</span><span className="kv-val">{genomeLengthOf(selectedSpecies.representativeGenome.chromosomes).toLocaleString('en-US')} bp</span>
            <span className="kv-key">{locale === 'zh' ? '染色体数 / 平均倍性' : 'Chromosomes / Ploidy'}</span><span className="kv-val">{selectedSpecies.chromosomeCount} / {selectedSpecies.meanPloidy.toFixed(1)}n</span>
            <span className="kv-key">{locale === 'zh' ? '现存个体数' : 'Extant count'}</span><span className="kv-val">{extantCount}</span>
            <span className="kv-key">{locale === 'zh' ? '起源世代 / 峰值种群' : 'Origin gen / Peak pop'}</span><span className="kv-val">G{selectedSpecies.originGeneration} / {selectedSpecies.peakPopulation}</span>
            <span className="kv-key">{locale === 'zh' ? '母种来源' : 'Parent species'}</span>
            <span className="kv-val">
              {parentSpecies ? (
                <button type="button" className="btn btn-xs" onClick={() => setSelectedSpeciesId(parentSpecies.id)}>{parentSpecies.commonName || parentSpecies.scientificName}</button>
              ) : (locale === 'zh' ? '始祖物种' : 'Root ancestor')}
            </span>
          </div>

          <div className="row-wrap" style={{ marginBottom: 6 }}>
            <span className={`badge${selectedSpecies.reproductiveIsolationFromParent ? ' badge-amber' : ''}`}>
              {selectedSpecies.reproductiveIsolationFromParent
                ? (locale === 'zh' ? '已与母种形成生殖隔离' : 'Reproductively isolated from parent')
                : (locale === 'zh' ? '与母种仍可交配繁育' : 'Compatible with parent species')}
            </span>
            <span className="badge badge-blue mono" style={{ fontSize: 10 }}>
              {locale === 'zh' ? '多细胞指数' : 'Multicell idx'} {selectedSpecies.meanMorphology.multicellularityIndex.toFixed(2)}
            </span>
          </div>

          {(selectedNode?.notableMutations?.length || selectedSpecies.milestoneTags.length) ? (
            <div className="row-wrap" style={{ marginBottom: 6 }}>
              {[...(selectedNode?.notableMutations ?? []), ...selectedSpecies.milestoneTags].slice(0, 8).map((tag, i) => (
                <span key={`${tag}-${i}`} className="badge badge-muted" style={{ fontSize: 10 }}>{tag}</span>
              ))}
            </div>
          ) : null}

          {livingOfSpecies.length > 0 ? (
            <button type="button" className="btn btn-xs btn-primary" onClick={() => void selectOrganism(livingOfSpecies[0]!.id)}>
              <Icon name="target" size={14} />
              {locale === 'zh' ? `在 3D 海域选择该物种个体 (${livingOfSpecies[0]!.name})` : `Select a specimen`}
            </button>
          ) : null}
        </div>
      ) : null}

      <SectionTitle icon="book">{locale === 'zh' ? '物种编目表' : 'Species Catalog Table'}</SectionTitle>
      <input className="input" style={{ marginBottom: 6, height: 28 }} placeholder={locale === 'zh' ? '筛选物种名称' : 'Filter species'} value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="table-scroll" style={{ maxHeight: 230 }}>
        <table className="data-table" style={{ fontSize: 11 }}>
          <thead>
            <tr>
              <th>{locale === 'zh' ? '物种' : 'Species'}</th>
              <th>{locale === 'zh' ? '现存' : 'Alive'}</th>
              <th>{locale === 'zh' ? '起源代' : 'Origin'}</th>
              <th>{locale === 'zh' ? '生殖隔离' : 'Isolation'}</th>
            </tr>
          </thead>
          <tbody>
            {filteredTable.slice(0, 80).map((s) => (
              <tr key={s.id} className={s.id === effectiveSelectedId ? 'selected-row' : undefined} style={{ cursor: 'pointer' }} onClick={() => setSelectedSpeciesId(s.id)}>
                <td>
                  <div>{s.commonName || s.scientificName}</div>
                  <div className="muted" style={{ fontSize: 9.5, fontStyle: 'italic' }}>{s.scientificName}</div>
                </td>
                <td className="mono">{s.extantCount}</td>
                <td className="mono">G{s.originGeneration}</td>
                <td>{s.reproductiveIsolationFromParent ? <span className="badge badge-amber">已隔离</span> : <span className="badge badge-muted">可繁育</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default PhylogenyPanel;
