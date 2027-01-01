import { useState } from 'react';
import { TRAIT_NAMES } from '@biology/shared';
import { useWorkbenchStore } from '../store/workbench';
import { useT } from '../i18n';
import { ModalShell } from './Modal';
import { GachaHelixSvg, GachaRevealCards } from './GachaRitual';
import { GACHA_POOL_LIST, POOL_DRAW_COST } from '../views/panels/gachaPools';
import { GACHA_POOL_STORAGE_KEY } from '../views/panels/GachaPanel';
import { Icon } from '../icons/Icon';
import { RARITY_COLORS } from '../i18n/panelMeta';
import { formatNumber } from './uiHelpers';

export function GachaModal() {
  const { t, locale } = useT();
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const world = useWorkbenchStore((s) => s.world);
  const lastDraws = useWorkbenchStore((s) => s.lastDraws);
  const gachaRevealing = useWorkbenchStore((s) => s.gachaRevealing);
  const drawGacha = useWorkbenchStore((s) => s.drawGacha);

  const [pool, setPool] = useState<string>(() => {
    try {
      return sessionStorage.getItem(GACHA_POOL_STORAGE_KEY) || 'standard';
    } catch {
      return 'standard';
    }
  });
  const [useRare, setUseRare] = useState(pool === 'targeted');
  const [targetedTrait, setTargetedTrait] = useState('metabolism');
  const [drawPending, setDrawPending] = useState(false);

  const activePool = GACHA_POOL_LIST.find((p) => p.id === pool) ?? GACHA_POOL_LIST[0]!;
  const isTargeted = pool === 'targeted' || useRare;
  const rarityGlow = lastDraws.length > 0 ? RARITY_COLORS[lastDraws[0]!.rarity] : '#2dd4bf';

  const triggerDraw = async (count: 1 | 10) => {
    if (drawPending) return;
    setDrawPending(true);
    try {
      await drawGacha({
        count,
        pool,
        useRareCurrency: pool === 'targeted' ? true : useRare,
        ...(isTargeted ? { targetedTrait } : {})
      });
    } finally {
      setDrawPending(false);
    }
  };

  return (
    <ModalShell
      title={t('modal.gacha')}
      icon="gacha"
      onClose={() => setActiveModal(null)}
      size="wide"
      testId="gacha-modal"
      headerExtra={
        <button type="button" className="btn btn-xs" onClick={() => setActiveModal(null)} data-testid="gacha-close-all">
          <Icon name="close" size={14} />
          {locale === 'zh' ? '全部收起' : 'Close all'}
        </button>
      }
    >
      <div className="grid-2" style={{ gridTemplateColumns: 'minmax(260px, 0.85fr) minmax(320px, 1.6fr)', gap: 14 }}>
        <div>
          <div className="subcard" style={{ borderColor: 'rgba(245,158,11,0.32)', background: 'rgba(245,158,11,0.07)' }}>
            <div className="row" style={{ gap: 6, color: 'var(--amber-soft)', fontWeight: 600, fontSize: 12, marginBottom: 5 }}>
              <Icon name="sun" size={16} />
              <span>{locale === 'zh' ? '深海神谕' : 'Lineage Omen'}</span>
            </div>
            <div style={{ fontStyle: 'italic', color: '#fde68a', fontSize: 12.5, lineHeight: 1.6 }}>
              {world?.resources.lastLuckHint ?? (locale === 'zh' ? '远古洋流尚未写下注脚。' : 'Currents are still writing.')}
            </div>
          </div>

          <div className="section-title">{locale === 'zh' ? '选择基因孵化池' : 'Choose Gene Pool'}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {GACHA_POOL_LIST.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`pool-card${pool === p.id ? ' selected' : ''}`}
                onClick={() => {
                  setPool(p.id);
                  if (p.id === 'targeted') setUseRare(true);
                }}
                data-testid={`modal-pool-${p.id}`}
              >
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span className="row" style={{ gap: 7, fontWeight: 700, fontSize: 12.5 }}>
                    <Icon name={p.icon} size={16} />
                    {locale === 'zh' ? p.nameZh : p.nameEn}
                  </span>
                  <span className="mono muted" style={{ fontSize: 10.5 }}>
                    {p.id === 'targeted' ? `${POOL_DRAW_COST.rareCurrencySingle} 定向币` : `${POOL_DRAW_COST.standardEnergySingle} 能量`}
                  </span>
                </div>
                {pool === p.id ? <div className="muted" style={{ fontSize: 11, marginTop: 5 }}>{locale === 'zh' ? p.descZh : p.descEn}</div> : null}
              </button>
            ))}
          </div>

          <div className="subcard" style={{ marginTop: 10 }}>
            <label className="row" style={{ gap: 6, fontSize: 12, cursor: 'pointer' }}>
              <input type="checkbox" checked={pool === 'targeted' || useRare} disabled={pool === 'targeted'} onChange={(e) => setUseRare(e.target.checked)} />
              {locale === 'zh' ? '使用稀有定向货币（定向锁定性状）' : 'Use rare currency for targeting'}
            </label>
            {isTargeted ? (
              <div className="field" style={{ marginTop: 8, marginBottom: 0 }}>
                <span className="field-label">{locale === 'zh' ? '定向目标性状' : 'Targeted trait'}</span>
                <select className="select" value={targetedTrait} onChange={(e) => setTargetedTrait(e.target.value)} aria-label={locale === 'zh' ? '定向性状选择' : 'Target trait select'}>
                  {TRAIT_NAMES.map((tr) => <option key={tr} value={tr}>{tr}</option>)}
                </select>
              </div>
            ) : null}
          </div>

          <div className="grid-2" style={{ marginTop: 8 }}>
            <button type="button" className="btn btn-primary" style={{ minHeight: 42, fontSize: 13 }} disabled={drawPending || !world} onClick={() => void triggerDraw(1)} data-testid="gacha-modal-draw-one">
              <Icon name="gacha" size={18} />
              {drawPending ? (locale === 'zh' ? '抽取中' : 'Drawing') : (locale === 'zh' ? '单抽' : 'Draw 1')}
            </button>
            <button type="button" className="btn btn-amber" style={{ minHeight: 42, fontSize: 13 }} disabled={drawPending || !world} onClick={() => void triggerDraw(10)} data-testid="gacha-modal-draw-ten">
              <Icon name="gacha" size={18} />
              {locale === 'zh' ? '十连抽取' : 'Draw 10'}
            </button>
          </div>
          <div className="muted" style={{ fontSize: 11, marginTop: 7, lineHeight: 1.5 }}>
            {locale === 'zh'
              ? isTargeted
                ? `本次定向消耗：单抽 ${POOL_DRAW_COST.rareCurrencySingle} 定向货币，十连 ${POOL_DRAW_COST.rareCurrencyTen} 定向货币。当前定向货币 ${formatNumber(world?.resources.targetedCurrency ?? 0)}。`
                : `本次标准抽取消耗：单抽 ${POOL_DRAW_COST.standardEnergySingle} 演化能量，十连 ${POOL_DRAW_COST.standardEnergyTen} 演化能量。当前演化能量 ${formatNumber(world?.resources.evolutionEnergy ?? 0)}。`
              : ''}
          </div>
          <div className="muted" style={{ fontSize: 11, marginTop: 6, lineHeight: 1.55 }}>
            {locale === 'zh'
              ? '抽取概率为实验室隐性规则，由血统隐藏气运、谱系年龄与海域物种多样性共同调制。神谕文字是你感知气运的唯一窗口。基因卡包含真实编码片段，注入后由虚拟机执行并表达蛋白质指令。'
              : 'Odds are governed by hidden lineage luck, lineage age and ecosystem diversity. Only poetic omens reveal shifts. Cards carry executable DNA cassettes.'}
          </div>
        </div>

        <div>
          <div className="gacha-ritual-stage" data-testid="gacha-ritual-stage">
            <GachaHelixSvg active={gachaRevealing || drawPending} rarityGlow={rarityGlow} />
            {lastDraws.length === 0 ? (
              <div className="notice" style={{ maxWidth: 460, margin: '0 auto', textAlign: 'center', justifyContent: 'center' }}>
                {locale === 'zh'
                  ? `当前选中「${locale === 'zh' ? activePool.nameZh : activePool.nameEn}」。点击左侧「单抽」或「十连抽取」，让双螺旋在深海的蛋白质微粒环中凝聚成形。`
                  : `Selected ${activePool.nameEn}. Click Draw to condense DNA strands.`}
              </div>
            ) : (
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <span className="badge badge-blue">{gachaRevealing ? (locale === 'zh' ? '显形进行中' : 'Revealing') : (locale === 'zh' ? '孵化完成' : 'Ready')}</span>
                <span className="muted mono" style={{ fontSize: 11 }}>{lastDraws.length} cards</span>
              </div>
            )}
          </div>
          <GachaRevealCards draws={lastDraws} />
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
            <button type="button" className="btn" onClick={() => setActiveModal(null)} data-testid="gacha-close-bottom">
              <Icon name="close" size={16} />
              {locale === 'zh' ? '全部收起' : 'Close all'}
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}

export default GachaModal;
