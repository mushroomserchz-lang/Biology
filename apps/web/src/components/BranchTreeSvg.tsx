import { useMemo, useState } from 'react';
import type { BranchNode } from '../storage/localDb';
import { useWorkbenchStore } from '../store/workbench';
import { useT } from '../i18n';
import { Icon } from '../icons/Icon';
import { formatBytes, layoutBranchTree } from './uiHelpers';

interface SvgProps {
  selectedBranchId: string | null;
  onSelectBranch: (id: string) => void;
  compact?: boolean;
}

export function BranchTreeSvg({ selectedBranchId, onSelectBranch, compact = false }: SvgProps) {
  const branchNodes = useWorkbenchStore((s) => s.branchNodes);
  const activeBranchId = useWorkbenchStore((s) => s.activeBranchId);
  const { locale } = useT();

  const layout = useMemo(() => layoutBranchTree(branchNodes, activeBranchId, { colGap: 112, laneGap: compact ? 36 : 44 }), [branchNodes, activeBranchId, compact]);

  if (branchNodes.length === 0) {
    return (
      <div className="dock-empty" style={{ margin: 10 }}>
        {locale === 'zh' ? '本地分支库暂无分支节点。点击「创建当前分支存档」或顶部「手动存档」即可种下第一条时间线。' : 'No local branches yet. Create a manual save to seed the timeline.'}
      </div>
    );
  }

  return (
    <svg width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} style={{ display: 'block' }} data-testid="branch-tree-svg">
      {layout.edges.map((e) => (
        <path key={e.id} d={e.d} fill="none" stroke={e.active ? '#2dd4bf' : '#475569'} strokeOpacity={e.active ? 0.9 : 0.55} strokeWidth={e.active ? 2.2 : 1.4} />
      ))}
      {layout.items.map((item) => {
        const isSel = item.node.id === selectedBranchId;
        const fill = item.isHead ? '#2dd4bf' : item.isActive ? '#0d9488' : '#1e3a5f';
        return (
          <g
            key={item.node.id}
            className="phylo-node"
            data-branch-id={item.node.id}
            data-testid="branch-tree-node"
            onClick={() => onSelectBranch(item.node.id)}
          >
            <title>{`${item.node.label} | tick ${item.node.tick} | G${item.node.generationIndex} | ${item.node.createdAt}`}</title>
            <circle
              cx={item.x}
              cy={item.y}
              r={isSel ? 9 : item.isHead ? 7.5 : 6}
              fill={fill}
              stroke={isSel ? '#ffffff' : item.isActive ? '#5eead4' : '#64748b'}
              strokeWidth={isSel ? 2.4 : 1.5}
            />
            <text x={item.x + 11} y={item.y - 2} fill={isSel ? '#ffffff' : '#c3dfea'} fontSize="10.5" fontWeight={isSel || item.isHead ? 600 : 400}>
              {item.node.label.length > 12 ? `${item.node.label.slice(0, 12)}..` : item.node.label}
            </text>
            <text x={item.x + 11} y={item.y + 11} fill="#648fa3" fontSize="9">
              G{item.node.generationIndex} t{item.node.tick}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function BranchTreeInspector({ selectedBranchId }: { selectedBranchId: string | null }) {
  const { t } = useT();
  const branchNodes = useWorkbenchStore((s) => s.branchNodes);
  const localSnapshots = useWorkbenchStore((s) => s.localSnapshots);
  const activeBranchId = useWorkbenchStore((s) => s.activeBranchId);
  const rollbackToSnapshot = useWorkbenchStore((s) => s.rollbackToSnapshot);
  const jumpToBranch = useWorkbenchStore((s) => s.jumpToBranch);
  const pinLocalSnapshot = useWorkbenchStore((s) => s.pinLocalSnapshot);
  const deleteLocalSnapshot = useWorkbenchStore((s) => s.deleteLocalSnapshot);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const node: BranchNode | undefined = branchNodes.find((n) => n.id === selectedBranchId) ?? branchNodes.find((n) => n.id === activeBranchId);
  const meta = node ? localSnapshots.find((m) => m.id === node.snapshotId) : undefined;

  if (!node) {
    return <div className="muted" style={{ fontSize: 11.5 }}>点击任意分支圆点查看存档详情并执行非破坏性回滚。</div>;
  }

  const isLeaf = (node.children ?? []).length === 0;
  const canDelete = !node.isCurrentHead && node.id !== activeBranchId && isLeaf && !(meta?.pinned ?? false);

  return (
    <div data-testid="branch-detail-inspector">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 5 }}>
        <strong style={{ fontSize: 12, color: '#ecfeff' }}>{node.label}</strong>
        {node.id === activeBranchId ? <span className="badge">当前分支</span> : node.isCurrentHead ? <span className="badge badge-blue">HEAD</span> : null}
      </div>
      <div className="kv-grid" style={{ fontSize: 11, marginBottom: 6 }}>
        <span className="kv-key">分支编号</span><span className="kv-val">{node.id.slice(0, 14)}</span>
        <span className="kv-key">刻度 / 世代</span><span className="kv-val">t{node.tick} / G{node.generationIndex}</span>
        {meta ? (
          <>
            <span className="kv-key">个体 / 物种</span><span className="kv-val">{meta.organismCount ?? '-'} / {meta.speciesCount ?? '-'}</span>
            <span className="kv-key">估算体积</span><span className="kv-val">{formatBytes(meta.sizeBytes)}</span>
            <span className="kv-key">保护状态</span><span className="kv-val">{meta.pinned ? '已置顶保护' : meta.isAuto ? '自动存档' : '普通手动存档'}</span>
          </>
        ) : null}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        <button
          type="button"
          className="btn btn-xs btn-primary"
          style={{ justifyContent: 'flex-start' }}
          onClick={() => void rollbackToSnapshot(node.snapshotId)}
          data-testid="branch-rollback-btn"
        >
          <Icon name="branch" size={14} />
          回退到这里并创建新分支
        </button>
        <button
          type="button"
          className="btn btn-xs"
          style={{ justifyContent: 'flex-start' }}
          disabled={node.id === activeBranchId}
          onClick={() => void jumpToBranch(node.id)}
        >
          <Icon name="clock" size={14} />
          {node.id === activeBranchId ? '已在当前分支' : '设为当前分支 / 跳转'}
        </button>
        <button type="button" className="btn btn-xs" style={{ justifyContent: 'flex-start' }} onClick={() => void pinLocalSnapshot(node.snapshotId)}>
          <Icon name="pin" size={14} />
          {meta?.pinned ? '取消保护（置顶）' : '置顶保护该存档'}
        </button>

        {!confirmDelete ? (
          <button type="button" className="btn btn-xs btn-danger" style={{ justifyContent: 'flex-start' }} disabled={!canDelete} title={!canDelete ? '仅允许删除未固定且非当前分支叶节点的快照' : undefined} onClick={() => setConfirmDelete(true)}>
            <Icon name="trash" size={14} />
            删除本地快照
          </button>
        ) : (
          <div className="notice notice-danger" style={{ padding: '5px 7px', flexDirection: 'column', gap: 5 }}>
            <span>确认永久删除此本地快照？其祖先分支不受影响。</span>
            <div className="row" style={{ gap: 5 }}>
              <button
                type="button"
                className="btn btn-xs btn-danger"
                onClick={() => {
                  void deleteLocalSnapshot(node.snapshotId);
                  setConfirmDelete(false);
                }}
              >
                确认删除
              </button>
              <button type="button" className="btn btn-xs" onClick={() => setConfirmDelete(false)}>{t('action.cancel')}</button>
            </div>
          </div>
        )}
      </div>
      <p className="muted" style={{ fontSize: 10.5, lineHeight: 1.5, margin: '7px 0 0' }}>
        回滚语义：回退会先为当前进度自动保存一个安全快照，再从所选快照分叉出一条全新的时间线。旧分支和旧存档完整保留，绝不覆盖历史。
      </p>
    </div>
  );
}
