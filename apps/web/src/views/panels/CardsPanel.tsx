import { useMemo, useState } from 'react';
import type { GeneCardBlueprint, RarityLevel } from '@biology/shared';
import { RARITY_LEVELS } from '@biology/shared';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { rarityText } from '../../i18n/panelMeta';
import { Icon } from '../../icons/Icon';
import { RarityBadge, RarityHelixIcon, SectionTitle } from '../../components/common';
import { copyTextSafe } from '../../components/uiHelpers';

export function CardsPanel({ onOpenMarket }: { onOpenMarket?: () => void }) {
  const { locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const injectGeneCard = useWorkbenchStore((s) => s.injectGeneCard);
  const publishMarketListing = useWorkbenchStore((s) => s.publishMarketListing);
  const pushToast = useWorkbenchStore((s) => s.pushToast);
  const cloudUser = useWorkbenchStore((s) => s.cloudUser);

  const [query, setQuery] = useState('');
  const [rarityFilter, setRarityFilter] = useState<string>('all');
  const [onlyUnlocked, setOnlyUnlocked] = useState(false);
  const [publishFor, setPublishFor] = useState<string | null>(null);
  const [price, setPrice] = useState(120);

  const allBlueprints = useMemo(() => {
    if (!world) return [] as Array<{ blueprint: GeneCardBlueprint; unlocked: boolean; source?: string }>;
    const map = new Map<string, { blueprint: GeneCardBlueprint; unlocked: boolean; source?: string }>();
    for (const entry of Object.values(world.geneCatalog)) {
      map.set(entry.blueprint.id, { blueprint: entry.blueprint, unlocked: entry.unlocked, source: entry.source });
    }
    for (const bp of Object.values(world.customGeneCards ?? {})) {
      if (!map.has(bp.id)) map.set(bp.id, { blueprint: bp, unlocked: true, source: 'custom' });
    }
    const order: Record<RarityLevel, number> = { singularity: 0, epic: 1, rare: 2, adaptive: 3, common: 4 };
    return [...map.values()].sort((a, b) => order[a.blueprint.rarity] - order[b.blueprint.rarity] || a.blueprint.name.localeCompare(b.blueprint.name, 'zh'));
  }, [world]);

  if (!world) return null;

  const filtered = allBlueprints.filter(({ blueprint: bp, unlocked }) => {
    if (onlyUnlocked && !unlocked) return false;
    if (rarityFilter !== 'all' && bp.rarity !== rarityFilter) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      const hay = `${bp.name} ${bp.description} ${bp.summary.tags.join(' ')} ${bp.summary.dominantTraits.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const isSpecialWorld = world.settings.zoneMeta.zone === 'special';

  return (
    <div data-testid="panel-cards-body">
      <div className="row" style={{ marginBottom: 7 }}>
        <input className="input" style={{ height: 29 }} placeholder={locale === 'zh' ? '搜索蓝图名称、标签或主导性状' : 'Search blueprints, tags or traits'} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="row-wrap" style={{ marginBottom: 8, gap: 4 }}>
        <button type="button" className={`btn btn-xs${rarityFilter === 'all' ? ' active' : ''}`} onClick={() => setRarityFilter('all')}>
          {locale === 'zh' ? '全部' : 'All'}
        </button>
        {RARITY_LEVELS.map((r) => (
          <button key={r} type="button" className={`btn btn-xs${rarityFilter === r ? ' active' : ''}`} onClick={() => setRarityFilter(r)}>
            {rarityText(r, locale)}
          </button>
        ))}
        <span className="spacer" />
        <label className="row" style={{ gap: 4, fontSize: 11, cursor: 'pointer' }}>
          <input type="checkbox" checked={onlyUnlocked} onChange={(e) => setOnlyUnlocked(e.target.checked)} />
          {locale === 'zh' ? '仅已解锁' : 'Unlocked only'}
        </label>
      </div>

      <div className="muted" style={{ fontSize: 11, marginBottom: 6 }}>
        {locale === 'zh' ? `显示 ${filtered.length} / ${allBlueprints.length} 张蓝图` : `Showing ${filtered.length} of ${allBlueprints.length}`}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 470, overflowY: 'auto' }}>
        {filtered.slice(0, 80).map(({ blueprint: bp, unlocked }) => {
          const specialLocked = bp.originZone === 'special' && !isSpecialWorld;
          return (
            <div key={bp.id} className="blueprint-card" style={{ opacity: unlocked ? 1 : 0.78 }} data-testid={`gene-card-${bp.id}`}>
              <div className="row" style={{ alignItems: 'flex-start', gap: 8 }}>
                <RarityHelixIcon rarity={bp.rarity} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row" style={{ justifyContent: 'space-between', gap: 4 }}>
                    <strong style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={bp.name}>{bp.name}</strong>
                    <RarityBadge rarity={bp.rarity} />
                  </div>
                  <div className="row-wrap" style={{ gap: 4, marginTop: 3 }}>
                    <span className={`badge${bp.originZone === 'special' ? ' badge-amber' : ''}`} style={{ fontSize: 9.5 }}>
                      {bp.originZone === 'special' ? '特殊区来源' : '普通原生'}
                    </span>
                    <span className={`badge${unlocked ? ' badge-blue' : ' badge-muted'}`} style={{ fontSize: 9.5 }}>
                      {unlocked ? '已解锁' : '未解锁预览'}
                    </span>
                    <span className="muted mono" style={{ fontSize: 10 }}>{bp.dnaSegment.length} bp ({Math.floor(bp.dnaSegment.length / 3)} codons)</span>
                  </div>
                </div>
              </div>
              <div className="sub" style={{ fontSize: 11, lineHeight: 1.45 }}>{bp.description}</div>
              {bp.summary.tags.length > 0 ? (
                <div className="row-wrap" style={{ gap: 3 }}>
                  {bp.summary.tags.slice(0, 5).map((tag) => <span key={tag} className="badge badge-muted" style={{ fontSize: 9.5 }}>{tag}</span>)}
                </div>
              ) : null}
              <div className="row-wrap" style={{ gap: 4, marginTop: 2 }}>
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={async () => {
                    const ok = await copyTextSafe(bp.dnaSegment);
                    pushToast(ok ? `已复制「${bp.name}」碱基序列（${bp.dnaSegment.length} bp）` : '浏览器拒绝剪贴板访问，请手动复制', ok ? 'success' : 'warning');
                  }}
                >
                  <Icon name="copy" size={14} />
                  {locale === 'zh' ? '复制碱基序列' : 'Copy DNA'}
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-primary"
                  disabled={!unlocked || specialLocked}
                  title={specialLocked ? '特殊区基因卡不能注入普通区世界' : undefined}
                  onClick={() => void injectGeneCard(bp.id, selectedId ? [selectedId] : 'selected')}
                >
                  <Icon name="plus" size={14} />
                  {locale === 'zh' ? '注入选中生物' : 'Inject selected'}
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={!unlocked || bp.originZone === 'special' || isSpecialWorld}
                  title={isSpecialWorld ? '特殊区世界不能上架普通市场' : undefined}
                  onClick={() => setPublishFor(publishFor === bp.id ? null : bp.id)}
                >
                  <Icon name="market" size={14} />
                  {locale === 'zh' ? '发布到市场' : 'Publish'}
                </button>
              </div>

              {publishFor === bp.id ? (
                <div className="subcard" style={{ marginBottom: 0, marginTop: 3, borderColor: 'rgba(245,158,11,0.3)' }}>
                  <div className="field-label" style={{ marginBottom: 5 }}>
                    {cloudUser ? (locale === 'zh' ? '设置标价（虚拟能量积分）' : 'Price in virtual credits') : (locale === 'zh' ? '提示：需先登录 GitHub 云端账号' : 'GitHub login required to list')}
                  </div>
                  <div className="row">
                    <input type="number" className="input mono" min={1} max={100000000} value={price} onChange={(e) => setPrice(Math.max(1, Math.round(Number(e.target.value) || 1)))} />
                    <button
                      type="button"
                      className="btn btn-sm btn-amber"
                      disabled={!cloudUser}
                      onClick={() => {
                        void publishMarketListing(bp.id, price);
                        setPublishFor(null);
                        onOpenMarket?.();
                      }}
                    >
                      {locale === 'zh' ? '确认上架' : 'List'}
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setPublishFor(null)}>{locale === 'zh' ? '取消' : 'Cancel'}</button>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
        {filtered.length === 0 ? <div className="muted" style={{ textAlign: 'center', padding: 12 }}>{locale === 'zh' ? '没有匹配的基因卡' : 'No matching cards'}</div> : null}
      </div>
      <SectionTitle icon="info">{locale === 'zh' ? '卡库说明' : 'Library Note'}</SectionTitle>
      <div className="muted" style={{ fontSize: 11 }}>
        {locale === 'zh' ? '未解锁卡片仅作预览，需通过基因池抽取或普通市场交易解锁后才能注入。特殊区来源（originZone=special）的蓝图受严格隔离，不能进入普通区或普通市场。' : 'Locked cards can be previewed and must be unlocked before injection. Special-origin blueprints are quarantined from normal zones.'}
      </div>
    </div>
  );
}

export default CardsPanel;
