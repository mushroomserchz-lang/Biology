import type { DockPanelId } from '../contracts';
import type { IconName } from '../icons/Icon';
import type { RarityLevel } from '@biology/shared';

export type ToolGroupId = 'geneLab' | 'morphology' | 'neural' | 'evolution' | 'worldLaw' | 'archive';

export interface PanelMeta {
  id: DockPanelId;
  titleZh: string;
  titleEn: string;
  shortZh: string;
  shortEn: string;
  descZh: string;
  descEn: string;
  icon: IconName;
  defaultDock: 'left' | 'right';
  group: ToolGroupId;
}

export const PANEL_META: Record<DockPanelId, PanelMeta> = {
  viewport: {
    id: 'viewport',
    titleZh: '深海立体生态视口',
    titleEn: 'Abyssal 3D Stage',
    shortZh: '3D 视口',
    shortEn: '3D Stage',
    descZh: '永久在线的三维生命群落舞台与相机观测提示',
    descEn: 'Always-on 3D ecosystem stage and camera guide',
    icon: 'globe',
    defaultDock: 'left',
    group: 'worldLaw'
  },
  organisms: {
    id: 'organisms',
    titleZh: '生物个体名录',
    titleEn: 'Organism Roster',
    shortZh: '生物列表',
    shortEn: 'Organisms',
    descZh: '检索、排序、选择、克隆与配对繁殖世界中所有个体',
    descEn: 'Search, sort, select, clone and breed organisms',
    icon: 'cell',
    defaultDock: 'left',
    group: 'morphology'
  },
  lineage: {
    id: 'lineage',
    titleZh: '谱系亲缘图谱',
    titleEn: 'Lineage Pedigree',
    shortZh: '亲缘谱系',
    shortEn: 'Lineage',
    descZh: '追踪亲代、子代与血缘谱系的遗传继承网络',
    descEn: 'Trace parents, offspring and pedigree inheritance',
    icon: 'tree',
    defaultDock: 'left',
    group: 'morphology'
  },
  geneSummary: {
    id: 'geneSummary',
    titleZh: '基因表达概览',
    titleEn: 'Gene Expression Summary',
    shortZh: '基因概览',
    shortEn: 'Gene Summary',
    descZh: '阅读染色体倍性、触发子、启动子强度与表达基因表',
    descEn: 'Chromosomes, triggers, promoter strength and gene table',
    icon: 'dna',
    defaultDock: 'left',
    group: 'geneLab'
  },
  baseEditor: {
    id: 'baseEditor',
    titleZh: '碱基编辑器',
    titleEn: 'Base Editor',
    shortZh: '碱基编辑',
    shortEn: 'Base Editor',
    descZh: '直接在真实染色体序列上改写、插入或删除 ATCG 碱基',
    descEn: 'Rewrite, insert or delete real ATCG bases on chromosomes',
    icon: 'edit',
    defaultDock: 'right',
    group: 'geneLab'
  },
  macroEditor: {
    id: 'macroEditor',
    titleZh: '宏观性状调节',
    titleEn: 'Macro Trait Tuning',
    shortZh: '宏观调节',
    shortEn: 'Macro Traits',
    descZh: '十类生理生态宏观性状的定向诱变与多效性观察',
    descEn: 'Directed macro trait mutagenesis and pleiotropic effects',
    icon: 'sliders',
    defaultDock: 'right',
    group: 'geneLab'
  },
  epigenetics: {
    id: 'epigenetics',
    titleZh: '表观遗传修饰',
    titleEn: 'Epigenetic Marks',
    shortZh: '表观修饰',
    shortEn: 'Epigenetics',
    descZh: '调整 DNA 甲基化与组蛋白激活标记及其跨代稳定性',
    descEn: 'Methylation and activation marks with transgenerational stability',
    icon: 'layers',
    defaultDock: 'right',
    group: 'geneLab'
  },
  brain: {
    id: 'brain',
    titleZh: '神经与强化学习',
    titleEn: 'Brain & Reinforcement',
    shortZh: '神经学习',
    shortEn: 'Brain Lab',
    descZh: '观察活体神经网络权重、训练奖赏信号与微调突触',
    descEn: 'Live neural network weights, reward training and synapse tuning',
    icon: 'brain',
    defaultDock: 'right',
    group: 'neural'
  },
  bodyBlueprint: {
    id: 'bodyBlueprint',
    titleZh: '形态蓝图切片',
    titleEn: 'Body Blueprint Slices',
    shortZh: '形态切片',
    shortEn: 'Body Slices',
    descZh: '三平面体细胞断层扫描、器官活性与癌变细胞簇监测',
    descEn: 'Three-plane cell tomography, organs and cancer clusters',
    icon: 'body',
    defaultDock: 'right',
    group: 'morphology'
  },
  incubator: {
    id: 'incubator',
    titleZh: '配子与胚胎孵育',
    titleEn: 'Gamete & Embryo Lab',
    shortZh: '孵育实验室',
    shortEn: 'Incubator',
    descZh: '配子库体外受精、人工配对与胚胎体外培养皿',
    descEn: 'In vitro fertilization, breeding pairs and embryo cultures',
    icon: 'flask',
    defaultDock: 'right',
    group: 'morphology'
  },
  gacha: {
    id: 'gacha',
    titleZh: '基因池孵化舱',
    titleEn: 'Gene Pool Incubator',
    shortZh: '基因抽卡',
    shortEn: 'Gene Gacha',
    descZh: '从七个基因池抽取真实 DNA 片段，解读血统隐性气运',
    descEn: 'Draw real DNA segments from seven pools with lineage luck',
    icon: 'gacha',
    defaultDock: 'left',
    group: 'geneLab'
  },
  cards: {
    id: 'cards',
    titleZh: '基因卡图鉴库',
    titleEn: 'Gene Card Library',
    shortZh: '基因卡库',
    shortEn: 'Gene Cards',
    descZh: '检索已收录蓝图、复制碱基序列、注入目标或上架市场',
    descEn: 'Browse blueprints, copy DNA, inject targets or list on market',
    icon: 'box',
    defaultDock: 'left',
    group: 'geneLab'
  },
  geneWorkshop: {
    id: 'geneWorkshop',
    titleZh: '基因回路工坊',
    titleEn: 'Gene Circuit Workshop',
    shortZh: '基因工坊',
    shortEn: 'Gene Workshop',
    descZh: '拖拽规则节点图编译真实编码序列或测试自定义物理公式',
    descEn: 'Visual DSL node graphs compiled into real coding DNA',
    icon: 'code',
    defaultDock: 'right',
    group: 'neural'
  },
  phylogeny: {
    id: 'phylogeny',
    titleZh: '系统发育树',
    titleEn: 'Phylogenetic Tree',
    shortZh: '发育树',
    shortEn: 'Phylogeny',
    descZh: '物种分化拓扑、灭绝支系与生殖隔离标记一览',
    descEn: 'Speciation topology, extinct clades and reproductive isolation',
    icon: 'tree',
    defaultDock: 'left',
    group: 'evolution'
  },
  codex: {
    id: 'codex',
    titleZh: '生命演化图鉴',
    titleEn: 'Evolution Codex',
    shortZh: '演化图鉴',
    shortEn: 'Codex',
    descZh: '地质里程碑编年史、物种百科与生态演化统计',
    descEn: 'Geological milestones, species encyclopedia and world stats',
    icon: 'book',
    defaultDock: 'left',
    group: 'evolution'
  },
  timeline: {
    id: 'timeline',
    titleZh: '时间分支与本地存档',
    titleEn: 'Timeline & Local Saves',
    shortZh: '时间分支',
    shortEn: 'Branches',
    descZh: '无限本地平行时间线、非破坏性回滚与云端快照槽位',
    descEn: 'Infinite local parallel timelines, safe rollback and cloud slots',
    icon: 'branch',
    defaultDock: 'left',
    group: 'evolution'
  },
  market: {
    id: 'market',
    titleZh: '普通区基因市场',
    titleEn: 'Normal Gene Market',
    shortZh: '基因市场',
    shortEn: 'Market',
    descZh: '仅限普通原生经济流通的蓝图交易、虚拟账本与每日补贴',
    descEn: 'Normal-only blueprint trading, virtual ledger and daily stipend',
    icon: 'market',
    defaultDock: 'left',
    group: 'archive'
  },
  leaderboard: {
    id: 'leaderboard',
    titleZh: '演化荣誉排行榜',
    titleEn: 'Evolution Leaderboard',
    shortZh: '排行榜',
    shortEn: 'Ranks',
    descZh: '五大类普通原生荣誉纪录与服务器异常复核状态',
    descEn: 'Five normal-zone honor categories and anomaly review status',
    icon: 'trophy',
    defaultDock: 'left',
    group: 'archive'
  },
  environment: {
    id: 'environment',
    titleZh: '海洋环境参数',
    titleEn: 'Environment Settings',
    shortZh: '环境法则',
    shortEn: 'Environment',
    descZh: '温度、光照、溶氧、养分、紫外与拉马克遗传比例调节',
    descEn: 'Temperature, light, oxygen, nutrients, UV and Lamarck ratio',
    icon: 'sun',
    defaultDock: 'right',
    group: 'worldLaw'
  },
  presets: {
    id: 'presets',
    titleZh: '生命蓝本预设库',
    titleEn: 'Organism Presets',
    shortZh: '生命预设',
    shortEn: 'Presets',
    descZh: '六种经典单细胞祖细胞与玩家自定义个体蓝本孵化',
    descEn: 'Six classic single-cell starters and custom organism presets',
    icon: 'spawn',
    defaultDock: 'right',
    group: 'morphology'
  },
  cloud: {
    id: 'cloud',
    titleZh: '云端账号与取件码',
    titleEn: 'Cloud & Retrieval Codes',
    shortZh: '云端同步',
    shortEn: 'Cloud Sync',
    descZh: 'GitHub 登录、云分支配额、加密取件码分享与游客升级',
    descEn: 'GitHub OAuth, cloud save slots, retrieval codes and guest upgrade',
    icon: 'cloud',
    defaultDock: 'left',
    group: 'archive'
  },
  biocode: {
    id: 'biocode',
    titleZh: '离线生物码工坊',
    titleEn: 'Offline Biocode Studio',
    shortZh: '生物码',
    shortEn: 'Biocode',
    descZh: '纯离线 CBOR 压缩与 AES-GCM 密码加密的个体、世界与全量备份',
    descEn: 'Offline compressed and AES-GCM encrypted portable life codes',
    icon: 'key',
    defaultDock: 'right',
    group: 'archive'
  },
  disasters: {
    id: 'disasters',
    titleZh: '生态灾变与沙盒',
    titleEn: 'Disasters & Sandbox',
    shortZh: '灾变沙盒',
    shortEn: 'Disasters',
    descZh: '七类生态选择压灾变实验与特殊隔离区上帝魔改工具',
    descEn: 'Seven ecological selection disasters and quarantined god tools',
    icon: 'skull',
    defaultDock: 'right',
    group: 'worldLaw'
  },
  help: {
    id: 'help',
    titleZh: '实验手册与设置',
    titleEn: 'Manual & Settings',
    shortZh: '帮助设置',
    shortEn: 'Help',
    descZh: '核心演化机制手册、快捷键改键、界面缩放与动效设置',
    descEn: 'Core loop manual, shortcut rebinding, scale and motion settings',
    icon: 'help',
    defaultDock: 'left',
    group: 'archive'
  }
};

export interface ToolGroupMeta {
  id: ToolGroupId;
  icon: IconName;
  panels: DockPanelId[];
}

export const TOOL_GROUPS: ToolGroupMeta[] = [
  { id: 'geneLab', icon: 'dna', panels: ['geneSummary', 'baseEditor', 'macroEditor', 'epigenetics', 'cards', 'gacha'] },
  { id: 'morphology', icon: 'body', panels: ['bodyBlueprint', 'organisms', 'lineage', 'incubator', 'presets'] },
  { id: 'neural', icon: 'brain', panels: ['brain', 'geneWorkshop'] },
  { id: 'evolution', icon: 'branch', panels: ['phylogeny', 'codex', 'timeline', 'gacha'] },
  { id: 'worldLaw', icon: 'globe', panels: ['environment', 'disasters', 'viewport'] },
  { id: 'archive', icon: 'cloud', panels: ['biocode', 'cloud', 'market', 'leaderboard', 'cards', 'help'] }
];

export const RARITY_COLORS: Record<RarityLevel, string> = {
  common: '#7dd3c8',
  adaptive: '#38bdf8',
  rare: '#a78bfa',
  epic: '#f59e0b',
  singularity: '#fb7185'
};

export function panelTitle(id: DockPanelId, locale: 'zh' | 'en'): string {
  const meta = PANEL_META[id];
  return locale === 'zh' ? meta.titleZh : meta.titleEn;
}

export function panelDesc(id: DockPanelId, locale: 'zh' | 'en'): string {
  const meta = PANEL_META[id];
  return locale === 'zh' ? meta.descZh : meta.descEn;
}

export function rarityText(rarity: RarityLevel, locale: 'zh' | 'en'): string {
  const map: Record<RarityLevel, [string, string]> = {
    common: ['常见变异', 'Common Variant'],
    adaptive: ['适应突变', 'Adaptive Mutation'],
    rare: ['稀有重组', 'Rare Recombination'],
    epic: ['史诗跃升', 'Epic Leap'],
    singularity: ['奇点突变', 'Singularity']
  };
  const pair = map[rarity] ?? map.common;
  return locale === 'zh' ? pair[0] : pair[1];
}
