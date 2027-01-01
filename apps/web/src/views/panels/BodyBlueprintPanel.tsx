import { useMemo, useState } from 'react';
import type { BodyCellNode } from '@biology/shared';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { OrganismTargetBar, ProgressMeter, SectionTitle } from '../../components/common';
import { cellLineageColor, clamp, lineageKindLabel } from '../../components/uiHelpers';
import { Icon } from '../../icons/Icon';

type Plane = 'xy' | 'xz' | 'yz';

export function BodyBlueprintPanel() {
  const { locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const selected = useWorkbenchStore((s) => s.selectedOrganism);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const openPanel = useWorkbenchStore((s) => s.openPanel);

  const [plane, setPlane] = useState<Plane>('xy');
  const [offset, setOffset] = useState<number | null>(null);
  const [projectAll, setProjectAll] = useState(false);
  const [inspectCellId, setInspectCellId] = useState<string | null>(null);

  const org = selected ?? world?.organisms.find((o) => o.id === selectedId) ?? world?.organisms[0] ?? null;

  const bodyData = useMemo(() => {
    if (!org) return null;
    const cells = org.body.cells;
    const sliceAxis: 'ix' | 'iy' | 'iz' = plane === 'xy' ? 'iz' : plane === 'xz' ? 'iy' : 'ix';
    const hAxis: 'ix' | 'iy' | 'iz' = plane === 'yz' ? 'iy' : 'ix';
    const vAxis: 'ix' | 'iy' | 'iz' = plane === 'xy' ? 'iy' : 'iz';

    const axisVals = Array.from(new Set(cells.map((c) => c[sliceAxis]))).sort((a, b) => a - b);
    const medianOffset = axisVals[Math.floor(axisVals.length / 2)] ?? 0;
    const sliceOffset = offset === null || !axisVals.includes(offset) ? medianOffset : offset;

    const shown = projectAll ? cells : cells.filter((c) => c[sliceAxis] === sliceOffset);
    const hVals = shown.map((c) => c[hAxis]);
    const vVals = shown.map((c) => c[vAxis]);
    const minH = Math.min(0, ...(hVals.length ? hVals : [0])) - 2;
    const maxH = Math.max(4, ...(hVals.length ? hVals : [4])) + 2;
    const minV = Math.min(0, ...(vVals.length ? vVals : [0])) - 2;
    const maxV = Math.max(4, ...(vVals.length ? vVals : [4])) + 2;

    const proportions = new Map<string, number>();
    for (const c of cells) proportions.set(c.kind, (proportions.get(c.kind) ?? 0) + 1);

    return { cells, sliceAxis, hAxis, vAxis, sliceOffset, axisVals, shown, minH, maxH, minV, maxV, proportions };
  }, [org, plane, offset, projectAll]);

  if (!org || !bodyData) {
    return (
      <div>
        <OrganismTargetBar />
        <div className="muted">{locale === 'zh' ? '选择生物后显示其体细胞三维切片。' : 'Select an organism to inspect body slices.'}</div>
      </div>
    );
  }

  const { cells, sliceAxis, hAxis, vAxis, sliceOffset, axisVals, shown, minH, maxH, minV, maxV, proportions } = bodyData;
  const scale = Math.max(13, Math.min(28, 360 / Math.max(maxH - minH + 1, maxV - minV + 1, 8)));
  const svgW = (maxH - minH + 1) * scale + 40;
  const svgH = (maxV - minV + 1) * scale + 40;
  const cx = (c: BodyCellNode) => 20 + (c[hAxis] - minH + 0.5) * scale;
  const cy = (c: BodyCellNode) => 20 + (maxV - c[vAxis] + 0.5) * scale;
  const inspected = cells.find((c) => c.id === inspectCellId) ?? shown[0] ?? null;
  const sortedProp = [...proportions.entries()].sort((a, b) => b[1] - a[1]);
  const cancerOriginIds = new Set(org.body.cancers.map((c) => c.originCellId));

  return (
    <div data-testid="panel-bodyBlueprint-body">
      <OrganismTargetBar />
      <div className="grid-3" style={{ marginBottom: 8 }}>
        <div className="subcard" style={{ marginBottom: 0, padding: '5px 7px' }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '体细胞总数' : 'Body cells'}</div>
          <div className="mono" style={{ fontSize: 13, color: 'var(--teal-soft)', fontWeight: 700 }}>{cells.length}</div>
        </div>
        <div className="subcard" style={{ marginBottom: 0, padding: '5px 7px' }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '估计体积' : 'Volume'}</div>
          <div className="mono" style={{ fontSize: 13 }}>{org.body.estimatedVolume.toFixed(0)}</div>
        </div>
        <div className="subcard" style={{ marginBottom: 0, padding: '5px 7px' }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '表面积' : 'Surface'}</div>
          <div className="mono" style={{ fontSize: 13 }}>{org.body.surfaceArea.toFixed(0)}</div>
        </div>
      </div>

      <div className="kv-grid subcard" style={{ fontSize: 11 }}>
        <span className="kv-key">{locale === 'zh' ? '鞭毛 / 附肢' : 'Flagella / Appendages'}</span><span className="kv-val">{org.body.flagellaCount} / {org.body.appendageCount}</span>
        <span className="kv-key">{locale === 'zh' ? '光合表面积' : 'Photosynthetic area'}</span><span className="kv-val">{org.body.photosyntheticSurface.toFixed(2)}</span>
        <span className="kv-key">{locale === 'zh' ? '包围盒范围' : 'Bounds'}</span>
        <span className="kv-val" style={{ fontSize: 10 }}>
          ({org.body.bounds.min.x},{org.body.bounds.min.y},{org.body.bounds.min.z}) .. ({org.body.bounds.max.x},{org.body.bounds.max.y},{org.body.bounds.max.z})
        </span>
      </div>

      <SectionTitle icon="grid">{locale === 'zh' ? '体细胞断层切片编辑器' : 'Cross-section Tomography'}</SectionTitle>
      <div className="row-wrap" style={{ marginBottom: 6 }}>
        {(['xy', 'xz', 'yz'] as Plane[]).map((p) => (
          <button key={p} type="button" className={`btn btn-xs${plane === p ? ' active' : ''}`} onClick={() => { setPlane(p); setOffset(null); }}>
            {p.toUpperCase()} {locale === 'zh' ? '平面' : 'plane'}
          </button>
        ))}
        <span className="spacer" />
        <label className="row" style={{ gap: 4, fontSize: 11, cursor: 'pointer' }}>
          <input type="checkbox" checked={projectAll} onChange={(e) => setProjectAll(e.target.checked)} />
          {locale === 'zh' ? '全层投影' : 'Project all'}
        </label>
      </div>

      <div className="row" style={{ marginBottom: 6, fontSize: 11.5 }}>
        <span className="muted">{sliceAxis.toUpperCase()} = </span>
        <input
          type="range"
          min={clamp(axisVals[0] ?? 0, -999, 999)}
          max={axisVals.length ? axisVals[axisVals.length - 1]! : 1}
          step={1}
          value={sliceOffset}
          aria-label={locale === 'zh' ? '切片层位置' : 'Slice offset'}
          onChange={(e) => setOffset(Number(e.target.value))}
        />
        <span className="mono" style={{ width: 56, textAlign: 'right', color: 'var(--teal-soft)' }}>{sliceOffset}</span>
      </div>

      <div className="slice-svg-wrap" style={{ maxHeight: 300, display: 'flex', justifyContent: 'center', marginBottom: 7 }}>
        <svg width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`}>
          {Array.from({ length: Math.floor(maxH - minH + 1) }, (_, i) => (
            <line key={`gh-${i}`} x1={20 + i * scale} y1={20} x2={20 + i * scale} y2={svgH - 20} stroke="rgba(94,234,212,0.06)" strokeWidth="1" />
          ))}
          {Array.from({ length: Math.floor(maxV - minV + 1) }, (_, i) => (
            <line key={`gv-${i}`} x1={20} y1={20 + i * scale} x2={svgW - 20} y2={20 + i * scale} stroke="rgba(94,234,212,0.06)" strokeWidth="1" />
          ))}
          {(projectAll ? [...cells].sort((a, b) => a[sliceAxis] - b[sliceAxis]) : shown).map((c) => {
            const inSlice = c[sliceAxis] === sliceOffset;
            const isCancerOrigin = cancerOriginIds.has(c.id);
            return (
              <circle
                key={c.id}
                cx={cx(c)}
                cy={cy(c)}
                r={Math.max(3.5, scale * 0.42)}
                fill={cellLineageColor(c.kind)}
                fillOpacity={projectAll && !inSlice ? 0.25 : Math.max(0.35, c.health)}
                stroke={isCancerOrigin ? '#fb7185' : inSlice ? '#e2f3f8' : 'none'}
                strokeWidth={isCancerOrigin ? 2 : 0.8}
                strokeOpacity={inSlice || isCancerOrigin ? 0.9 : 0.2}
                style={{ cursor: 'pointer' }}
                onClick={() => setInspectCellId(c.id)}
              >
                <title>{`${lineageKindLabel(c.kind, locale)} | hp ${(c.health * 100).toFixed(0)}% | pos (${c.ix}, ${c.iy}, ${c.iz})`}</title>
              </circle>
            );
          })}
        </svg>
      </div>

      {inspected ? (
        <div className="subcard mono" style={{ fontSize: 10.5 }}>
          <div style={{ color: cellLineageColor(inspected.kind) }}>{lineageKindLabel(inspected.kind, locale)} ({inspected.kind})</div>
          <div className="muted">pos=({inspected.ix}, {inspected.iy}, {inspected.iz}) hp={inspected.health.toFixed(2)} E={inspected.energy.toFixed(1)} age={inspected.age.toFixed(1)}</div>
          <div className="muted">diffStage={inspected.differentiationStage.toFixed(2)} somaticMut={inspected.somaticMutations} methyl={inspected.methylationLocal.toFixed(2)}</div>
        </div>
      ) : null}

      <SectionTitle icon="layers">{locale === 'zh' ? '细胞谱系占比' : 'Lineage Proportions'}</SectionTitle>
      <svg width="100%" height={sortedProp.length * 20 + 8} viewBox={`0 0 300 ${sortedProp.length * 20 + 8}`} style={{ display: 'block', marginBottom: 6 }}>
        {sortedProp.map(([kind, count], i) => {
          const pct = (count / Math.max(1, cells.length)) * 100;
          const barW = Math.max(1, (count / Math.max(1, cells.length)) * 120);
          return (
            <g key={kind}>
              <rect x="0" y={i * 20 + 2} width="118" height="14" rx="3" fill="rgba(255,255,255,0.03)" />
              <rect x="0" y={i * 20 + 2} width={barW} height="14" rx="3" fill={cellLineageColor(kind)} fillOpacity="0.85" />
              <text x="4" y={i * 20 + 12} fontSize="9" fill="#04101c" fontWeight="700">{lineageKindLabel(kind, locale).slice(0, 6)}</text>
              <text x="125" y={i * 20 + 12} fontSize="10" fill="#c3dfea" className="mono">{count} ({pct.toFixed(1)}%)</text>
            </g>
          );
        })}
      </svg>

      <SectionTitle icon="flask">{locale === 'zh' ? `器官团簇 (${org.body.organs.length})` : `Organ Clusters (${org.body.organs.length})`}</SectionTitle>
      {org.body.organs.length === 0 ? (
        <div className="muted" style={{ fontSize: 11 }}>{locale === 'zh' ? '尚未形成高阶器官团簇。通过增加细胞黏附、分化或注入形态卡促进多细胞分化。' : 'No specialized organ clusters yet.'}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 8 }}>
          {org.body.organs.map((o) => (
            <div key={o.id} className="subcard" style={{ marginBottom: 0, padding: '5px 8px' }}>
              <div className="row" style={{ justifyContent: 'space-between', fontSize: 11 }}>
                <span>{o.label} <span className="muted">({o.kind})</span></span>
                <span className="mono muted">{o.cellIds.length} cells</span>
              </div>
              <ProgressMeter value={o.activity} />
            </div>
          ))}
        </div>
      )}

      <SectionTitle icon="warning" right={<span className={`badge ${org.body.cancers.length ? 'badge-coral' : ''}`}>{org.body.cancers.length}</span>}>
        {locale === 'zh' ? '肿瘤与癌变细胞簇' : 'Tumor & Cancer Clusters'}
      </SectionTitle>
      {org.body.cancers.length === 0 ? (
        <div className="muted" style={{ fontSize: 11 }}>{locale === 'zh' ? '未检测到肿瘤簇。注意突变负荷与凋亡抑制的平衡。' : 'No tumor clusters detected.'}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          {org.body.cancers.map((c) => (
            <div key={c.id} className="notice notice-danger" style={{ justifyContent: 'space-between', fontSize: 11 }}>
              <span className="mono">origin {c.originCellId.slice(-8)}</span>
              <span>{c.cellCount} cells | agg {c.aggression.toFixed(2)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="row" style={{ marginTop: 8 }}>
        <button type="button" className="btn btn-xs btn-primary" onClick={() => openPanel('macroEditor')}>
          <Icon name="sliders" size={14} />
          {locale === 'zh' ? '宏观调节体型与黏附' : 'Adjust size & adhesion'}
        </button>
      </div>
    </div>
  );
}

export default BodyBlueprintPanel;
