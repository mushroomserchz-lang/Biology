import { useState } from 'react';
import { useWorkbenchStore } from '../store/workbench';
import { Icon } from '../icons/Icon';
import { BranchTreeInspector, BranchTreeSvg } from './BranchTreeSvg';

export function BranchDrawer() {
  const branchTreeVisible = useWorkbenchStore((s) => s.branchTreeVisible);
  const setBranchTreeVisible = useWorkbenchStore((s) => s.setBranchTreeVisible);
  const branchNodes = useWorkbenchStore((s) => s.branchNodes);
  const localSnapshots = useWorkbenchStore((s) => s.localSnapshots);
  const createManualSave = useWorkbenchStore((s) => s.createManualSave);
  const openPanel = useWorkbenchStore((s) => s.openPanel);

  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [label, setLabel] = useState('');

  if (!branchTreeVisible) return null;

  return (
    <section className="branch-drawer" data-testid="branch-tree-panel" aria-label="时间分支树面板">
      <div className="branch-drawer-header">
        <Icon name="branch" size={16} />
        <strong style={{ fontSize: 12, color: '#ecfeff' }}>时间分支树</strong>
        <span className="badge badge-blue mono">{branchNodes.length} 分支 / {localSnapshots.length} 快照</span>
        <input
          className="input"
          style={{ width: 156, height: 25, fontSize: 11 }}
          placeholder="分支起点标签（可选）"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <button type="button" className="btn btn-xs btn-primary" onClick={() => void createManualSave(label.trim() || `手动分支节点 G${branchNodes.length}`)} data-testid="branch-drawer-save">
          <Icon name="save" size={14} />
          创建当前分支存档
        </button>
        <span className="spacer" />
        <button type="button" className="btn btn-xs" onClick={() => openPanel('timeline')}>完整时间线面板</button>
        <button type="button" className="btn btn-xs" onClick={() => setBranchTreeVisible(false)} aria-label="关闭时间分支面板" data-testid="branch-drawer-close">
          <Icon name="close" size={14} />
          收起
        </button>
      </div>
      <div className="branch-drawer-body">
        <div className="branch-canvas-scroll">
          <BranchTreeSvg selectedBranchId={selectedBranchId} onSelectBranch={setSelectedBranchId} compact />
        </div>
        <aside className="branch-inspector">
          <BranchTreeInspector selectedBranchId={selectedBranchId} />
        </aside>
      </div>
    </section>
  );
}

export default BranchDrawer;
