import { useEffect, useState } from 'react';
import type { GeneCardBlueprint, RarityLevel } from '@biology/shared';
import { useWorkbenchStore } from '../store/workbench';
import { useT } from '../i18n';
import { Icon } from '../icons/Icon';
import { RARITY_COLORS } from '../i18n/panelMeta';
import { RarityBadge } from './common';

export function GachaHelixSvg({ active, rarityGlow }: { active: boolean; rarityGlow?: string }) {
  const { locale } = useT();
  const glow = rarityGlow ?? '#2dd4bf';
  const left: string[] = [];
  const right: string[] = [];
  const rungs: Array<{ x1: number; x2: number; y: number; o: number }> = [];
  for (let i = 0; i <= 36; i += 1) {
    const y = 12 + i * 2.6;
    const phase = i * 0.32;
    const xl = 190 + Math.sin(phase) * 62;
    const xr = 190 - Math.sin(phase) * 62;
    left.push(`${i === 0 ? 'M' : 'L'} ${xl.toFixed(1)} ${y.toFixed(1)}`);
    right.push(`${i === 0 ? 'M' : 'L'} ${xr.toFixed(1)} ${y.toFixed(1)}`);
    if (i % 3 === 0) rungs.push({ x1: xl, x2: xr, y, o: 0.25 + Math.abs(Math.cos(phase)) * 0.55 });
  }

  return (
    <svg className="helix-svg" width="380" height="118" viewBox="0 0 380 118" aria-hidden="true">
      <defs>
        <radialGradient id="gachaAura" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={glow} stopOpacity="0.24" />
          <stop offset="100%" stopColor={glow} stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="190" cy="59" rx="180" ry="58" fill="url(#gachaAura)" />

      <g className="protein-ring">
        <ellipse cx="86" cy="38" rx="24" ry="10" fill="none" stroke="#38bdf8" strokeOpacity="0.4" strokeWidth="1.2" />
        <circle cx="66" cy="34" r="2.6" fill="#38bdf8" />
        <circle cx="108" cy="42" r="2" fill="#5eead4" />
      </g>
      <g className="protein-ring ring-2">
        <ellipse cx="296" cy="78" rx="28" ry="11" fill="none" stroke="#2dd4bf" strokeOpacity="0.4" strokeWidth="1.2" />
        <circle cx="274" cy="72" r="2.4" fill="#5eead4" />
        <circle cx="318" cy="82" r="2.6" fill="#38bdf8" />
      </g>
      <g className="protein-ring ring-3">
        <circle cx="54" cy="88" r="4" fill={glow} fillOpacity="0.45" />
        <circle cx="326" cy="28" r="4.5" fill="#f59e0b" fillOpacity="0.5" />
        <circle cx="68" cy="22" r="2.5" fill="#a78bfa" fillOpacity="0.7" />
        <circle cx="314" cy="104" r="2.5" fill={glow} fillOpacity="0.7" />
      </g>

      <g className={active ? 'helix-group-spin' : undefined}>
        {rungs.map((r, i) => (
          <line key={i} x1={r.x1} y1={r.y} x2={r.x2} y2={r.y} stroke={i % 2 === 0 ? '#5eead4' : '#38bdf8'} strokeOpacity={r.o} strokeWidth="1.6" />
        ))}
        <path d={left.join(' ')} fill="none" stroke="#2dd4bf" strokeWidth="2.4" strokeLinecap="round" />
        <path d={right.join(' ')} fill="none" stroke="#38bdf8" strokeWidth="2.4" strokeLinecap="round" />
      </g>

      <text x="190" y="114" fill="#8fc9da" fontSize="10" textAnchor="middle">
        {active
          ? locale === 'zh' ? '蛋白质折叠与调控回路正在深渊培养液中显形' : 'Folding proteins and regulatory circuits are emerging'
          : locale === 'zh' ? '基因链已稳定，点击卡片查看序列详情' : 'Sequences stabilized. Click a card to inspect'}
      </text>
    </svg>
  );
}

export interface DrawItem {
  rarity: RarityLevel;
  blueprint: GeneCardBlueprint;
  isNewUnlock: boolean;
}

export function GachaRevealCards({ draws }: { draws: DrawItem[] }) {
  const { locale } = useT();
  const reducedMotion = useWorkbenchStore((s) => s.reducedMotion);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const world = useWorkbenchStore((s) => s.world);
  const injectGeneCard = useWorkbenchStore((s) => s.injectGeneCard);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [shownCount, setShownCount] = useState(draws.length);

  useEffect(() => {
    setExpandedIds({});
    if (reducedMotion || draws.length <= 1) {
      setShownCount(draws.length);
      return undefined;
    }
    setShownCount(1);
    let current = 1;
    const timer = setInterval(() => {
      current += 1;
      setShownCount(current);
      if (current >= draws.length) clearInterval(timer);
    }, 85);
    return () => clearInterval(timer);
  }, [draws, reducedMotion]);

  const defaultTargetName = selectedId
    ? world?.organisms.find((o) => o.id === selectedId)?.name
    : world?.organisms[0]?.name;

  return (
    <div className="gacha-cards-grid" data-testid="gacha-reveal-cards">
      {draws.slice(0, shownCount).map((d, idx) => {
        const color = RARITY_COLORS[d.rarity] ?? '#5eead4';
        const key = `${d.blueprint.id}-${idx}`;
        const expanded = Boolean(expandedIds[key]);
        const bp = d.blueprint;
        const codons = Math.floor(bp.dnaSegment.length / 3);
        return (
          <div
            key={key}
            className="gacha-reveal-card"
            data-testid={`gacha-card-${idx}`}
            style={{
              ['--card-rarity' as string]: color,
              animationDelay: reducedMotion ? '0ms' : `${Math.min(idx * 75, 800)}ms`
            }}
            role="button"
            tabIndex={0}
            aria-expanded={expanded}
            onClick={() => setExpandedIds((s) => ({ ...s, [key]: !s[key] }))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setExpandedIds((s) => ({ ...s, [key]: !s[key] }));
              }
            }}
          >
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 7 }}>
              <RarityBadge rarity={d.rarity} />
              {d.isNewUnlock ? <span className="badge badge-amber">{locale === 'zh' ? '新解锁' : 'NEW'}</span> : <span className="badge badge-muted">{locale === 'zh' ? '已收录' : 'Owned'}</span>}
            </div>
            <div className="row" style={{ gap: 9, marginBottom: 6 }}>
              <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true" style={{ flexShrink: 0 }}>
                <circle cx="18" cy="18" r="15" fill={`${color}1c`} stroke={color} strokeWidth="1.3" />
                <path d="M12 8c0 6 12 7 12 14 0 3-2 5-3 6M24 8c0 6-12 7-12 14 0 3 2 5 3 6" fill="none" stroke={color} strokeWidth="1.6" />
              </svg>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 12.5, color: '#f0fdff' }}>{bp.name}</div>
                <div className="mono muted" style={{ fontSize: 10 }}>{bp.dnaSegment.length} bp / {codons} codons</div>
              </div>
            </div>
            <div className="muted" style={{ fontSize: 11, lineHeight: 1.45 }}>{bp.summary.dominantTraits.slice(0, 4).join(', ') || bp.description.slice(0, 38)}</div>

            {expanded ? (
              <div className="card-flip-detail">
                <p style={{ margin: '0 0 6px' }}>{bp.description}</p>
                <div style={{ marginBottom: 4 }}>
                  <span style={{ color: 'var(--teal-soft)' }}>{locale === 'zh' ? '主导性状' : 'Dominant traits'}: </span>
                  {bp.summary.dominantTraits.join(', ') || '-'}
                </div>
                <div className="row-wrap" style={{ gap: 4, marginBottom: 6 }}>
                  {bp.summary.tags.slice(0, 6).map((tag) => <span key={tag} className="badge badge-muted" style={{ fontSize: 10 }}>{tag}</span>)}
                </div>
                <div className="mono" style={{ fontSize: 10, color: 'var(--cyan)', wordBreak: 'break-all', marginBottom: 6, maxHeight: 42, overflow: 'hidden' }}>
                  {bp.dnaSegment.slice(0, 90)}{bp.dnaSegment.length > 90 ? '...' : ''}
                </div>
              </div>
            ) : null}

            <div className="row" style={{ marginTop: 8, justifyContent: 'space-between' }} onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="btn btn-xs btn-primary"
                onClick={() => {
                  const target: string[] | 'selected' = selectedId ? [selectedId] : 'selected';
                  void injectGeneCard(bp.id, target);
                }}
              >
                <Icon name="plus" size={14} />
                {locale === 'zh' ? '注入当前选中生物' : 'Inject into selected'}
              </button>
              <span className="muted ellipsis" style={{ fontSize: 10, maxWidth: 80 }} title={defaultTargetName}>
                {defaultTargetName ? defaultTargetName.slice(0, 8) : (locale === 'zh' ? '未选目标' : 'No target')}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
