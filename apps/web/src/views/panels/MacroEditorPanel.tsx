import { useState } from 'react';
import type { MacroAdjustmentInput } from '@biology/shared';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { macroKindLabel } from '../../components/uiHelpers';
import { OrganismTargetBar, SectionTitle } from '../../components/common';
import { Icon } from '../../icons/Icon';

const KINDS: MacroAdjustmentInput['kind'][] = [
  'metabolism', 'size', 'division', 'adhesion', 'motility', 'defense', 'sensory', 'reproduction', 'repair', 'longevity'
];

const SIDE_EFFECTS: Record<MacroAdjustmentInput['kind'], [string, string]> = {
  metabolism: ['提高能量转化但增加耗氧与食物竞争；过低会导致能量入不敷出。', 'Boosts ATP yield while increasing oxygen demand and food competition.'],
  size: ['体型变大增强储备与抗逆，但表面积体积比下降并增加分裂能耗。', 'Larger size improves storage but raises maintenance and division cost.'],
  division: ['增强细胞周期信号会加快繁殖，也可能削弱黏附并提高癌变风险。', 'Faster cell cycling speeds growth, yet can weaken adhesion and raise cancer risk.'],
  adhesion: ['黏附增强促进多细胞团形成，代价是单细胞游动灵活度下降。', 'Stronger adhesion favors multicellular clusters at the cost of free swimming.'],
  motility: ['鞭毛与肌肉表达上调提高逃逸与觅食能力，但消耗大量能量。', 'Flagella and muscle upregulation improves foraging yet burns energy.'],
  defense: ['护甲与毒素防御降低被捕食率，但增加物质合成负担并拖慢生长。', 'Armor and toxins deter predators while slowing growth.'],
  sensory: ['感光与化学感受增强提升环境定位，伴随神经与蛋白表达成本。', 'Sharper light and chemical sensing costs protein synthesis energy.'],
  reproduction: ['配子与繁殖投入增加后代供给，可能挤占躯体修复资源。', 'Gamete investment boosts offspring supply but competes with somatic repair.'],
  repair: ['DNA 修复通路加强可降低突变负荷，却会降低新性状产生速率。', 'Stronger DNA repair reduces mutation load and slows novelty.'],
  longevity: ['端粒维护与抗氧化延长寿命，但可能降低组织更新速度。', 'Telomere maintenance extends lifespan at the cost of tissue turnover.']
};

export function MacroEditorPanel() {
  const { locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const selected = useWorkbenchStore((s) => s.selectedOrganism);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const selectOrganism = useWorkbenchStore((s) => s.selectOrganism);
  const applyMacroAdjustment = useWorkbenchStore((s) => s.applyMacroAdjustment);

  const [deltas, setDeltas] = useState<Record<string, number>>(() =>
    Object.fromEntries(KINDS.map((k) => [k, 15]))
  );
  const [history, setHistory] = useState<string[]>([]);
  const [busyKind, setBusyKind] = useState<string | null>(null);

  const org = selected ?? world?.organisms.find((o) => o.id === selectedId) ?? world?.organisms[0] ?? null;

  const applyOne = async (kind: MacroAdjustmentInput['kind'], delta: number) => {
    if (!org) return;
    setBusyKind(kind);
    try {
      if (selectedId !== org.id) await selectOrganism(org.id);
      await applyMacroAdjustment({ kind, delta });
      setHistory((prev) => [
        `${new Date().toLocaleTimeString('en-GB', { hour12: false })} | ${org.name} | ${macroKindLabel(kind, locale)} ${delta > 0 ? '+' : ''}${delta}`,
        ...prev
      ].slice(0, 20));
    } finally {
      setBusyKind(null);
    }
  };

  return (
    <div data-testid="panel-macroEditor-body">
      <OrganismTargetBar />
      <div className="notice" style={{ marginBottom: 8 }}>
        <Icon name="info" size={16} />
        <span>
          {locale === 'zh'
            ? '宏观调节并非直接修改浮点数值，而是通过定向诱变改写真实染色体片段。每次调整都会附带连锁多效性，请结合图鉴与基因表达表观察副作用。'
            : 'Macro adjustments apply directed mutagenesis to real DNA cassettes rather than editing floats directly. Pleiotropic side effects are expected.'}
        </span>
      </div>

      {KINDS.map((kind) => {
        const delta = deltas[kind] ?? 15;
        const effect = SIDE_EFFECTS[kind] ?? ['', ''];
        return (
          <div key={kind} className="subcard" style={{ padding: '7px 8px', marginBottom: 6 }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 3 }}>
              <strong style={{ fontSize: 12, color: 'var(--teal-soft)' }}>{macroKindLabel(kind, locale)}</strong>
              <div className="row" style={{ gap: 4 }}>
                <button type="button" className="btn btn-xs btn-icon" aria-label={`减少${macroKindLabel(kind, locale)}`} onClick={() => setDeltas((s) => ({ ...s, [kind]: Math.max(-50, delta - 5) }))}>
                  <Icon name="minus" size={14} />
                </button>
                <span className="mono" style={{ width: 32, textAlign: 'center', fontSize: 12 }}>{delta}</span>
                <button type="button" className="btn btn-xs btn-icon" aria-label={`增加${macroKindLabel(kind, locale)}`} onClick={() => setDeltas((s) => ({ ...s, [kind]: Math.min(50, delta + 5) }))}>
                  <Icon name="plus" size={14} />
                </button>
              </div>
            </div>
            <input
              type="range"
              min={-50}
              max={50}
              step={1}
              value={delta}
              aria-label={`${macroKindLabel(kind, locale)} delta`}
              onChange={(e) => setDeltas((s) => ({ ...s, [kind]: Number(e.target.value) }))}
            />
            <div className="muted" style={{ fontSize: 10.5, lineHeight: 1.45, margin: '3px 0 6px' }}>{locale === 'zh' ? effect[0] : effect[1]}</div>
            <div className="row" style={{ justifyContent: 'flex-end', gap: 5 }}>
              <button type="button" className="btn btn-xs" disabled={!org || busyKind === kind} onClick={() => void applyOne(kind, -Math.abs(delta || 15))}>
                {locale === 'zh' ? '反向调节' : 'Reverse'}
              </button>
              <button type="button" className="btn btn-xs btn-primary" disabled={!org || busyKind === kind} onClick={() => void applyOne(kind, delta)}>
                <Icon name="sliders" size={14} />
                {busyKind === kind ? (locale === 'zh' ? '诱变中' : 'Applying') : (locale === 'zh' ? '应用宏观调整' : 'Apply')}
              </button>
            </div>
          </div>
        );
      })}

      <SectionTitle icon="clock">{locale === 'zh' ? '本地面板调节历史' : 'Local Action History'}</SectionTitle>
      <div className="log-box" data-testid="macro-history">
        {history.length ? history.map((line, i) => <div key={i}>{line}</div>) : <span className="muted">{locale === 'zh' ? '尚未在此面板应用调整。引擎通知与表型差异也会同步显示在右下角消息流。' : 'No adjustments applied from this panel yet.'}</span>}
      </div>
    </div>
  );
}

export default MacroEditorPanel;
