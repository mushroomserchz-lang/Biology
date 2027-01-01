import { useMemo, useState } from 'react';
import type { Organism } from '@biology/shared';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { Icon } from '../../icons/Icon';
import { formatNumber } from '../../components/uiHelpers';

type SortKey = 'generation' | 'cells' | 'health' | 'energy' | 'name';

export function OrganismsPanel() {
  const { locale, t } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const selectOrganism = useWorkbenchStore((s) => s.selectOrganism);
  const cloneOrganism = useWorkbenchStore((s) => s.cloneOrganism);
  const mateOrganisms = useWorkbenchStore((s) => s.mateOrganisms);
  const collectGamete = useWorkbenchStore((s) => s.collectGamete);
  const saveCustomPreset = useWorkbenchStore((s) => s.saveCustomPreset);
  const pushToast = useWorkbenchStore((s) => s.pushToast);

  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('cells');
  const [speciesFilter, setSpeciesFilter] = useState('');
  const [aliveOnly, setAliveOnly] = useState(true);
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useState(0);
  const [mateParentA, setMateParentA] = useState<Organism | null>(null);
  const [mateParentBId, setMateParentBId] = useState('');

  const filtered = useMemo(() => {
    if (!world) return [];
    const q = query.trim().toLowerCase();
    const list = world.organisms.filter((o) => {
      if (aliveOnly && !o.alive) return false;
      if (speciesFilter && o.speciesId !== speciesFilter) return false;
      if (!q) return true;
      const sp = world.species[o.speciesId];
      const hay = `${o.name} ${o.id} ${o.lineageId} ${sp?.commonName ?? ''} ${sp?.scientificName ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'cells': return b.body.cells.length - a.body.cells.length || b.generationIndex - a.generationIndex;
        case 'health': return b.health - a.health;
        case 'energy': return b.energy / Math.max(1, b.maxEnergy) - a.energy / Math.max(1, a.maxEnergy);
        case 'name': return a.name.localeCompare(b.name, 'zh');
        default: return b.generationIndex - a.generationIndex || b.body.cells.length - a.body.cells.length;
      }
    });
  }, [world, query, sortBy, speciesFilter, aliveOnly]);

  if (!world) return <div className="muted">{t('app.initializing')}</div>;

  const effectivePageSize = Math.min(80, Math.max(1, pageSize));
  const totalPages = Math.max(1, Math.ceil(filtered.length / effectivePageSize));
  const safePage = Math.min(page, totalPages - 1);
  const rows = filtered.slice(safePage * effectivePageSize, safePage * effectivePageSize + effectivePageSize);
  const speciesOptions = Object.values(world.species);

  return (
    <div data-testid="panel-organisms-body">
      <div className="row-wrap" style={{ marginBottom: 7 }}>
        <div style={{ position: 'relative', flex: '1 1 150px', minWidth: 130 }}>
          <input
            className="input"
            style={{ paddingLeft: 27, height: 29 }}
            value={query}
            placeholder={locale === 'zh' ? '搜索名称、物种或编号' : 'Search name, species, id'}
            aria-label={t('action.search')}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
          <span style={{ position: 'absolute', left: 7, top: 6, color: 'var(--text-muted)', pointerEvents: 'none' }}>
            <Icon name="search" size={16} />
          </span>
        </div>
        <select className="select" style={{ width: 92, flexShrink: 0 }} value={sortBy} aria-label={locale === 'zh' ? '排序方式' : 'Sort by'} onChange={(e) => setSortBy(e.target.value as SortKey)}>
          <option value="cells">{locale === 'zh' ? '按细胞数' : 'By cells'}</option>
          <option value="generation">{locale === 'zh' ? '按世代' : 'By generation'}</option>
          <option value="health">{locale === 'zh' ? '按健康度' : 'By health'}</option>
          <option value="energy">{locale === 'zh' ? '按能量比' : 'By energy'}</option>
          <option value="name">{locale === 'zh' ? '按名称' : 'By name'}</option>
        </select>
      </div>

      <div className="row-wrap" style={{ marginBottom: 7, fontSize: 11, color: 'var(--text-muted)' }}>
        <select className="select" style={{ width: 132, fontSize: 11, padding: '3px 6px' }} value={speciesFilter} aria-label={t('common.species')} onChange={(e) => { setSpeciesFilter(e.target.value); setPage(0); }}>
          <option value="">{locale === 'zh' ? '全部物种' : 'All species'}</option>
          {speciesOptions.slice(0, 120).map((s) => (
            <option key={s.id} value={s.id}>{s.commonName || s.scientificName}</option>
          ))}
        </select>
        <label className="row" style={{ gap: 4, cursor: 'pointer' }}>
          <input type="checkbox" checked={aliveOnly} onChange={(e) => { setAliveOnly(e.target.checked); setPage(0); }} />
          {locale === 'zh' ? '仅存活' : 'Alive only'}
        </label>
        <select className="select" style={{ width: 78, fontSize: 11, padding: '3px 6px' }} value={pageSize} aria-label={locale === 'zh' ? '每页条数' : 'Page size'} onChange={(e) => { setPageSize(Math.min(80, Number(e.target.value))); setPage(0); }}>
          <option value={25}>25 / {locale === 'zh' ? '页' : 'pg'}</option>
          <option value={50}>50 / {locale === 'zh' ? '页' : 'pg'}</option>
          <option value={80}>80 / {locale === 'zh' ? '页' : 'pg'}</option>
        </select>
        <span className="spacer" />
        <span className="mono">{t('common.total', { count: filtered.length })}</span>
      </div>

      {mateParentA ? (
        <div className="subcard" style={{ borderColor: 'rgba(245,158,11,0.35)', background: 'rgba(245,158,11,0.07)' }}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: 11.5, color: '#fde68a' }}>
              {locale === 'zh' ? '配对亲本 A：' : 'Parent A: '}<strong>{mateParentA.name}</strong>
            </span>
            <button type="button" className="btn btn-xs" onClick={() => setMateParentA(null)}>{t('action.cancel')}</button>
          </div>
          <div className="row" style={{ marginBottom: 6 }}>
            <select className="select" style={{ fontSize: 11.5 }} value={mateParentBId} onChange={(e) => setMateParentBId(e.target.value)} aria-label={locale === 'zh' ? '选择亲本 B' : 'Select parent B'}>
              <option value="">{locale === 'zh' ? '选择亲本 B...' : 'Choose parent B...'}</option>
              {world.organisms.filter((o) => o.alive && o.id !== mateParentA.id).slice(0, 300).map((o) => (
                <option key={o.id} value={o.id}>{o.name} (G{o.generationIndex}, {o.body.cells.length}c)</option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={!mateParentBId}
            onClick={() => {
              void mateOrganisms(mateParentA.id, mateParentBId, true);
              setMateParentA(null);
              setMateParentBId('');
            }}
          >
            <Icon name="flask" size={14} />
            {locale === 'zh' ? '执行人工配对繁殖' : 'Breed selected pair'}
          </button>
        </div>
      ) : null}

      <div className="table-scroll" style={{ maxHeight: 360 }} data-testid="organisms-list">
        {rows.map((o) => {
          const sp = world.species[o.speciesId];
          const selected = o.id === selectedId;
          const energyRatio = Math.max(0, Math.min(1, o.energy / Math.max(1, o.maxEnergy)));
          return (
            <div
              key={o.id}
              style={{
                padding: '6px 8px',
                borderBottom: '1px solid rgba(94,234,212,0.08)',
                cursor: 'pointer',
                opacity: o.alive ? 1 : 0.55,
                background: selected ? 'rgba(45,212,191,0.13)' : 'transparent'
              }}
              data-testid={`organism-row-${o.id}`}
              onClick={() => void selectOrganism(o.id)}
            >
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 3 }}>
                <div className="row" style={{ minWidth: 0, gap: 6 }}>
                  <strong className="ellipsis" style={{ fontSize: 12, color: selected ? '#ecfeff' : 'var(--text-main)' }} title={o.name}>{o.name}</strong>
                  <span className="muted ellipsis" style={{ fontSize: 10.5 }} title={sp?.commonName ?? o.speciesId}>{sp?.commonName ?? o.speciesId}</span>
                </div>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--cyan)', flexShrink: 0 }}>G{o.generationIndex} | {o.body.cells.length}{locale === 'zh' ? '细胞' : 'c'}</span>
              </div>
              <div className="row mono" style={{ gap: 10, fontSize: 10.5, marginBottom: 5, whiteSpace: 'nowrap' }}>
                <span style={{ color: o.health < 0.35 ? 'var(--coral)' : 'var(--teal-soft)' }}>{t('common.health')} {Math.round(o.health * 100)}%</span>
                <span className="muted">{t('common.energyRatio')} {Math.round(energyRatio * 100)}%</span>
                <span className={`badge ${o.alive ? '' : 'badge-muted'}`} style={{ fontSize: 9, padding: '0 5px' }}>{o.alive ? t('common.alive') : t('common.dead')}</span>
              </div>
              <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                <button type="button" className="btn btn-xs" style={{ whiteSpace: 'nowrap', flexShrink: 0 }} title={locale === 'zh' ? '克隆该个体' : 'Clone'} onClick={() => void cloneOrganism(o.id)}>
                  {locale === 'zh' ? '克隆' : 'Clone'}
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  title={locale === 'zh' ? '选择另一亲本进行配对繁殖' : 'Breed with partner'}
                  onClick={() => {
                    setMateParentA(o);
                    setMateParentBId(world.organisms.find((m) => m.alive && m.id !== o.id)?.id ?? '');
                  }}
                >
                  {locale === 'zh' ? '配对繁殖' : 'Breed'}
                </button>
                <button type="button" className="btn btn-xs" style={{ whiteSpace: 'nowrap', flexShrink: 0 }} title={locale === 'zh' ? '采集配子到配子库' : 'Collect gamete'} onClick={() => void collectGamete(o.id)}>
                  {locale === 'zh' ? '收集配子' : 'Gamete'}
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  title={locale === 'zh' ? '保存为自定义预设蓝本' : 'Save as preset'}
                  onClick={() => {
                    void saveCustomPreset(`${o.name} 蓝本`, `${sp?.commonName ?? '生物'}自定义预制，保存于第 ${world.generationIndex} 代`, o.id);
                    pushToast(locale === 'zh' ? `已将「${o.name}」提交保存为预设` : `Saving preset for ${o.name}`, 'info');
                  }}
                >
                  {locale === 'zh' ? '存为预制' : 'Preset'}
                </button>
              </div>
            </div>
          );
        })}
        {rows.length === 0 ? (
          <div className="muted" style={{ textAlign: 'center', padding: 16 }}>{t('common.none')}</div>
        ) : null}
      </div>

      <div className="row" style={{ justifyContent: 'space-between', marginTop: 6, fontSize: 11, color: 'var(--text-muted)' }}>
        <button type="button" className="btn btn-xs" disabled={safePage <= 0} onClick={() => setPage(Math.max(0, safePage - 1))}>{t('action.previous')}</button>
        <span className="mono">{safePage + 1} / {totalPages}</span>
        <button type="button" className="btn btn-xs" disabled={safePage >= totalPages - 1} onClick={() => setPage(safePage + 1)}>{t('action.next')}</button>
      </div>
      <div className="muted" style={{ marginTop: 5, fontSize: 10.5 }}>
        {locale === 'zh'
          ? `世界总个体 ${formatNumber(world.organisms.length)}，背景池群落规模 ${formatNumber(world.backgroundPools.reduce((acc, p) => acc + p.count, 0))}。列表单页最多渲染 80 行以保障流畅。`
          : `${formatNumber(world.organisms.length)} total organisms, ${formatNumber(world.backgroundPools.reduce((acc, p) => acc + p.count, 0))} background pool members. DOM capped at 80 rows per page.`}
      </div>
    </div>
  );
}

export default OrganismsPanel;
