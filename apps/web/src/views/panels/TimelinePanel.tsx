import { useState } from 'react';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { SectionTitle } from '../../components/common';
import { Icon } from '../../icons/Icon';
import { BranchTreeInspector, BranchTreeSvg } from '../../components/BranchTreeSvg';
import { formatBytes, formatSimTime } from '../../components/uiHelpers';

export function TimelinePanel() {
  const { t, locale } = useT();
  const localSnapshots = useWorkbenchStore((s) => s.localSnapshots);
  const branchNodes = useWorkbenchStore((s) => s.branchNodes);
  const cloudSaves = useWorkbenchStore((s) => s.cloudSaves);
  const cloudUser = useWorkbenchStore((s) => s.cloudUser);
  const createManualSave = useWorkbenchStore((s) => s.createManualSave);
  const rollbackToSnapshot = useWorkbenchStore((s) => s.rollbackToSnapshot);
  const pinLocalSnapshot = useWorkbenchStore((s) => s.pinLocalSnapshot);
  const loadCloudSave = useWorkbenchStore((s) => s.loadCloudSave);
  const setBranchTreeVisible = useWorkbenchStore((s) => s.setBranchTreeVisible);
  const openPanel = useWorkbenchStore((s) => s.openPanel);

  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [label, setLabel] = useState('');

  return (
    <div data-testid="panel-timeline-body">
      <div className="notice" style={{ marginBottom: 8, fontSize: 11 }}>
        <Icon name="branch" size={16} />
        <span>
          {locale === 'zh'
            ? '本地分支没有时间回溯惩罚：回滚会自动备份当前世界并派生新分支，历史无限保留（浏览器存储配额内最多保留最近 80 个未清理自动快照，固定保护的快照不会被自动清理）。'
            : 'Local rollback never deletes history. Pinned snapshots are protected from auto cleanup.'}
        </span>
      </div>

      <div className="row" style={{ marginBottom: 8 }}>
        <input className="input" placeholder={locale === 'zh' ? '为当前世界输入存档名称' : 'Snapshot label'} value={label} onChange={(e) => setLabel(e.target.value)} />
        <button type="button" className="btn btn-sm btn-primary" onClick={() => void createManualSave(label.trim() || '手动分支存档')}>
          <Icon name="save" size={14} />
          {locale === 'zh' ? '创建当前分支存档' : 'Create branch save'}
        </button>
      </div>

      <SectionTitle icon="branch" right={<span className="mono muted">{branchNodes.length}</span>}>
        {locale === 'zh' ? '本地分支拓扑' : 'Branch Topology'}
      </SectionTitle>
      <div className="branch-canvas-scroll" style={{ maxHeight: 190, border: '1px solid var(--border-fine)', borderRadius: 6, marginBottom: 8 }}>
        <BranchTreeSvg selectedBranchId={selectedBranchId} onSelectBranch={setSelectedBranchId} compact />
      </div>

      <div className="subcard">
        <BranchTreeInspector selectedBranchId={selectedBranchId} />
      </div>

      <SectionTitle icon="book" right={<span className="mono muted">{localSnapshots.length}</span>}>
        {locale === 'zh' ? '本地快照清单' : 'Local Snapshots'}
      </SectionTitle>
      <div className="table-scroll" style={{ maxHeight: 220, marginBottom: 8 }}>
        <table className="data-table" style={{ fontSize: 10.5 }}>
          <thead>
            <tr><th>{locale === 'zh' ? '标签' : 'Label'}</th><th>{t('stat.tick')}</th><th>大小</th><th>{locale === 'zh' ? '操作' : 'Actions'}</th></tr>
          </thead>
          <tbody>
            {localSnapshots.slice(0, 40).map((m) => (
              <tr key={m.id}>
                <td>
                  <div className="row" style={{ gap: 4 }}>
                    {m.pinned ? <Icon name="pin" size={12} /> : null}
                    <span className="ellipsis" style={{ maxWidth: 120 }} title={m.label}>{m.label}</span>
                  </div>
                  <div className="muted mono" style={{ fontSize: 9.5 }}>{formatSimTime(m.simTimeSeconds)} | G{m.generationIndex ?? 0}</div>
                </td>
                <td className="mono">{m.tick}</td>
                <td className="mono">{formatBytes(m.sizeBytes)}</td>
                <td>
                  <div className="row-wrap" style={{ gap: 3 }}>
                    <button type="button" className="btn btn-xs" onClick={() => void rollbackToSnapshot(m.id)}>{locale === 'zh' ? '回退' : 'Rollback'}</button>
                    <button type="button" className="btn btn-xs" onClick={() => void pinLocalSnapshot(m.id)}>{m.pinned ? '解保护' : '保护'}</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <SectionTitle icon="cloud">{locale === 'zh' ? '云端快照与配额说明' : 'Cloud Snapshots'}</SectionTitle>
      <div className="muted" style={{ fontSize: 11, lineHeight: 1.55, marginBottom: 7 }}>
        {locale === 'zh'
          ? '云端策略：服务器为每个世界保留最近 5 步自动快照（滚动覆盖）以及独立的手动存档槽位（可置顶锁定）。外部导入或沙盒修改的世界在云端自动隔离到特殊分区，与普通原生分区严格分离。'
          : 'Cloud keeps the last 5 auto snapshots plus dedicated manual slots. Imported or sandbox worlds are quarantined into the special partition.'}
      </div>
      {cloudUser ? (
        cloudSaves.length === 0 ? (
          <div className="muted" style={{ fontSize: 11 }}>{locale === 'zh' ? '当前账号暂无云端快照，可在云端面板手动上传。' : 'No cloud snapshots yet.'}</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {cloudSaves.slice(0, 10).map((s) => (
              <div key={s.id} className="row" style={{ justifyContent: 'space-between', fontSize: 11, padding: '4px 6px', background: 'rgba(5,18,32,0.65)', borderRadius: 5 }}>
                <span className="ellipsis" style={{ flex: 1 }}>{s.name} <span className="muted mono">G{s.generationIndex}</span></span>
                <span className={`badge${s.zone === 'special' ? ' badge-amber' : ''}`}>{s.zone === 'special' ? '特殊区' : '普通区'}</span>
                <button type="button" className="btn btn-xs" onClick={() => void loadCloudSave(s.id)}>载入</button>
              </div>
            ))}
          </div>
        )
      ) : (
        <button type="button" className="btn btn-xs" onClick={() => { openPanel('cloud'); setBranchTreeVisible(true); }}>
          <Icon name="cloud" size={14} />
          {locale === 'zh' ? '前往云端面板登录以同步分支' : 'Open cloud panel'}
        </button>
      )}
    </div>
  );
}

export default TimelinePanel;
