import { createStarterGenome, expressGenome, listStarterGenomePresets } from '@biology/genetics';
import type {
  ExpressionEnvironment,
  GenomeExpression,
  Organism,
  OrganismPreset,
  RandomSource
} from '@biology/shared';
import { createCryptoRandom } from '@biology/shared';
import { createBrain } from './brain';
import { computeMaxEnergy, createInitialBody } from './morphology';
import { t as unitTrait } from './utils';

const PRESET_TEXTS: Array<{ match: RegExp; cnName: string; desc: string; notes: string }> = [
  {
    match: /generalist|eukaryote|真核|通用/i,
    cnName: '真核泛化祖细胞',
    desc: '具有典型真核内膜系统与基础代谢网络的泛化单细胞，性状均衡，适合作为定向演化与基因编辑的起点。',
    notes: '均衡的代谢、修复与复制保真度使其在透光浅海、原始热汤及开阔大洋中均具生存能力。'
  },
  {
    match: /photo|cyano|光合|蓝/i,
    cnName: '原始光合蓝菌',
    desc: '携带完整光合色素与光反应基因盒的自养单细胞，能利用光照将无机碳固定为有机物并释放氧气。',
    notes: '在光照充足的水表层能量盈余显著；吞噬它的异养生物可能演化出叶绿体内共生。'
  },
  {
    match: /chemo|vent|sulf|化能|热液/i,
    cnName: '热液化能古菌',
    desc: '依赖硫化物与化学梯度合成有机物，耐热且耐低氧，无需阳光即可在深海热液喷口繁衍。',
    notes: '化能合成性状突出，在热液喷口与原始缺氧环境中比光合谱系更具优势。'
  },
  {
    match: /motile|flagel|predat|鞭毛|游|掠食/i,
    cnName: '鞭毛游动掠食体',
    desc: '具有高表达鞭毛马达与化学感受器，能主动追踪食物浓度梯度并快速游动捕猎。',
    notes: '鞭毛推进力强、转向灵活，但运动耗能较高，需要持续摄食维持高代谢。'
  },
  {
    match: /colony|adhes|cooperat|黏附|群居|团/i,
    cnName: '黏附群居前体细胞',
    desc: '高表达细胞黏附分子、间隙连接与细胞外基质蛋白，子代分裂后倾向保留在母细胞簇内。',
    notes: '天然的多细胞起源候选者：在适当突变或分化基因注入后易形成稳定三维细胞团。'
  },
  {
    match: /extreme|halo|thermo|extremo|嗜极|极端|盐/i,
    cnName: '极端环境耐受体',
    desc: '膜脂组成与热休克蛋白高度特化，兼具耐盐、耐热与抗辐射修复能力。',
    notes: '适合极端盐湖与高紫外环境，正常环境中生长速率略慢但突变抗性极佳。'
  },
  {
    match: /neuro|neural|sense|神经|感知/i,
    cnName: '高可塑感知细胞',
    desc: '感光、化感与膜电位调控通路高度发达，拥有更高的突触可塑性与学习速率。',
    notes: '适合观察赫布学习与强化学习行为演化，神经复杂度里程碑进展更快。'
  }
];

export function describeStarterPreset(id: string, name: string, tags: string[]): { cnName: string; description: string; notes: string } {
  const hay = `${id} ${name} ${tags.join(' ')}`;
  for (const item of PRESET_TEXTS) {
    if (item.match.test(hay)) return { cnName: item.cnName, description: item.desc, notes: item.notes };
  }
  return {
    cnName: name || '原始单细胞',
    description: `${name || '原始单细胞'}是天然存在的单细胞生命蓝图，编码特定代谢、膜运输与应激调控基因组合，可通过环境选择与基因干预持续演化。`,
    notes: `标签：${tags.length > 0 ? tags.join('、') : '单细胞、自然演化'}。所有性状均来自真实基因组表达，而非硬编码数值。`
  };
}

export function makePresetEnvironment(): Partial<ExpressionEnvironment> {
  return {
    nutrientLevel: 0.65,
    lightLevel: 0.6,
    temperature: 28,
    toxinLevel: 0.05,
    crowdDensity: 0.1,
    damageLevel: 0
  };
}

export function buildStandaloneOrganismFromGenome(
  genome: Organism['genome'],
  expression: GenomeExpression,
  ids: { next(prefix: string): string },
  rng: RandomSource,
  options: {
    speciesId: string;
    name: string;
    x: number;
    y: number;
    lineageId?: string;
    divisionEnergyCost?: number
  }
): Organism {
  const body = createInitialBody(expression, ids, 1);
  const maxEnergy = computeMaxEnergy(expression, body, options.divisionEnergyCost ?? 50);
  const brain = createBrain(expression, 'hebbian', rng);
  const luck = rng.next();
  return {
    id: ids.next('org'),
    name: options.name,
    speciesId: options.speciesId,
    lineageId: options.lineageId ?? genome.lineageId,
    parentIds: [],
    generationIndex: 0,
    ageSeconds: 0,
    lifespanSeconds: 140 + 120 * unitTrait(expression, 'longevity'),
    x: options.x,
    y: options.y,
    vx: 0,
    vy: 0,
    heading: rng.next() * Math.PI * 2,
    angularVelocity: 0,
    depthLayer: rng.next() * 0.4,
    energy: maxEnergy * 0.75,
    maxEnergy,
    health: 1,
    mutationLoad: 0,
    dnaRepairLevel: 0.8 + unitTrait(expression, 'repair') * 0.6,
    hiddenLuckTrait: luck,
    genome,
    expression,
    body,
    brain,
    gametes: [],
    pregnancy: null,
    immuneMemory: [],
    viralInfection: null,
    symbionts: [],
    epigeneticModulation: [],
    courtshipSignal: unitTrait(expression, 'courtshipDisplay') * 0.7 + unitTrait(expression, 'bioluminescence') * 0.3,
    alive: true,
    deathCause: null,
    lastActionLabel: '初始生命个体',
    lastSensoryVector: new Array<number>(16).fill(0)
  };
}

export function listStarterPresets(): OrganismPreset[] {
  const infos = listStarterGenomePresets();
  const rng = createCryptoRandom();
  const out: OrganismPreset[] = [];
  for (let i = 0; i < infos.length; i += 1) {
    const info = infos[i]!;
    const genome = createStarterGenome(info.id, rng);
    const expression = expressGenome(genome, makePresetEnvironment());
    const ids = { counter: 0, next(prefix: string) { this.counter += 1; return `preset_${i}_${prefix}_${this.counter}`; } };
    const meta = describeStarterPreset(info.id, info.name, info.tags);
    const organism = buildStandaloneOrganismFromGenome(genome, expression, ids, rng, {
      speciesId: `preset_species_${info.id}`,
      name: meta.cnName,
      x: 0,
      y: 0
    });
    const preset: OrganismPreset = {
      id: info.id,
      name: meta.cnName,
      description: meta.description,
      category: 'single-cell',
      organism,
      builtIn: true,
      createdAt: '2027-01-01T00:00:00.000Z'
    };
    (preset as OrganismPreset & { notes: string }).notes = meta.notes;
    out.push(preset);
  }
  return out;
}
