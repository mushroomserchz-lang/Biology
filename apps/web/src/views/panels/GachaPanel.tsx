import { useState } from 'react';
import { TRAIT_NAMES } from '@biology/shared';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { Icon } from '../../icons/Icon';
import { SectionTitle } from '../../components/common';
import { GACHA_POOL_LIST, POOL_DRAW_COST } from './gachaPools';
import { RarityBadge } from '../../components/common';
import { formatNumber } from '../../components/uiHelpers';

export const GACHA_POOL_STORAGE_KEY = 'biology-gacha-active-pool';

export function openGachaModalWithPool(pool: string): void {
  try {
    sessionStorage.setItem(GACHA_POOL_STORAGE_KEY, pool);
  } catch {
    // Ignore storage errors.
  }
  useWorkbenchStore.getState().setActiveModal('gacha');
}

export function GachaPanel() {
  const { locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const drawGacha = useWorkbenchStore((s) => s.drawGacha);
  const lastDraws = useWorkbenchStore((s) => s.lastDraws);
  const openPanel = useWorkbenchStore((s) => s.openPanel);

  const [useRare, setUseRare] = useState(false);
  const [targetedTrait, setTargetedTrait] = useState<string>('metabolism');

  if (!world) return <div className="muted">{locale === 'zh' ? '正在载入基因池...' : 'Loading gene pools...'}</div>;

  const catalogEntries = Object.values(world.geneCatalog);
  const unlockedCount = catalogEntries.filter((e) => e.unlocked).length;
  const customCount = Object.keys(world.customGeneCards ?? {}).length;
  const res = world.resources;

  const runDraw = (pool: string, count: 1 | 10) => {
    openGachaModalWithPool(pool);
    void drawGacha({
      count,
      pool,
      useRareCurrency: pool === 'targeted' ? true : useRare,
      ...(pool === 'targeted' || useRare ? { targetedTrait } : {})
    });
  };

  return (
    <div data-testid="panel-gacha-body">
      <div className="grid-3" style={{ marginBottom: 8 }}>
        <div className="subcard" style={{ marginBottom: 0, padding: 6 }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '已解锁图鉴' : 'Unlocked'}</div>
          <div className="mono" style={{ fontSize: 14, color: 'var(--teal-soft)', fontWeight: 700 }}>{unlockedCount} / {catalogEntries.length}</div>
        </div>
        <div className="subcard" style={{ marginBottom: 0, padding: 6 }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '演化能量' : 'Energy'}</div>
          <div className="mono" style={{ fontSize: 14, fontWeight: 700 }}>{formatNumber(res.evolutionEnergy)}</div>
        </div>
        <div className="subcard" style={{ marginBottom: 0, padding: 6 }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '定向货币' : 'Rare currency'}</div>
          <div className="mono text-amber" style={{ fontSize: 14, fontWeight: 700 }}>{formatNumber(res.targetedCurrency)}</div>
        </div>
      </div>

      <div className="subcard" style={{ borderColor: 'rgba(245,158,11,0.25)', background: 'rgba(245,158,11,0.06)' }}>
        <div className="row" style={{ gap: 6, color: 'var(--amber-soft)', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>
          <Icon name="sun" size={14} />
          <span>{locale === 'zh' ? '深海神谕（隐性气运感应）' : 'Abyssal Omen (Lineage Luck)'}</span>
        </div>
        <div style={{ fontStyle: 'italic', fontSize: 12, color: '#fde68a', lineHeight: 1.55 }}>{res.lastLuckHint}</div>
        <div className="muted" style={{ fontSize: 10.5, marginTop: 5, lineHeight: 1.5 }}>
          {locale === 'zh'
            ? '稀有度受隐藏概率、血统隐性气运、当前物种多样性与引导方向共同影响，系统只以诗性预兆提示气运起伏，不公开具体数值。累计抽取次数：'
            : 'Rarity follows hidden probabilities shaped by lineage luck, species diversity and guidance. Only poetic omens are revealed. Total draws: '}
          <span className="mono">{res.totalDraws}</span>
        </div>
      </div>

      <div className="row-wrap" style={{ marginBottom: 8 }}>
        <label className="row" style={{ gap: 5, fontSize: 11.5, cursor: 'pointer' }}>
          <input type="checkbox" checked={useRare} onChange={(e) => setUseRare(e.target.checked)} />
          {locale === 'zh' ? '普通池使用定向稀有货币' : 'Use rare currency'}
        </label>
        {(useRare || targetedTrait) && (
          <select className="select" style={{ width: 150, fontSize: 11 }} value={targetedTrait} onChange={(e) => setTargetedTrait(e.target.value)} aria-label={locale === 'zh' ? '定向性状' : 'Targeted trait'}>
            {TRAIT_NAMES.map((tr) => <option key={tr} value={tr}>{tr}</option>)}
          </select>
        )}
      </div>

      <div className="grid-2" style={{ gap: 7 }}>
        {GACHA_POOL_LIST.map((pool) => (
          <div
            key={pool.id}
            className="pool-card"
            role="button"
            tabIndex={0}
            data-testid={`gacha-pool-${pool.id}`}
            onClick={() => openGachaModalWithPool(pool.id)}
            onKeyDown={(e) => { if (e.key === 'Enter') openGachaModalWithPool(pool.id); }}
          >
            <div className="row" style={{ gap: 6, marginBottom: 4, color: 'var(--teal-soft)', fontWeight: 700, fontSize: 12 }}>
              <Icon name={pool.icon} size={16} />
              <span>{locale === 'zh' ? pool.nameZh : pool.nameEn}</span>
            </div>
            <div className="muted" style={{ fontSize: 10.5, minHeight: 30, lineHeight: 1.4 }}>{locale === 'zh' ? pool.descZh : pool.descEn}</div>
            <div className="row" style={{ gap: 4, marginTop: 7 }} onClick={(e) => e.stopPropagation()}>
              <button type="button" className="btn btn-xs btn-primary" data-testid={`draw-one-${pool.id}`} onClick={() => runDraw(pool.id, 1)}>
                {locale === 'zh' ? '单抽' : 'Draw 1'}
              </button>
              <button type="button" className="btn btn-xs" data-testid={`draw-ten-${pool.id}`} onClick={() => runDraw(pool.id, 10)}>
                {locale === 'zh' ? '十连' : 'Draw 10'}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="muted" style={{ fontSize: 10.5, margin: '8px 0' }}>
        {locale === 'zh'
          ? `普通池单抽消耗 ${POOL_DRAW_COST.standardEnergySingle} 演化能量，十连消耗 ${POOL_DRAW_COST.standardEnergyTen}；定向货币模式单抽消耗 ${POOL_DRAW_COST.rareCurrencySingle}、十连消耗 ${POOL_DRAW_COST.rareCurrencyTen}。点击卡池卡片打开孵化舱仪式界面。自定义卡数量：${customCount}。`
          : `Standard draws cost ${POOL_DRAW_COST.standardEnergySingle} energy (single) or ${POOL_DRAW_COST.standardEnergyTen} (ten). Click a pool to open the incubation ritual.`}
      </div>

      {lastDraws.length > 0 ? (
        <>
          <SectionTitle icon="box" right={<button type="button" className="btn btn-xs" onClick={() => openPanel('cards')}>{locale === 'zh' ? '基因卡库' : 'Cards'}</button>}>
            {locale === 'zh' ? '最近一次抽取结果' : 'Latest Draws'}
          </SectionTitle>
          <div className="row-wrap">
            {lastDraws.slice(0, 10).map((d, i) => (
              <span key={`${d.blueprint.id}-${i}`} className="row" style={{ gap: 4 }}>
                <RarityBadge rarity={d.rarity} />
                <span style={{ fontSize: 11 }}>{d.blueprint.name}</span>
              </span>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

export default GachaPanel;
