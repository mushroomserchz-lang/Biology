import { useState } from 'react';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { SectionTitle, SliderField } from '../../components/common';
import { Icon } from '../../icons/Icon';
import { makeStarterGraph } from './rulePresets';
import type { IconName } from '../../icons/Icon';

const DISASTERS: Array<{ kind: string; title: string; icon: IconName; desc: string; selection: string }> = [
  { kind: 'uv-surge', title: '紫外耀斑爆发 (uv-surge)', icon: 'sun', desc: '强紫外辐射席卷海面，直接提升 DNA 损伤与突变率。', selection: '选择方向：抗辐射修复、色素屏蔽、躲避强光表层。' },
  { kind: 'thermal-shock', title: '热液温度冲击 (thermal-shock)', icon: 'flask', desc: '热液异常活动引发水温剧烈波动，冲击不耐温细胞膜与酶活。', selection: '选择方向：耐热蛋白、热休克分子伴侣、膜脂稳定性。' },
  { kind: 'ice-age', title: '冰期寒潮降临 (ice-age)', icon: 'drop', desc: '持续低温冰期冷却海域，降低基础代谢并压缩宜居深度。', selection: '选择方向：耐寒代谢、抗冻蛋白、脂膜流动性调节。' },
  { kind: 'toxin-bloom', title: '赤潮藻毒素暴发 (toxin-bloom)', icon: 'skull', desc: '有毒微生物爆发性增殖，释放毒素污染生态网格。', selection: '选择方向：解毒酶系统、抗毒素蛋白、外排转运泵。' },
  { kind: 'viral-outbreak', title: '病毒大流行 (viral-outbreak)', icon: 'shield', desc: '高传染性病毒株扩散，部分病毒片段可能整合进宿主基因组。', selection: '选择方向：免疫记忆、抗病毒蛋白、群体免疫。' },
  { kind: 'nutrient-boom', title: '富营养盐脉冲 (nutrient-boom)', icon: 'leaf', desc: '深层营养盐上涌带来短暂繁荣，随后可能引发缺氧与种群崩溃。', selection: '选择方向：高效摄取、储能、竞争与捕食。' },
  { kind: 'ocean-anoxia', title: '海洋缺氧事件 (ocean-anoxia)', icon: 'drop', desc: '海水溶解氧骤降，好氧生物面临窒息与能量危机。', selection: '选择方向：厌氧代谢、高氧亲和力血红蛋白、低耗氧体型。' }
];

export function DisastersPanel() {
  const { locale } = useT();
  const triggerDisaster = useWorkbenchStore((s) => s.triggerDisaster);
  const applySandboxTweak = useWorkbenchStore((s) => s.applySandboxTweak);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const world = useWorkbenchStore((s) => s.world);

  const [energyGrant, setEnergyGrant] = useState(2000);
  const [rareGrant, setRareGrant] = useState(20);
  const [mutationRate, setMutationRate] = useState(10);
  const [dragMult, setDragMult] = useState(0.5);
  const [speedMult, setSpeedMult] = useState(2);

  return (
    <div data-testid="panel-disasters-body">
      <div className="notice" style={{ marginBottom: 8 }}>
        <Icon name="info" size={16} />
        <span>
          {locale === 'zh'
            ? '上方生态灾变属于环境选择压实验，用于观察自然选择与适应演化；下方「沙盒魔改工具」会直接改写规则或注入资源，并明确把世界转入特殊隔离分区。'
            : 'Ecological disasters apply selection pressure; god tools below mutate provenance into the special zone.'}
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
        {DISASTERS.map((d) => (
          <div key={d.kind} className="subcard" style={{ marginBottom: 0 }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
              <strong className="row" style={{ gap: 6, fontSize: 12, color: '#e2f3f8' }}>
                <Icon name={d.icon} size={16} />
                {d.title}
              </strong>
            </div>
            <div className="sub" style={{ fontSize: 11, lineHeight: 1.45 }}>{d.desc}</div>
            <div className="muted" style={{ fontSize: 10.5, margin: '3px 0 7px' }}>{d.selection}</div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-xs btn-amber" onClick={() => void triggerDisaster(d.kind)} data-testid={`disaster-${d.kind}`}>
                <Icon name="warning" size={14} />
                {locale === 'zh' ? '触发该灾变' : 'Trigger disaster'}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="subcard" style={{ borderColor: 'rgba(245,158,11,0.45)', background: 'rgba(245,158,11,0.06)', padding: 10 }}>
        <div className="row" style={{ gap: 7, color: 'var(--amber-soft)', fontWeight: 700, fontSize: 12.5, marginBottom: 6 }}>
          <Icon name="lock" size={16} />
          <span>沙盒魔改工具（启用后世界转为特殊隔离区）</span>
        </div>
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginBottom: 8 }}>
          以下工具绕过自然演化约束。每次调用都会写入 sandboxModified 与特殊区来源标记；特殊区产物不能进入普通市场、普通排行榜或普通区纯净经济。
          当前世界分区：<strong className="mono">{world?.settings.zoneMeta.zone === 'special' ? '特殊魔改区' : '普通演化区（点击任意魔改工具后将转入特殊区）'}</strong>
        </div>

        <SectionTitle icon="gacha">资源注入 grant-currency</SectionTitle>
        <SliderField label="补充演化能量" value={energyGrant} min={100} max={100000} step={100} onChange={setEnergyGrant} />
        <SliderField label="补充定向稀有货币" value={rareGrant} min={1} max={500} step={1} onChange={setRareGrant} />
        <button type="button" className="btn btn-xs btn-amber" style={{ marginBottom: 8 }} onClick={() => void applySandboxTweak('grant-currency', { evolutionEnergy: energyGrant, targetedCurrency: rareGrant })}>
          注入资源并标记特殊区
        </button>

        <SectionTitle icon="dna">瞬时诱变 instant-evolve</SectionTitle>
        <button
          type="button"
          className="btn btn-xs btn-amber"
          style={{ marginBottom: 8, display: 'flex', marginLeft: 0 }}
          onClick={() => void applySandboxTweak('instant-evolve', selectedId ? { organismIds: [selectedId] } : {})}
        >
          对选中生物施加强效瞬时演化
        </button>

        <SectionTitle icon="cell">强制分裂 force-divide</SectionTitle>
        <button type="button" className="btn btn-xs btn-amber" disabled={!selectedId} style={{ marginBottom: 8, display: 'flex', marginLeft: 0 }} onClick={() => void applySandboxTweak('force-divide', { organismId: selectedId })}>
          强制目标立即释放 3 个子代
        </button>

        <SectionTitle icon="sliders">突变倍率与物理覆写</SectionTitle>
        <SliderField label="突变倍率 multiplier" value={mutationRate} min={0} max={200} step={1} onChange={setMutationRate} />
        <button type="button" className="btn btn-xs btn-amber" style={{ marginBottom: 8 }} onClick={() => void applySandboxTweak('set-mutation-rate', { multiplier: mutationRate })}>
          设置突变率倍率
        </button>
        <SliderField label="水流阻力倍率 dragMultiplier" value={dragMult} min={0.05} max={10} step={0.05} onChange={setDragMult} />
        <SliderField label="个体推进倍率 speedMultiplier" value={speedMult} min={0.1} max={20} step={0.1} onChange={setSpeedMult} />
        <button type="button" className="btn btn-xs btn-amber" style={{ marginBottom: 8 }} onClick={() => void applySandboxTweak('set-physics', { dragMultiplier: dragMult, speedMultiplier: speedMult, gravityY: 0 })}>
          覆写物理参数 set-physics
        </button>

        <SectionTitle icon="code">未验证基因图注入 inject-unverified-graph</SectionTitle>
        <button
          type="button"
          className="btn btn-xs btn-danger"
          onClick={() => {
            const graph = makeStarterGraph('phototaxis');
            graph.name = `沙盒未验证回路 G${world?.generationIndex ?? 0}`;
            void applySandboxTweak('inject-unverified-graph', { graph });
          }}
        >
          绕过存活验证注入规则图到选中目标
        </button>
      </div>
    </div>
  );
}

export default DisastersPanel;
