import type { DslRuleGraph, DslNodeKind } from '@biology/shared';

export const STANDARD_SIGNALS = [
  { id: 'lightLevel', zh: '光照强度 lightLevel', en: 'Light lightLevel' },
  { id: 'nutrientLevel', zh: '养分浓度 nutrientLevel', en: 'Nutrient nutrientLevel' },
  { id: 'temperature', zh: '环境温度 temperature', en: 'Temperature temperature' },
  { id: 'toxinLevel', zh: '毒素水平 toxinLevel', en: 'Toxin toxinLevel' },
  { id: 'crowdDensity', zh: '拥挤密度 crowdDensity', en: 'Crowding crowdDensity' },
  { id: 'damageLevel', zh: '组织损伤 damageLevel', en: 'Damage damageLevel' },
  { id: 'energy', zh: '能量储备 energy', en: 'Energy energy' },
  { id: 'oxygen', zh: '溶解氧 oxygen', en: 'Oxygen oxygen' }
];

export const MATH_OPS = ['add', 'sub', 'mul', 'div', 'min', 'max', 'abs', 'sin', 'cos', 'sqrt', 'pow', 'clamp'];
export const COMPARE_OPS = ['gt', 'gte', 'lt', 'lte', 'eq', 'neq'];
export const LOGIC_OPS = ['and', 'or', 'not'];

export function makeStarterGraph(kind: 'phototaxis' | 'toxin' | 'predation'): DslRuleGraph {
  if (kind === 'toxin') {
    return {
      id: 'preset_toxin_reflex',
      name: '毒性避险反射',
      version: 1,
      description: '高毒素水平触发解毒酶表达并抑制耗能分裂，低毒时恢复代谢。',
      nodes: [
        { id: 'sig_tox', kind: 'signal', label: '毒素信号', position: { x: 36, y: 48 }, config: { signal: 'toxinLevel' } },
        { id: 'sig_nut', kind: 'signal', label: '养分信号', position: { x: 36, y: 158 }, config: { signal: 'nutrientLevel' } },
        { id: 'const_half', kind: 'constant', label: '半饱和阈值', position: { x: 36, y: 268 }, config: { value: 0.5 } },
        { id: 'cmp_tox', kind: 'compare', label: '毒素高于阈值', position: { x: 210, y: 56 }, config: { op: 'gt' } },
        { id: 'mul_detox', kind: 'math', label: '解毒增益', position: { x: 380, y: 48 }, config: { op: 'mul' } },
        { id: 'const_two', kind: 'constant', label: '放大系数 2', position: { x: 210, y: 230 }, config: { value: 2 } },
        { id: 'sub_div', kind: 'math', label: '抑制分裂差值', position: { x: 210, y: 156 }, config: { op: 'sub' } },
        { id: 'out_detox', kind: 'output', label: '输出解毒', position: { x: 528, y: 40 }, config: { target: 'detox', mode: 'add', scale: 0.8, key: 'detox_out' } },
        { id: 'out_div', kind: 'output', label: '输出分裂', position: { x: 528, y: 150 }, config: { target: 'division', mode: 'add', scale: 0.6, key: 'div_out' } }
      ],
      edges: [
        { id: 'e1', source: 'sig_tox', target: 'cmp_tox' },
        { id: 'e2', source: 'const_half', target: 'cmp_tox' },
        { id: 'e3', source: 'sig_tox', target: 'mul_detox' },
        { id: 'e4', source: 'const_two', target: 'mul_detox' },
        { id: 'e5', source: 'mul_detox', target: 'out_detox' },
        { id: 'e6', source: 'const_half', target: 'sub_div' },
        { id: 'e7', source: 'sig_nut', target: 'sub_div' },
        { id: 'e8', source: 'sub_div', target: 'out_div' }
      ]
    };
  }

  if (kind === 'predation') {
    return {
      id: 'preset_hunger_predation',
      name: '饥饿捕食驱动',
      version: 1,
      description: '能量或养分不足时驱动鞭毛游动与攻击性，提高捕食探索强度。',
      nodes: [
        { id: 'sig_e', kind: 'signal', label: '能量储备', position: { x: 36, y: 46 }, config: { signal: 'energy' } },
        { id: 'sig_n', kind: 'signal', label: '环境养分', position: { x: 36, y: 146 }, config: { signal: 'nutrientLevel' } },
        { id: 'const_inv', kind: 'constant', label: '饥饿反转常数', position: { x: 36, y: 246 }, config: { value: 1 } },
        { id: 'sub_e', kind: 'math', label: '能量缺口 1-E', position: { x: 206, y: 42 }, config: { op: 'sub' } },
        { id: 'sub_n', kind: 'math', label: '养分缺口 1-N', position: { x: 206, y: 148 }, config: { op: 'sub' } },
        { id: 'sum_hunger', kind: 'math', label: '饥饿合成', position: { x: 374, y: 96 }, config: { op: 'add' } },
        { id: 'out_mot', kind: 'output', label: '驱动游动', position: { x: 534, y: 52 }, config: { target: 'motilityFlagella', mode: 'add', scale: 0.9, key: 'mot_out' } },
        { id: 'out_agg', kind: 'output', label: '驱动攻击', position: { x: 534, y: 150 }, config: { target: 'aggression', mode: 'add', scale: 0.7, key: 'agg_out' } }
      ],
      edges: [
        { id: 'e1', source: 'const_inv', target: 'sub_e' },
        { id: 'e2', source: 'sig_e', target: 'sub_e' },
        { id: 'e3', source: 'const_inv', target: 'sub_n' },
        { id: 'e4', source: 'sig_n', target: 'sub_n' },
        { id: 'e5', source: 'sub_e', target: 'sum_hunger' },
        { id: 'e6', source: 'sub_n', target: 'sum_hunger' },
        { id: 'e7', source: 'sum_hunger', target: 'out_mot' },
        { id: 'e8', source: 'sum_hunger', target: 'out_agg' }
      ]
    };
  }

  return {
    id: 'preset_light_metabolism',
    name: '光趋向代谢器',
    version: 1,
    description: '随光照强度线性提升光合作用与基础代谢，弱光时转向糖原储备。',
    nodes: [
      { id: 'sig_light', kind: 'signal', label: '光照输入', position: { x: 38, y: 56 }, config: { signal: 'lightLevel' } },
      { id: 'const_gain', kind: 'constant', label: '光增益 0.8', position: { x: 38, y: 172 }, config: { value: 0.8 } },
      { id: 'mul_photo', kind: 'math', label: '光合乘积', position: { x: 218, y: 52 }, config: { op: 'mul' } },
      { id: 'out_photo', kind: 'output', label: '光合作用输出', position: { x: 412, y: 40 }, config: { target: 'photosynthesis', mode: 'add', scale: 1, key: 'photo_out' } },
      { id: 'out_met', kind: 'output', label: '代谢增益输出', position: { x: 412, y: 148 }, config: { target: 'metabolism', mode: 'add', scale: 0.65, key: 'met_out' } }
    ],
    edges: [
      { id: 'e1', source: 'sig_light', target: 'mul_photo' },
      { id: 'e2', source: 'const_gain', target: 'mul_photo' },
      { id: 'e3', source: 'mul_photo', target: 'out_photo' },
      { id: 'e4', source: 'mul_photo', target: 'out_met' }
    ]
  };
}

export function createNodeTemplate(kind: DslNodeKind, index: number): { label: string; config: Record<string, string | number | boolean> } {
  switch (kind) {
    case 'signal': return { label: '信号输入', config: { signal: 'lightLevel' } };
    case 'constant': return { label: `常量 ${index}`, config: { value: 0.5 } };
    case 'math': return { label: '数学运算', config: { op: 'add' } };
    case 'compare': return { label: '阈值比较', config: { op: 'gt' } };
    case 'logic': return { label: '逻辑门', config: { op: 'and' } };
    case 'condition': return { label: '条件分支', config: {} };
    case 'memory': return { label: '记忆延迟', config: { initial: 0 } };
    case 'output': return { label: `性状输出 ${index}`, config: { target: 'metabolism', mode: 'add', scale: 1, key: `out_${index}` } };
  }
}
