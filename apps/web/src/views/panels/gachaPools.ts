import type { IconName } from '../../icons/Icon';

export interface GachaPoolInfo {
  id: string;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
  icon: IconName;
}

export const GACHA_POOL_LIST: GachaPoolInfo[] = [
  {
    id: 'standard',
    nameZh: '标准演化池',
    nameEn: 'Standard Evolution',
    descZh: '广谱生命蓝图池，涵盖代谢、运动、防御与环境感应的基础重组片段。',
    descEn: 'Broad blueprint pool spanning metabolism, motility, defense and sensing.',
    icon: 'gacha'
  },
  {
    id: 'metabolism',
    nameZh: '代谢光合池',
    nameEn: 'Metabolism Pool',
    descZh: '富集光合色素、化能合成、糖脂合成与高效呼吸链基因模块。',
    descEn: 'Enriched for photosynthesis, chemosynthesis and energy conversion genes.',
    icon: 'atom'
  },
  {
    id: 'morphology',
    nameZh: '形态结构池',
    nameEn: 'Morphology Pool',
    descZh: '富集细胞黏附、细胞外基质、结构蛋白、分裂控制与鞭毛运动片段。',
    descEn: 'Enriched for adhesion, extracellular matrix, division and flagellar genes.',
    icon: 'body'
  },
  {
    id: 'neural',
    nameZh: '神经感知池',
    nameEn: 'Neural Pool',
    descZh: '富集感光、化感、触觉、学习可塑性、记忆与求偶信号通路。',
    descEn: 'Enriched for sensing, synaptic plasticity, memory and signaling modules.',
    icon: 'brain'
  },
  {
    id: 'symbiosis',
    nameZh: '共生免疫池',
    nameEn: 'Symbiosis Pool',
    descZh: '富集内共生摄取、水平基因转移、抗原多样性、抗病毒与免疫记忆基因。',
    descEn: 'Enriched for endosymbiosis, horizontal transfer, immunity and cooperation.',
    icon: 'shield'
  },
  {
    id: 'extreme',
    nameZh: '极端耐受池',
    nameEn: 'Extremophile Pool',
    descZh: '富集耐热、耐冷、抗紫外辐射、耐盐、酸碱平衡与解毒抗毒模块。',
    descEn: 'Enriched for heat, cold, radiation, salinity and toxin tolerance cassettes.',
    icon: 'sun'
  },
  {
    id: 'targeted',
    nameZh: '定向性状池',
    nameEn: 'Targeted Pool',
    descZh: '消耗稀有定向货币并锁定目标性状方向，不受普通演化能量限制。',
    descEn: 'Spends rare currency to steer draws toward a chosen trait direction.',
    icon: 'target'
  }
];

export const POOL_DRAW_COST = {
  standardEnergySingle: 100,
  standardEnergyTen: 950,
  rareCurrencySingle: 4,
  rareCurrencyTen: 35
};
