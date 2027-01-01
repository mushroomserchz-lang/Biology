import { TRAIT_NAMES } from '@biology/shared';

export const TRAIT_LABELS_ZH: Record<string, string> = {
  metabolism: '代谢速率',
  growth: '生长速率',
  division: '分裂倾向',
  adhesion: '细胞黏附',
  differentiation: '分化潜能',
  repair: '自我修复',
  motilityFlagella: '鞭毛运动',
  motilityCilia: '纤毛运动',
  motilityMuscle: '肌肉收缩',
  armor: '外甲防御',
  toxin: '毒素分泌',
  antitoxin: '抗毒能力',
  photosynthesis: '光合作用',
  chemosynthesis: '化能合成',
  sugarSynthesis: '糖类合成',
  lipidSynthesis: '脂质合成',
  detox: '解毒能力',
  oxygenAffinity: '氧亲和力',
  anaerobicCapacity: '厌氧能力',
  heatTolerance: '耐热性',
  coldTolerance: '耐寒性',
  phTolerance: '酸碱耐受',
  salinityTolerance: '盐度耐受',
  radiationResistance: '抗辐射',
  lightSensitivity: '趋光性',
  chemoSensitivity: '趋化性',
  touchSensitivity: '触觉敏感度',
  painResponse: '伤害反应',
  investigationDrive: '探索欲',
  fearResponse: '逃避反应',
  hungerDrive: '摄食驱动',
  matingDrive: '繁殖驱动',
  aggression: '攻击性',
  cooperation: '合作倾向',
  communication: '信息交流',
  memoryPlasticity: '记忆可塑性',
  learnRate: '学习速率',
  rlGamma: '远期回报偏好',
  rlLambda: '经验衰减平衡',
  immuneStrength: '免疫强度',
  antigenDiversity: '抗原多样性',
  viralResistance: '抗病毒能力',
  hgtCompetence: '水平基因转移',
  symbiosisAffinity: '共生亲和',
  germlineFidelity: '生殖系保真',
  mutationRate: '突变率',
  crossoverRate: '交叉重组率',
  ploidyStability: '倍性稳定性',
  stemness: '干细胞性',
  apoptosis: '细胞凋亡',
  extracellularMatrix: '胞外基质',
  bioluminescence: '生物发光',
  camouflage: '伪装能力',
  structuralDensity: '结构密度',
  storageCapacity: '储能容量',
  recombinationBias: '重组偏倚',
  courtshipDisplay: '求偶展示',
  offspringInvestment: '后代投入',
  osmoticBalance: '渗透压平衡',
  membraneFluidity: '膜流动性',
  hydrodynamicShape: '流体动力学外形',
  longevity: '寿命潜能',
  cancerSuppression: '抑癌能力'
};

export interface TraitChange {
  index: number;
  trait: string;
  label: string;
  before: number;
  after: number;
  delta: number;
}

function extractTraitValues(input: unknown): number[] | undefined {
  if (Array.isArray(input)) return input.map(Number);
  if (input && typeof input === 'object') {
    const obj = input as Record<string, unknown>;
    if (Array.isArray(obj.values)) return obj.values.map(Number);
    if (obj.traits && typeof obj.traits === 'object') return extractTraitValues((obj.traits as Record<string, unknown>).values);
  }
  return undefined;
}

export function computeTraitChanges(beforeInput: unknown, afterInput: unknown, threshold = 0.004): TraitChange[] {
  const before = extractTraitValues(beforeInput) ?? [];
  const after = extractTraitValues(afterInput) ?? [];
  const length = Math.max(before.length, after.length, TRAIT_NAMES.length);
  const changes: TraitChange[] = [];

  for (let i = 0; i < length; i += 1) {
    const b = Number.isFinite(before[i]) ? before[i]! : 0;
    const a = Number.isFinite(after[i]) ? after[i]! : 0;
    const delta = a - b;
    if (Math.abs(delta) < threshold) continue;
    const trait = TRAIT_NAMES[i] ?? `trait_${i}`;
    changes.push({
      index: i,
      trait,
      label: TRAIT_LABELS_ZH[trait] ?? trait,
      before: b,
      after: a,
      delta
    });
  }

  return changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

export function formatDelta(delta: number): string {
  const sign = delta >= 0 ? '+' : '-';
  return `${sign}${Math.abs(delta).toFixed(2)}`;
}

export function formatTraitDiffNotes(
  beforeInput: unknown,
  afterInput: unknown,
  extraNotes: readonly string[] = [],
  options: { maxNotes?: number; threshold?: number } = {}
): string[] {
  const maxNotes = options.maxNotes ?? 10;
  const changes = computeTraitChanges(beforeInput, afterInput, options.threshold ?? 0.004).slice(0, maxNotes);
  const formatted = changes.map((c) => `${c.label} ${formatDelta(c.delta)}`);
  const combined = [...extraNotes.filter((n) => typeof n === 'string' && n.trim().length > 0), ...formatted];
  return [...new Set(combined.map((s) => s.trim()))];
}

export function extractWorkerNotes(result: unknown): string[] {
  if (!result) return [];
  if (Array.isArray(result)) {
    if (result.every((item) => typeof item === 'string')) return result as string[];
    return [];
  }
  if (typeof result === 'object') {
    const obj = result as Record<string, unknown>;
    const notes: string[] = [];
    for (const key of ['notes', 'sideEffects', 'messages']) {
      const value = obj[key];
      if (Array.isArray(value)) {
        for (const v of value) if (typeof v === 'string') notes.push(v);
      }
    }
    if (typeof obj.summary === 'string' && obj.summary.trim()) notes.push(obj.summary);
    return [...new Set(notes)];
  }
  if (typeof result === 'string' && result.trim()) return [result];
  return [];
}
