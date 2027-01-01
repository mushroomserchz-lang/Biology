import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import type { CurrencyLedgerEntry } from '@biology/shared';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { Icon } from '../../icons/Icon';
import { RarityBadge, SectionTitle } from '../../components/common';
import { formatNumber } from '../../components/uiHelpers';

export function MarketPanel() {
  const { locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const cloudUser = useWorkbenchStore((s) => s.cloudUser);
  const listings = useWorkbenchStore((s) => s.marketListings);
  const marketCurrency = useWorkbenchStore((s) => s.marketCurrency);
  const loadMarket = useWorkbenchStore((s) => s.loadMarket);
  const buyMarketListing = useWorkbenchStore((s) => s.buyMarketListing);
  const cancelMarketListing = useWorkbenchStore((s) => s.cancelMarketListing);
  const publishMarketListing = useWorkbenchStore((s) => s.publishMarketListing);
  const pushToast = useWorkbenchStore((s) => s.pushToast);

  const [selectedBlueprint, setSelectedBlueprint] = useState('');
  const [price, setPrice] = useState(150);
  const [stipendBusy, setStipendBusy] = useState(false);
  const [ledgerEntries, setLedgerEntries] = useState<CurrencyLedgerEntry[]>([]);
  const [filterMode, setFilterMode] = useState<'active' | 'mine' | 'all'>('active');

  useEffect(() => {
    void loadMarket();
  }, [loadMarket]);

  useEffect(() => {
    if (!cloudUser) {
      setLedgerEntries([]);
      return;
    }
    apiClient.getMarketLedger()
      .then((res) => {
        useWorkbenchStore.setState({ marketCurrency: res.balance });
        setLedgerEntries(res.entries.slice(0, 10));
      })
      .catch(() => undefined);
  }, [cloudUser, marketCurrency]);

  if (!world) return null;
  const zone = world.settings.zoneMeta.zone;
  const isSpecialWorld = zone === 'special';
  const sandboxModified = Boolean(world.settings.zoneMeta.sandboxModified);
  const normalBlueprints = Object.values(world.geneCatalog)
    .filter((e) => e.unlocked && e.blueprint.originZone !== 'special')
    .map((e) => e.blueprint);
  const publishBlocked = isSpecialWorld || sandboxModified;

  const claimStipend = async () => {
    setStipendBusy(true);
    try {
      const res = await apiClient.claimMarketStipend();
      useWorkbenchStore.setState({ marketCurrency: res.balance });
      await loadMarket();
      pushToast(
        res.granted
          ? `已领取市场虚拟补贴 +${res.amount}，当前余额 ${res.balance}（仅限普通虚拟经济）`
          : `今日补贴已领取过，当前余额 ${res.balance}`,
        res.granted ? 'success' : 'info'
      );
    } catch (err) {
      pushToast(`领取补贴失败：${err instanceof Error ? err.message : String(err)}`, 'warning');
    } finally {
      setStipendBusy(false);
    }
  };

  const visibleListings = listings.filter((l) => {
    if (filterMode === 'active') return l.status === 'active';
    if (filterMode === 'mine') return cloudUser && l.sellerId === cloudUser.id;
    return true;
  });

  return (
    <div data-testid="panel-market-body">
      {isSpecialWorld || sandboxModified ? (
        <div className="notice notice-warn" style={{ marginBottom: 8, fontSize: 11 }}>
          <Icon name="lock" size={16} />
          <span>
            {isSpecialWorld
              ? '当前处于特殊魔改区：特殊区个体与来源为特殊区的基因卡禁止进入普通市场。您仍可浏览普通市场并用合法普通货币购买原生蓝图。'
              : '当前世界带有沙盒修改标记：禁止发布挂单进入普通市场，购买普通蓝图不受影响。'}
          </span>
        </div>
      ) : (
        <div className="notice" style={{ marginBottom: 8, fontSize: 11 }}>
          <Icon name="shield" size={16} />
          <span>这里是严格的普通原生经济市场：只交易虚拟积分（非真实货币、不可提现），外部导入、沙盒修改或特殊来源蓝图均被服务器强制隔离。</span>
        </div>
      )}

      <div className="grid-3" style={{ marginBottom: 9 }}>
        <div className="subcard" style={{ marginBottom: 0 }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '虚拟钱包余额' : 'Wallet balance'}</div>
          <div className="mono" style={{ fontSize: 15, fontWeight: 700, color: 'var(--teal-soft)' }}>{cloudUser ? formatNumber(marketCurrency) : '-'}</div>
        </div>
        <div className="subcard" style={{ marginBottom: 0 }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '当前登录用户' : 'Logged user'}</div>
          <div style={{ fontSize: 12, fontWeight: 600, marginTop: 3 }}>{cloudUser ? cloudUser.username : (locale === 'zh' ? '未登录（游客）' : 'Guest')}</div>
        </div>
        <div className="subcard" style={{ marginBottom: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 4 }}>
          <button type="button" className="btn btn-xs btn-primary" disabled={!cloudUser || stipendBusy} onClick={() => void claimStipend()} data-testid="market-claim-stipend">
            <Icon name="gacha" size={14} />
            {stipendBusy ? '领取中' : (locale === 'zh' ? '领取市场补贴' : 'Claim stipend')}
          </button>
        </div>
      </div>

      <SectionTitle icon="market" right={
        <div className="row" style={{ gap: 4 }}>
          <button type="button" className={`btn btn-xs${filterMode === 'active' ? ' active' : ''}`} onClick={() => setFilterMode('active')}>在售</button>
          <button type="button" className={`btn btn-xs${filterMode === 'mine' ? ' active' : ''}`} onClick={() => setFilterMode('mine')}>我的</button>
          <button type="button" className={`btn btn-xs${filterMode === 'all' ? ' active' : ''}`} onClick={() => setFilterMode('all')}>全部</button>
          <button type="button" className="btn btn-xs btn-icon" title={locale === 'zh' ? '刷新市场列表' : 'Refresh'} onClick={() => void loadMarket()}>
            <Icon name="refresh" size={14} />
          </button>
        </div>
      }>
        {locale === 'zh' ? '普通市场挂单大厅' : 'Normal Market Listings'}
      </SectionTitle>

      {visibleListings.length === 0 ? (
        <div className="muted" style={{ fontSize: 11.5, padding: '12px 8px', textAlign: 'center' }}>
          {locale === 'zh' ? '暂无挂单，或本地模式后端尚未启动。上方基因卡库可挑选普通蓝图上架。' : 'No listings yet or API offline.'}
        </div>
      ) : (
        <div className="table-scroll" style={{ maxHeight: 260, marginBottom: 10 }}>
          <table className="data-table" style={{ fontSize: 11 }}>
            <thead>
              <tr><th>{locale === 'zh' ? '蓝图' : 'Blueprint'}</th><th>{locale === 'zh' ? '卖家' : 'Seller'}</th><th>{locale === 'zh' ? '价格' : 'Price'}</th><th>{locale === 'zh' ? '状态/操作' : 'Action'}</th></tr>
            </thead>
            <tbody>
              {visibleListings.slice(0, 60).map((l) => (
                <tr key={l.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{l.blueprint.name}</div>
                    <div style={{ marginTop: 2 }}><RarityBadge rarity={l.blueprint.rarity} /></div>
                  </td>
                  <td>{l.sellerName}</td>
                  <td className="mono text-amber">{l.priceEnergy}</td>
                  <td>
                    {l.status !== 'active' ? (
                      <span className="badge badge-muted">{l.status === 'sold' ? '已售出' : '已取消'}</span>
                    ) : cloudUser && l.sellerId === cloudUser.id ? (
                      <button type="button" className="btn btn-xs btn-danger" onClick={() => void cancelMarketListing(l.id)}>{locale === 'zh' ? '取消挂单' : 'Cancel'}</button>
                    ) : (
                      <button type="button" className="btn btn-xs btn-primary" disabled={!cloudUser} onClick={() => void buyMarketListing(l.id)}>{locale === 'zh' ? '购买' : 'Buy'}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <SectionTitle icon="upload">{locale === 'zh' ? '发布普通蓝图挂单' : 'Publish a Blueprint Listing'}</SectionTitle>
      <div className="subcard">
        <div className="field">
          <span className="field-label">{locale === 'zh' ? '选择已解锁普通蓝图（不含特殊来源）' : 'Choose unlocked normal blueprint'}</span>
          <select className="select" value={selectedBlueprint} onChange={(e) => setSelectedBlueprint(e.target.value)} aria-label={locale === 'zh' ? '上架蓝图' : 'Blueprint to list'}>
            <option value="">{locale === 'zh' ? `可选蓝图 ${normalBlueprints.length} 张` : 'Choose blueprint'}</option>
            {normalBlueprints.map((bp) => (
              <option key={bp.id} value={bp.id}>{bp.name} ({bp.dnaSegment.length} bp)</option>
            ))}
          </select>
        </div>
        <div className="row" style={{ marginBottom: 6 }}>
          <span className="muted" style={{ fontSize: 11.5 }}>{locale === 'zh' ? '标价（整数虚拟积分）' : 'Price (integer credits)'}</span>
          <input type="number" min={1} max={1000000000} step={1} className="input mono" style={{ width: 130 }} value={price} onChange={(e) => setPrice(Math.max(1, Math.round(Number(e.target.value) || 1)))} />
        </div>
        <button
          type="button"
          className="btn btn-sm btn-amber"
          disabled={!selectedBlueprint || publishBlocked || !cloudUser}
          onClick={() => void publishMarketListing(selectedBlueprint, price)}
          data-testid="market-publish-button"
        >
          <Icon name="upload" size={14} />
          {locale === 'zh' ? '确认上架到普通市场' : 'List on market'}
        </button>
        {!cloudUser ? <div className="muted" style={{ fontSize: 10.5, marginTop: 5 }}>{locale === 'zh' ? '上架与购买需要先登录 GitHub 云端账号。' : 'Login with GitHub to trade.'}</div> : null}
      </div>

      {ledgerEntries.length > 0 ? (
        <>
          <SectionTitle icon="book">{locale === 'zh' ? '最近账本流水' : 'Recent Ledger'}</SectionTitle>
          <div style={{ fontSize: 11, maxHeight: 120, overflowY: 'auto' }}>
            {ledgerEntries.map((e) => (
              <div key={e.id} className="row" style={{ justifyContent: 'space-between', padding: '2px 4px' }}>
                <span className="ellipsis">{e.reason}</span>
                <span className={`mono ${e.delta >= 0 ? 'text-teal' : 'text-amber'}`}>{e.delta >= 0 ? '+' : ''}{e.delta}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

export default MarketPanel;
