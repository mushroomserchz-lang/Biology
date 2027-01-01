import { useState } from 'react';
import type { LearningMode } from '@biology/shared';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { OrganismTargetBar, SectionTitle, SliderField } from '../../components/common';
import { Icon } from '../../icons/Icon';
import { clamp } from '../../components/uiHelpers';

const MODES: Array<{ value: LearningMode; zh: string; en: string }> = [
  { value: 'hebbian', zh: '赫布联想学习（同步放电强化）', en: 'Hebbian associative' },
  { value: 'evolutionary', zh: '演化学习（权重交给自然选择）', en: 'Evolutionary selection' },
  { value: 'actor-critic', zh: '行动者-评论家强化学习', en: 'Actor-critic RL' },
  { value: 'hybrid', zh: '混合可塑性学习', en: 'Hybrid plasticity' }
];

function activationColor(v: number | undefined): string {
  const val = clamp(Math.abs(v ?? 0), 0, 1.5);
  const t = Math.min(1, val / 1.2);
  const r = Math.round(18 + 30 * t);
  const g = Math.round(48 + 165 * t);
  const b = Math.round(76 + 120 * t);
  return `rgb(${r}, ${g}, ${b})`;
}

export function BrainPanel() {
  const { locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const selected = useWorkbenchStore((s) => s.selectedOrganism);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const selectOrganism = useWorkbenchStore((s) => s.selectOrganism);
  const updateEnvironment = useWorkbenchStore((s) => s.updateEnvironment);
  const tuneSynapse = useWorkbenchStore((s) => s.tuneSynapse);
  const trainBrain = useWorkbenchStore((s) => s.trainBrain);

  const [layer, setLayer] = useState<1 | 2>(1);
  const [weightIndex, setWeightIndex] = useState(0);
  const [delta, setDelta] = useState(0.15);
  const [episodes, setEpisodes] = useState(10);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string[]>([]);

  const org = selected ?? world?.organisms.find((o) => o.id === selectedId) ?? world?.organisms[0] ?? null;
  const envMode = world?.settings.environment.learningMode ?? 'hebbian';

  if (!org) {
    return (
      <div>
        <OrganismTargetBar />
        <div className="muted">{locale === 'zh' ? '选择生物后展示其活体神经网络。' : 'Select an organism to inspect its network.'}</div>
      </div>
    );
  }

  const net = org.brain.network;
  const cfg = org.brain.config;
  const visI = Math.min(8, net.inputSize);
  const visH = Math.min(8, net.hiddenSize);
  const visO = Math.min(6, net.outputSize);

  const svgW = 560;
  const svgH = 250;
  const colX: [number, number, number] = [68, 278, 488];
  const inputY = (i: number) => 28 + (i + 0.5) * ((svgH - 44) / Math.max(1, visI));
  const hiddenY = (j: number) => 28 + (j + 0.5) * ((svgH - 44) / Math.max(1, visH));
  const outputY = (k: number) => 28 + (k + 0.5) * ((svgH - 44) / Math.max(1, visO));

  const weights = layer === 1 ? net.w1 : net.w2;
  const maxIdx = Math.max(0, weights.length - 1);
  const safeIdx = clamp(weightIndex, 0, maxIdx);
  const currentWeight = weights[safeIdx] ?? 0;

  const runTrain = async (reward: number) => {
    setBusy(true);
    try {
      if (selectedId !== org.id) await selectOrganism(org.id);
      await trainBrain(reward, Math.max(1, Math.min(200, Math.round(episodes))));
      setFeedback((prev) => [
        `${reward > 0 ? '正反馈训练' : '负反馈抑制'} reward=${reward} episodes=${episodes} -> ${new Date().toLocaleTimeString('en-GB', { hour12: false })}`,
        ...prev
      ].slice(0, 10));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="panel-brain-body">
      <OrganismTargetBar />

      <div className="subcard">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
          <span style={{ fontWeight: 600, fontSize: 11.5 }}>{locale === 'zh' ? '全球默认学习模式' : 'Global Learning Mode'}</span>
          <span className="badge badge-blue mono">{cfg.mode}</span>
        </div>
        <select
          className="select"
          value={envMode}
          aria-label={locale === 'zh' ? '学习模式切换' : 'Learning mode'}
          onChange={(e) => void updateEnvironment({ learningMode: e.target.value as LearningMode })}
        >
          {MODES.map((m) => (
            <option key={m.value} value={m.value}>{locale === 'zh' ? m.zh : m.en}</option>
          ))}
        </select>
        <div className="muted" style={{ fontSize: 10.5, marginTop: 5 }}>
          {locale === 'zh' ? '切换学习模式会应用到环境配置并同步更新群体中个体的大脑配置。' : 'Changing mode updates world environment settings and individual brain configs.'}
        </div>
      </div>

      <SectionTitle icon="brain">{locale === 'zh' ? '实时突触连接图' : 'Live Synaptic Graph'}</SectionTitle>
      <div className="brain-svg-wrap">
        <svg width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`} style={{ display: 'block', minWidth: 480 }}>
          <text x={colX[0]} y="14" fill="#7dd3fc" fontSize="10" textAnchor="middle">输入 Input</text>
          <text x={colX[1]} y="14" fill="#5eead4" fontSize="10" textAnchor="middle">隐藏层 Hidden</text>
          <text x={colX[2]} y="14" fill="#fbbf24" fontSize="10" textAnchor="middle">行为输出 Output</text>

          {Array.from({ length: visH }, (_, j) =>
            Array.from({ length: visI }, (_, i) => {
              const idx = j * net.inputSize + i;
              const w = net.w1[idx] ?? 0;
              return (
                <line
                  key={`w1-${i}-${j}`}
                  x1={colX[0] + 11}
                  y1={inputY(i)}
                  x2={colX[1] - 11}
                  y2={hiddenY(j)}
                  stroke={w >= 0 ? '#2dd4bf' : '#f59e0b'}
                  strokeOpacity={Math.min(0.85, 0.1 + Math.abs(w) * 0.65)}
                  strokeWidth={Math.min(3, 0.5 + Math.abs(w) * 1.2)}
                />
              );
            })
          )}
          {Array.from({ length: visO }, (_, k) =>
            Array.from({ length: visH }, (_, j) => {
              const idx = k * net.hiddenSize + j;
              const w = net.w2[idx] ?? 0;
              return (
                <line
                  key={`w2-${j}-${k}`}
                  x1={colX[1] + 11}
                  y1={hiddenY(j)}
                  x2={colX[2] - 11}
                  y2={outputY(k)}
                  stroke={w >= 0 ? '#2dd4bf' : '#f59e0b'}
                  strokeOpacity={Math.min(0.85, 0.1 + Math.abs(w) * 0.65)}
                  strokeWidth={Math.min(3, 0.5 + Math.abs(w) * 1.2)}
                />
              );
            })
          )}

          {Array.from({ length: visI }, (_, i) => (
            <g key={`in-${i}`}>
              <circle className="neural-node" cx={colX[0]} cy={inputY(i)} r="10" fill={activationColor(net.lastInputs[i])} stroke="#38bdf8" strokeWidth="1.4" />
              <text x={colX[0] - 15} y={inputY(i) + 3.5} fill="#9ec4d4" fontSize="9.5" textAnchor="end">I{i}</text>
            </g>
          ))}
          {Array.from({ length: visH }, (_, j) => (
            <g key={`hid-${j}`}>
              <circle className="neural-node" cx={colX[1]} cy={hiddenY(j)} r="10" fill={activationColor(net.lastHidden[j])} stroke="#5eead4" strokeWidth="1.4" />
              <text x={colX[1]} y={hiddenY(j) + 3} fill="#e2f3f8" fontSize="8.5" textAnchor="middle">H{j}</text>
            </g>
          ))}
          {Array.from({ length: visO }, (_, k) => (
            <g key={`out-${k}`}>
              <circle className="neural-node" cx={colX[2]} cy={outputY(k)} r="10" fill={activationColor(net.lastOutputs[k])} stroke="#f59e0b" strokeWidth="1.4" />
              <text x={colX[2] + 15} y={outputY(k) + 3.5} fill="#fde68a" fontSize="9.5">O{k}</text>
            </g>
          ))}
        </svg>
      </div>
      <div className="row-wrap muted" style={{ fontSize: 10.5, margin: '5px 0 8px', gap: 10 }}>
        <span><span style={{ color: '#2dd4bf' }}>青色线</span> 正权重兴奋</span>
        <span><span style={{ color: '#f59e0b' }}>琥珀线</span> 负权重抑制</span>
        <span>{locale === 'zh' ? '节点亮度代表当前激活值' : 'Node brightness shows activation'}</span>
      </div>

      <div className="grid-3" style={{ marginBottom: 8 }}>
        <div className="subcard" style={{ marginBottom: 0, padding: 6 }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '累计奖赏' : 'Cumulative reward'}</div>
          <div className="mono" style={{ color: 'var(--teal-soft)', fontWeight: 700 }}>{net.cumulativeReward.toFixed(2)}</div>
        </div>
        <div className="subcard" style={{ marginBottom: 0, padding: 6 }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '最近奖赏' : 'Last reward'}</div>
          <div className="mono" style={{ color: 'var(--amber-soft)', fontWeight: 700 }}>{net.lastReward.toFixed(3)}</div>
        </div>
        <div className="subcard" style={{ marginBottom: 0, padding: 6 }}>
          <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '评论家更新' : 'Critic updates'}</div>
          <div className="mono" style={{ fontWeight: 700 }}>{org.brain.criticUpdates}</div>
        </div>
      </div>

      <div className="kv-grid subcard" style={{ fontSize: 11 }}>
        <span className="kv-key">{locale === 'zh' ? '突触可塑率' : 'Plasticity rate'}</span><span className="kv-val">{cfg.plasticityRate.toFixed(4)}</span>
        <span className="kv-key">{locale === 'zh' ? '赫布学习率' : 'Hebbian rate'}</span><span className="kv-val">{cfg.hebbianRate.toFixed(4)}</span>
        <span className="kv-key">{locale === 'zh' ? 'Actor 学习率' : 'Actor learning rate'}</span><span className="kv-val">{cfg.actorLearningRate.toFixed(4)}</span>
        <span className="kv-key">{locale === 'zh' ? '折扣因子 gamma' : 'Discount gamma'}</span><span className="kv-val">{cfg.gamma.toFixed(3)}</span>
        <span className="kv-key">{locale === 'zh' ? '拉马克遗传比例' : 'Lamarck ratio'}</span><span className="kv-val">{(cfg.lamarckianInheritanceRatio * 100).toFixed(1)}%</span>
      </div>

      <SectionTitle icon="flask">{locale === 'zh' ? '奖赏塑形训练' : 'Reward Shaping Training'}</SectionTitle>
      <div className="row" style={{ marginBottom: 7 }}>
        <span className="muted" style={{ fontSize: 11 }}>{locale === 'zh' ? '训练轮数' : 'Episodes'}</span>
        <input type="number" className="input mono" style={{ width: 86 }} min={1} max={200} value={episodes} onChange={(e) => setEpisodes(Number(e.target.value))} />
      </div>
      <div className="grid-2" style={{ marginBottom: 8 }}>
        <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void runTrain(1.5)}>
          <Icon name="plus" size={14} />
          {locale === 'zh' ? '正反馈训练' : 'Positive reward'}
        </button>
        <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => void runTrain(-1.5)}>
          <Icon name="minus" size={14} />
          {locale === 'zh' ? '负反馈抑制' : 'Negative feedback'}
        </button>
      </div>

      <SectionTitle icon="sliders">{locale === 'zh' ? '突触权重精细微调' : 'Synaptic Fine Tuning'}</SectionTitle>
      <div className="grid-2">
        <div className="field">
          <span className="field-label">{locale === 'zh' ? '网络层' : 'Layer'}</span>
          <select className="select" value={layer} aria-label={locale === 'zh' ? '突触层选择' : 'Synapse layer'} onChange={(e) => { setLayer(Number(e.target.value) as 1 | 2); setWeightIndex(0); }}>
            <option value={1}>Layer 1: Input to Hidden (w1, {net.w1.length})</option>
            <option value={2}>Layer 2: Hidden to Output (w2, {net.w2.length})</option>
          </select>
        </div>
        <div className="field">
          <span className="field-label">{locale === 'zh' ? `权重索引 (0..${maxIdx})` : `Weight index (0..${maxIdx})`}</span>
          <input type="number" className="input mono" min={0} max={maxIdx} value={safeIdx} aria-label={locale === 'zh' ? '突触权重索引' : 'Weight index'} onChange={(e) => setWeightIndex(clamp(Number(e.target.value), 0, maxIdx))} />
        </div>
      </div>
      <div className="muted mono" style={{ fontSize: 11, marginBottom: 5 }}>
        w{layer}[{safeIdx}] = {currentWeight.toFixed(4)}
      </div>
      <SliderField label={locale === 'zh' ? '调整增量 delta' : 'Delta'} value={delta} min={-0.5} max={0.5} step={0.05} onChange={setDelta} />
      <button
        type="button"
        className="btn btn-primary btn-sm"
        style={{ width: '100%' }}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            if (selectedId !== org.id) await selectOrganism(org.id);
            await tuneSynapse(layer, safeIdx, delta);
            setFeedback((prev) => [`tuneSynapse(${layer}, ${safeIdx}, ${delta})`, ...prev].slice(0, 10));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Icon name="check" size={14} />
        {locale === 'zh' ? '应用突触调整' : 'Apply synapse adjustment'}
      </button>

      {feedback.length > 0 ? (
        <div className="log-box" style={{ marginTop: 8 }}>
          {feedback.map((f, i) => <div key={i}>{f}</div>)}
        </div>
      ) : null}
    </div>
  );
}

export default BrainPanel;
