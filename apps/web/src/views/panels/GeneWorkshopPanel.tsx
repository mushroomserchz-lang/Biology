import { useMemo, useState } from 'react';
import { evaluateFormula, TRAIT_NAMES, validateRuleGraph, type DslNodeKind, type DslRuleGraph } from '@biology/shared';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { Icon } from '../../icons/Icon';
import { SectionTitle, SliderField } from '../../components/common';
import { RuleGraphCanvas } from '../../components/RuleGraphCanvas';
import { COMPARE_OPS, LOGIC_OPS, MATH_OPS, STANDARD_SIGNALS, createNodeTemplate, makeStarterGraph } from './rulePresets';

const PALETTE: Array<{ kind: DslNodeKind; label: string }> = [
  { kind: 'signal', label: '信号' },
  { kind: 'constant', label: '常量' },
  { kind: 'math', label: '数学' },
  { kind: 'compare', label: '比较' },
  { kind: 'logic', label: '逻辑' },
  { kind: 'condition', label: '条件' },
  { kind: 'memory', label: '记忆' },
  { kind: 'output', label: '输出' }
];

export function GeneWorkshopPanel() {
  const { locale } = useT();
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const finalizeCustomGeneGraph = useWorkbenchStore((s) => s.finalizeCustomGeneGraph);
  const runCustomPhysicsRule = useWorkbenchStore((s) => s.runCustomPhysicsRule);
  const world = useWorkbenchStore((s) => s.world);

  const [graph, setGraph] = useState<DslRuleGraph>(() => makeStarterGraph('phototaxis'));
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connectingFromId, setConnectingFromId] = useState<string | null>(null);
  const [confirmCompile, setConfirmCompile] = useState(false);
  const [busy, setBusy] = useState(false);

  const [formula, setFormula] = useState('clamp(0.2 + light * 1.4 - toxin * 0.8, 0, 2)');
  const [sigLight, setSigLight] = useState(0.65);
  const [sigNutrient, setSigNutrient] = useState(0.5);
  const [sigToxin, setSigToxin] = useState(0.1);

  const validation = useMemo(() => validateRuleGraph(graph), [graph]);
  const selectedNode = graph.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedEdge = graph.edges.find((e) => e.id === selectedEdgeId) ?? null;

  const formulaResult = useMemo(() => {
    try {
      return { ok: true, value: evaluateFormula(formula, { light: sigLight, lightLevel: sigLight, nutrient: sigNutrient, nutrientLevel: sigNutrient, toxin: sigToxin, toxinLevel: sigToxin, x: sigNutrient, a: sigLight }) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }, [formula, sigLight, sigNutrient, sigToxin]);

  const addNode = (kind: DslNodeKind) => {
    if (graph.nodes.length >= 64) return;
    const idx = graph.nodes.length;
    const tpl = createNodeTemplate(kind, idx + 1);
    const id = `n_${kind}_${Date.now().toString(36).slice(-5)}_${idx}`;
    const node = {
      id,
      kind,
      label: tpl.label,
      position: { x: 26 + (idx % 4) * 156, y: 24 + (Math.floor(idx / 4) % 3) * 92 },
      config: tpl.config
    };
    setGraph((g) => ({ ...g, nodes: [...g.nodes, node] }));
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
  };

  const patchNodeConfig = (id: string, patch: Record<string, string | number | boolean>) => {
    setGraph((g) => ({
      ...g,
      nodes: g.nodes.map((n) => (n.id === id ? { ...n, config: { ...n.config, ...patch } } : n))
    }));
  };

  const deleteSelectedNode = () => {
    if (!selectedNodeId) return;
    setGraph((g) => ({
      ...g,
      nodes: g.nodes.filter((n) => n.id !== selectedNodeId),
      edges: g.edges.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId)
    }));
    setSelectedNodeId(null);
    setConfirmCompile(false);
  };

  const deleteSelectedEdge = () => {
    if (!selectedEdgeId) return;
    setGraph((g) => ({ ...g, edges: g.edges.filter((e) => e.id !== selectedEdgeId) }));
    setSelectedEdgeId(null);
  };

  const connect = (targetId: string) => {
    if (!connectingFromId) {
      setConnectingFromId(targetId);
      return;
    }
    if (connectingFromId === targetId) {
      setConnectingFromId(null);
      return;
    }
    const srcNode = graph.nodes.find((n) => n.id === connectingFromId);
    if (!srcNode || srcNode.kind === 'output') {
      setConnectingFromId(null);
      return;
    }
    const exists = graph.edges.some((e) => e.source === connectingFromId && e.target === targetId);
    if (!exists) {
      setGraph((g) => ({
        ...g,
        edges: [...g.edges, { id: `e_${Date.now().toString(36)}_${g.edges.length}`, source: connectingFromId, target: targetId }]
      }));
    }
    setConnectingFromId(null);
  };

  const targets: string[] | 'selected' = selectedId ? [selectedId] : 'selected';

  return (
    <div data-testid="panel-geneWorkshop-body">
      <div className="row" style={{ marginBottom: 7, gap: 6 }}>
        <input
          className="input"
          style={{ fontWeight: 600 }}
          value={graph.name}
          aria-label={locale === 'zh' ? '自定义基因名称' : 'Custom gene name'}
          onChange={(e) => setGraph((g) => ({ ...g, name: e.target.value }))}
        />
        <span className={`badge${validation.valid ? '' : ' badge-coral'}`}>
          {validation.valid ? (locale === 'zh' ? '结构有效' : 'Valid') : (locale === 'zh' ? '校验未通过' : 'Invalid')}
        </span>
      </div>

      <div className="row-wrap" style={{ marginBottom: 7, gap: 5 }}>
        <span className="muted" style={{ fontSize: 11 }}>{locale === 'zh' ? '预设模板' : 'Templates'}:</span>
        <button type="button" className="btn btn-xs" onClick={() => { setGraph(makeStarterGraph('phototaxis')); setConfirmCompile(false); }}>光趋向代谢器</button>
        <button type="button" className="btn btn-xs" onClick={() => { setGraph(makeStarterGraph('toxin')); setConfirmCompile(false); }}>毒性避险反射</button>
        <button type="button" className="btn btn-xs" onClick={() => { setGraph(makeStarterGraph('predation')); setConfirmCompile(false); }}>饥饿捕食驱动</button>
      </div>

      <div className="row-wrap" style={{ marginBottom: 7, gap: 4 }}>
        <span className="muted" style={{ fontSize: 11 }}>{locale === 'zh' ? '添加节点' : 'Add node'}:</span>
        {PALETTE.map((p) => (
          <button key={p.kind} type="button" className="btn btn-xs" onClick={() => addNode(p.kind)}>
            <Icon name="plus" size={12} />
            {locale === 'zh' ? p.label : p.kind}
          </button>
        ))}
      </div>

      <RuleGraphCanvas
        graph={graph}
        selectedNodeId={selectedNodeId}
        selectedEdgeId={selectedEdgeId}
        connectingFromId={connectingFromId}
        onSelectNode={(id) => setSelectedNodeId(id)}
        onSelectEdge={(id) => setSelectedEdgeId(id)}
        onMoveNode={(id, x, y) => setGraph((g) => ({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, position: { x, y } } : n)) }))}
        onStartConnect={(id) => setConnectingFromId((cur) => (cur === id ? null : id))}
        onCompleteConnect={connect}
      />

      <div className="row-wrap" style={{ margin: '7px 0', gap: 5 }}>
        <button type="button" className="btn btn-xs btn-danger" disabled={!selectedNodeId} onClick={deleteSelectedNode}>
          <Icon name="trash" size={14} />
          删除选中节点
        </button>
        <button type="button" className="btn btn-xs btn-danger" disabled={!selectedEdgeId} onClick={deleteSelectedEdge}>
          <Icon name="trash" size={14} />
          删除选中连线
        </button>
        {connectingFromId ? (
          <button type="button" className="btn btn-xs btn-amber" onClick={() => setConnectingFromId(null)}>取消连线</button>
        ) : null}
        <span className="muted" style={{ fontSize: 10.5 }}>节点 {graph.nodes.length} / 64 | 连线 {graph.edges.length} / 128</span>
      </div>

      {selectedEdge ? (
        <div className="subcard" style={{ fontSize: 11 }}>
          选中连线：<span className="mono">{selectedEdge.source} &gt;&gt; {selectedEdge.target}</span>（按创建先后作为目标函数的第 1、2、3 个输入）
        </div>
      ) : null}

      {selectedNode ? (
        <div className="subcard" style={{ borderColor: 'rgba(56,189,248,0.28)' }}>
          <div className="row" style={{ marginBottom: 6 }}>
            <span className="badge badge-blue">{selectedNode.kind}</span>
            <input
              className="input"
              value={selectedNode.label}
              aria-label="节点显示名称"
              onChange={(e) => setGraph((g) => ({ ...g, nodes: g.nodes.map((n) => (n.id === selectedNode.id ? { ...n, label: e.target.value } : n)) }))}
            />
          </div>

          {selectedNode.kind === 'signal' ? (
            <select className="select" value={String(selectedNode.config.signal ?? 'lightLevel')} aria-label="信号通道" onChange={(e) => patchNodeConfig(selectedNode.id, { signal: e.target.value })}>
              {STANDARD_SIGNALS.map((s) => <option key={s.id} value={s.id}>{locale === 'zh' ? s.zh : s.en}</option>)}
            </select>
          ) : null}

          {selectedNode.kind === 'constant' || selectedNode.kind === 'memory' ? (
            <div className="field" style={{ marginBottom: 0 }}>
              <span className="field-label">{selectedNode.kind === 'constant' ? '常量值 value' : '初始记忆值 initial'}</span>
              <input type="number" step={0.05} className="input mono" value={Number(selectedNode.kind === 'constant' ? selectedNode.config.value ?? 0 : selectedNode.config.initial ?? 0)} onChange={(e) => patchNodeConfig(selectedNode.id, selectedNode.kind === 'constant' ? { value: Number(e.target.value) } : { initial: Number(e.target.value) })} />
            </div>
          ) : null}

          {selectedNode.kind === 'math' ? (
            <select className="select" value={String(selectedNode.config.op ?? 'add')} onChange={(e) => patchNodeConfig(selectedNode.id, { op: e.target.value })} aria-label="数学运算类型">
              {MATH_OPS.map((op) => <option key={op} value={op}>{op}</option>)}
            </select>
          ) : null}
          {selectedNode.kind === 'compare' ? (
            <select className="select" value={String(selectedNode.config.op ?? 'gt')} onChange={(e) => patchNodeConfig(selectedNode.id, { op: e.target.value })} aria-label="比较运算类型">
              {COMPARE_OPS.map((op) => <option key={op} value={op}>{op}</option>)}
            </select>
          ) : null}
          {selectedNode.kind === 'logic' ? (
            <select className="select" value={String(selectedNode.config.op ?? 'and')} onChange={(e) => patchNodeConfig(selectedNode.id, { op: e.target.value })} aria-label="逻辑运算类型">
              {LOGIC_OPS.map((op) => <option key={op} value={op}>{op}</option>)}
            </select>
          ) : null}

          {selectedNode.kind === 'output' ? (
            <div className="grid-2">
              <div className="field" style={{ marginBottom: 0 }}>
                <span className="field-label">目标性状 TRAIT_NAMES</span>
                <select className="select" value={String(selectedNode.config.target ?? 'metabolism')} onChange={(e) => patchNodeConfig(selectedNode.id, { target: e.target.value })}>
                  {TRAIT_NAMES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <span className="field-label">模式 mode / 缩放 scale</span>
                <div className="row">
                  <select className="select" value={String(selectedNode.config.mode ?? 'add')} onChange={(e) => patchNodeConfig(selectedNode.id, { mode: e.target.value })}>
                    <option value="add">add</option>
                    <option value="mul">mul</option>
                    <option value="set">set</option>
                  </select>
                  <input type="number" step={0.1} className="input mono" value={Number(selectedNode.config.scale ?? 1)} onChange={(e) => patchNodeConfig(selectedNode.id, { scale: Number(e.target.value) })} aria-label="输出缩放" />
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {!validation.valid ? (
        <div className="notice notice-danger" style={{ marginBottom: 8 }}>
          <div>{validation.errors.map((e, i) => <div key={i}>{e}</div>)}</div>
        </div>
      ) : null}

      <div className="row-wrap" style={{ marginBottom: 7 }}>
        <button
          type="button"
          className={`btn btn-sm${confirmCompile ? ' btn-amber' : ' btn-primary'}`}
          disabled={!validation.valid || busy}
          data-testid="finalize-gene-button"
          onClick={async () => {
            if (!confirmCompile) {
              setConfirmCompile(true);
              return;
            }
            setBusy(true);
            try {
              await finalizeCustomGeneGraph(graph, targets);
              setConfirmCompile(false);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Icon name="dna" size={16} />
          {confirmCompile ? '再次点击确认编译注入' : '编译并定型到主世界'}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-danger"
          disabled={!validation.valid || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await runCustomPhysicsRule(graph, selectedId ? [selectedId] : undefined);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Icon name="flask" size={16} />
          沙盒立即执行物理规则
        </button>
      </div>

      {confirmCompile ? (
        <div className="notice" style={{ marginBottom: 7, fontSize: 11 }}>
          编译器将对你的图执行 8 种环境场景采样与最小二乘参数拟合，并送入细胞存活测试（viability test）。通过后生成真实 ATCG 编码序列并定型为基因卡注入目标{selectedId ? '选中生物' : '选中对象'}（当前世界分区：{world?.settings.zoneMeta.zone === 'special' ? '特殊区' : '普通区'}）。
        </div>
      ) : null}

      <div className="notice notice-warn" style={{ marginBottom: 10, fontSize: 11 }}>
        警告：沙盒立即执行物理规则会绕过基因表达间接调节，直接对世界施加速算干预。此类修改会把世界标记为沙盒修改并归入特殊隔离分区，云端上传与排行榜/普通市场将自动隔离。
      </div>

      <SectionTitle icon="code">{locale === 'zh' ? '安全公式实时试算器 (evaluateFormula)' : 'Live Formula Calculator'}</SectionTitle>
      <input className="input mono" style={{ marginBottom: 6 }} value={formula} onChange={(e) => setFormula(e.target.value)} aria-label="测试公式 DSL" />
      <div className="grid-3" style={{ gap: 6 }}>
        <div className="mono" style={{ fontSize: 10.5, color: 'var(--cyan)' }}>light={sigLight.toFixed(2)}</div>
        <div className="mono" style={{ fontSize: 10.5, color: 'var(--cyan)' }}>nutrient={sigNutrient.toFixed(2)}</div>
        <div className="mono" style={{ fontSize: 10.5, color: 'var(--cyan)' }}>toxin={sigToxin.toFixed(2)}</div>
      </div>
      <SliderField label="light" value={sigLight} min={0} max={1} step={0.01} onChange={setSigLight} />
      <SliderField label="nutrient" value={sigNutrient} min={0} max={1} step={0.01} onChange={setSigNutrient} />
      <SliderField label="toxin" value={sigToxin} min={0} max={1} step={0.01} onChange={setSigToxin} />
      <div className="log-box">
        {formulaResult.ok ? `result = ${Number(formulaResult.value).toFixed(4)}` : `错误: ${formulaResult.error}`}
      </div>
      <div className="muted" style={{ fontSize: 10.5, marginTop: 5 }}>
        支持函数：min, max, clamp, sin, cos, abs, sqrt, exp, pow, if。可用变量：light, nutrient, toxin, x, a 及对应完整信号名。
      </div>
    </div>
  );
}

export default GeneWorkshopPanel;
