import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { encodeWorldBiocode } from '../../api/biocode';
import { getAllStoredSnapshots } from '../../storage/localDb';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { Icon } from '../../icons/Icon';
import { SectionTitle, StatBox } from '../../components/common';
import { RetrievalCodeManager } from '../../components/RetrievalCodeManager';
import { formatBytes } from '../../components/uiHelpers';

function GithubAvatar({ username, url }: { username: string; url: string | null }) {
  const [failed, setFailed] = useState(false);
  if (url && !failed) {
    return <img src={url} alt={username} width={38} height={38} style={{ borderRadius: '50%', border: '1px solid rgba(94,234,212,0.35)' }} onError={() => setFailed(true)} />;
  }
  return (
    <div style={{ width: 38, height: 38, borderRadius: '50%', background: 'rgba(45,212,191,0.12)', border: '1px solid rgba(94,234,212,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--teal-soft)' }}>
      <Icon name="user" size={20} />
    </div>
  );
}

export function CloudPanel({ showRetrieval = true }: { showRetrieval?: boolean }) {
  const { locale, t } = useT();
  const cloudUser = useWorkbenchStore((s) => s.cloudUser);
  const oauthConfigured = useWorkbenchStore((s) => s.oauthConfigured);
  const authBusy = useWorkbenchStore((s) => s.authBusy);
  const cloudSaves = useWorkbenchStore((s) => s.cloudSaves);
  const cloudBusy = useWorkbenchStore((s) => s.cloudBusy);
  const refreshAuth = useWorkbenchStore((s) => s.refreshAuth);
  const loginWithGithub = useWorkbenchStore((s) => s.loginWithGithub);
  const logoutCloud = useWorkbenchStore((s) => s.logoutCloud);
  const uploadCloudSnapshot = useWorkbenchStore((s) => s.uploadCloudSnapshot);
  const loadCloudSave = useWorkbenchStore((s) => s.loadCloudSave);
  const loadCloudList = useWorkbenchStore((s) => s.loadCloudList);
  const deleteCloudSave = useWorkbenchStore((s) => s.deleteCloudSave);
  const pushToast = useWorkbenchStore((s) => s.pushToast);

  const [label, setLabel] = useState('');
  const [localSnapshotCount, setLocalSnapshotCount] = useState(0);
  const [upgradeBusy, setUpgradeBusy] = useState(false);
  const [upgradeResult, setUpgradeResult] = useState<{ imported?: number; normalCount?: number; specialCount?: number } | null>(null);
  const [retrievalTab, setRetrievalTab] = useState(true);

  useEffect(() => {
    getAllStoredSnapshots()
      .then((items) => setLocalSnapshotCount(items.length))
      .catch(() => setLocalSnapshotCount(0));
  }, [refreshAuth]);

  const guestUpgrade = async () => {
    setUpgradeBusy(true);
    try {
      const stored = await getAllStoredSnapshots();
      const items: Array<Record<string, unknown>> = [];
      for (const s of stored.slice(0, 80)) {
        const w = s.state;
        const encoded = await encodeWorldBiocode(w);
        const zm = w.settings.zoneMeta;
        items.push({
          localWorldId: w.id,
          name: (s.meta.label || w.name || 'Guest world').slice(0, 180),
          encodedSnapshot: encoded,
          tick: Math.max(0, Math.round(w.tick || 0)),
          organismCount: w.organisms.length,
          speciesCount: Object.keys(w.species ?? {}).length,
          declaredOrigin: zm.origin ?? 'native',
          sandboxModified: Boolean(zm.sandboxModified),
          importedFromExternalCode: (zm.externalImportCount ?? 0) > 0
        });
      }
      const res = await apiClient.guestUpgrade(items);
      const numOf = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
      const summary = { imported: numOf(res.imported), normalCount: numOf(res.normalCount), specialCount: numOf(res.specialCount) };
      setUpgradeResult(summary);
      await loadCloudList();
      pushToast(`游客世界同步完成：普通区 ${summary.normalCount ?? 0}，特殊隔离区 ${summary.specialCount ?? 0}`, 'success');
    } catch (err) {
      pushToast(`游客世界同步失败：${err instanceof Error ? err.message : String(err)}`, 'warning');
    } finally {
      setUpgradeBusy(false);
    }
  };

  return (
    <div data-testid="panel-cloud-body">
      <div className="subcard" style={{ background: 'rgba(56,189,248,0.06)' }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <span className={`badge${oauthConfigured ? '' : ' badge-amber'}`}>
            {oauthConfigured ? 'GitHub OAuth 服务可用' : 'GitHub OAuth 未配置或离线'}
          </span>
          <button type="button" className="btn btn-xs btn-icon" title={t('action.refresh')} onClick={() => void refreshAuth()}>
            <Icon name="refresh" size={14} />
          </button>
        </div>

        {cloudUser ? (
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="row" style={{ gap: 10 }}>
              <GithubAvatar username={cloudUser.username} url={cloudUser.avatarUrl} />
              <div>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{cloudUser.username}</div>
                <div className="muted mono" style={{ fontSize: 10.5 }}>GitHub ID: {cloudUser.githubId}</div>
              </div>
            </div>
            <button type="button" className="btn btn-sm" disabled={authBusy} onClick={() => void logoutCloud()}>
              <Icon name="left" size={14} />
              {t('action.logout')}
            </button>
          </div>
        ) : (
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="muted" style={{ fontSize: 11.5, maxWidth: 260 }}>
              {locale === 'zh'
                ? '离线游客模式下，本地演化、无限分支与生物码完全可用。登录后可同步云端分支、市场交易和荣誉榜。'
                : 'Local evolution works offline. Sign in to sync cloud branches.'}
            </div>
            <button type="button" className="btn btn-sm btn-primary" disabled={authBusy} onClick={() => loginWithGithub()}>
              <Icon name="user" size={16} />
              {t('action.login')}
            </button>
          </div>
        )}
      </div>

      <SectionTitle icon="cloud" right={<span className="mono muted">{cloudSaves.length}</span>}>
        {locale === 'zh' ? '云端世界存档' : 'Cloud Saves'}
      </SectionTitle>
      <div className="row" style={{ marginBottom: 7 }}>
        <input className="input" placeholder={locale === 'zh' ? '云存档备注名称（可选）' : 'Cloud save label (optional)'} value={label} onChange={(e) => setLabel(e.target.value)} />
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={!cloudUser || cloudBusy}
          onClick={async () => {
            try {
              await uploadCloudSnapshot('manual', label.trim() || undefined, true);
              setLabel('');
            } catch {
              // Toast handled in store.
            }
          }}
          data-testid="cloud-upload-manual"
        >
          <Icon name="upload" size={14} />
          {cloudBusy ? '上传中' : '手动上传云存档'}
        </button>
      </div>

      <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginBottom: 8 }}>
        {locale === 'zh'
          ? '配额规则：云端为每个世界滚动保留最近 5 步自动存档，并提供独立手动存档槽位。当前世界若为普通原生且未导入外部码、未使用沙盒魔改，将归入普通分区；否则服务器会强制隔离至特殊分区并返回隔离原因。'
          : 'Cloud keeps the last 5 auto snapshots plus manual slots. Provenance quarantine is enforced by the server.'}
      </div>

      {cloudSaves.length === 0 ? (
        <div className="muted" style={{ fontSize: 11, marginBottom: 8 }}>{cloudUser ? t('common.none') : '登录后自动加载云端存档列表。'}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
          {cloudSaves.slice(0, 20).map((s) => (
            <div key={s.id} className="subcard" style={{ marginBottom: 0, padding: '6px 8px' }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 5 }}>
                    <strong className="ellipsis" style={{ fontSize: 12 }}>{s.name}</strong>
                    <span className={`badge${s.zone === 'special' ? ' badge-amber' : ''}`}>{s.zone === 'special' ? '特殊区' : '普通区'}</span>
                    {s.isManual ? <span className="badge badge-blue">手动</span> : <span className="badge badge-muted">自动</span>}
                  </div>
                  <div className="muted mono" style={{ fontSize: 10 }}>
                    G{s.generationIndex} | {s.organismCount} 个体 | {s.speciesCount} 物种 | {formatBytes(s.sizeBytes)}
                  </div>
                </div>
                <div className="row" style={{ gap: 4 }}>
                  <button type="button" className="btn btn-xs btn-primary" onClick={() => void loadCloudSave(s.id)}>载入</button>
                  <button type="button" className="btn btn-xs btn-danger" onClick={() => void deleteCloudSave(s.id)}>
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <SectionTitle icon="upload">{locale === 'zh' ? '游客世界升级同步' : 'Guest Worlds Upgrade'}</SectionTitle>
      <div className="subcard">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
          <span className="sub" style={{ fontSize: 11.5 }}>
            {locale === 'zh' ? `检测到本地 IndexedDB 中有 ${localSnapshotCount} 个本地世界快照（含游客时期创建）。` : `${localSnapshotCount} local snapshots found.`}
          </span>
          <button type="button" className="btn btn-xs btn-primary" disabled={!cloudUser || upgradeBusy || localSnapshotCount === 0} onClick={() => void guestUpgrade()} data-testid="guest-upgrade-btn">
            {upgradeBusy ? '同步中' : '上传游客世界'}
          </button>
        </div>
        <div className="muted" style={{ fontSize: 10.5 }}>
          服务器会对每个上传的游客世界执行来源审查：原生未修改世界归入普通分区，沙盒修改、外部导入或特殊来源世界归入特殊隔离分区。
        </div>
        {upgradeResult ? (
          <div className="grid-3" style={{ marginTop: 8 }}>
            <StatBox label="服务器确认导入" value={upgradeResult.imported ?? '-'} tone="teal" />
            <StatBox label="进入普通区数量 normalCount" value={upgradeResult.normalCount ?? '-'} tone="cyan" />
            <StatBox label="隔离特殊区数量 specialCount" value={upgradeResult.specialCount ?? '-'} tone="amber" />
          </div>
        ) : null}
      </div>

      {showRetrieval ? (
        <>
          <div className="row" style={{ margin: '10px 0 6px', justifyContent: 'space-between' }}>
            <span className="section-title" style={{ margin: 0 }}>{locale === 'zh' ? '取件码管理器' : 'Retrieval Code Manager'}</span>
            <button type="button" className="btn btn-xs" onClick={() => setRetrievalTab(!retrievalTab)}>{retrievalTab ? t('action.collapse') : t('action.expand')}</button>
          </div>
          {retrievalTab ? <RetrievalCodeManager /> : null}
        </>
      ) : null}
    </div>
  );
}

export default CloudPanel;
