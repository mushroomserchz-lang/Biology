import type { EnvironmentSettings } from '@biology/shared';

export interface StarterPresetMeta {
  id: string;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
  tags: string[];
  recommendedTemplate: string;
}

export const STARTER_PRESETS: StarterPresetMeta[] = [
  {
    id: 'archaea-extremophile',
    nameZh: '极端环境古菌',
    nameEn: 'Archaea Extremophile',
    descZh: '单倍体嗜热耐盐古菌，具备强膜脂稳定与 DNA 修复系统，在热液喷口与极端盐湖最具优势。',
    descEn: 'Haploid extremophilic archaeon with robust membranes and DNA repair for heat and salt stress.',
    tags: ['嗜极', '单倍体', '抗逆修复'],
    recommendedTemplate: 'hydrothermal-vent'
  },
  {
    id: 'bacteria-rapid',
    nameZh: '快速分裂细菌',
    nameEn: 'Bacteria Rapid Divider',
    descZh: '高代谢通量与快速二分裂的单倍体细菌，鞭毛运动活跃，擅长水平基因转移。',
    descEn: 'Fast-growing haploid bacterium with rapid fission, flagella and horizontal gene transfer.',
    tags: ['快速分裂', '鞭毛', 'HGT'],
    recommendedTemplate: 'open-ocean'
  },
  {
    id: 'eukaryote-generalist',
    nameZh: '真核泛化祖细胞',
    nameEn: 'Eukaryote Generalist',
    descZh: '具内膜系统与均衡代谢网络的二倍体泛化真核单细胞，最适合定向编辑与观察复杂演化。',
    descEn: 'Balanced diploid eukaryotic generalist ideal for directed editing and complex evolution.',
    tags: ['真核', '均衡', '新手推荐'],
    recommendedTemplate: 'sunlit-reef'
  },
  {
    id: 'cyanobacteria-photon',
    nameZh: '光合蓝细菌',
    nameEn: 'Cyanobacteria Photon',
    descZh: '携带完整捕光色素与产氧光合基因盒的自养蓝菌，在透光浅海迅速建立初级生产力。',
    descEn: 'Photosynthetic oxygenic cyanobacterium thriving in sunlit waters and driving oxygenation.',
    tags: ['光合作用', '产氧', '自养'],
    recommendedTemplate: 'sunlit-reef'
  },
  {
    id: 'protozoa-predator',
    nameZh: '游动掠食原生体',
    nameEn: 'Protozoa Predator',
    descZh: '高表达鞭毛推进与化学感受器的掠食性原生动物，主动追踪猎物与营养梯度。',
    descEn: 'Motile predatory protozoan with flagellar propulsion and chemosensory hunting.',
    tags: ['掠食', '主动游动', '感官'],
    recommendedTemplate: 'open-ocean'
  },
  {
    id: 'colonial-progenitor',
    nameZh: '黏附群居原始细胞',
    nameEn: 'Colonial Progenitor',
    descZh: '高表达细胞黏附分子、间隙连接与细胞外基质的群居祖细胞，是多细胞起源的最佳候选者。',
    descEn: 'Adhesion-rich colonial progenitor primed for multicellular transition.',
    tags: ['高黏附', '多细胞候选', '群体'],
    recommendedTemplate: 'sunlit-reef'
  }
];

export interface WorldTemplateMeta {
  id: string;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
  recommendedPresets: string[];
  environment: Partial<EnvironmentSettings>;
}

export const WORLD_TEMPLATES: WorldTemplateMeta[] = [
  {
    id: 'hydrothermal-vent',
    nameZh: '热液喷口',
    nameEn: 'Hydrothermal Vent',
    descZh: '深海黑烟囱喷口周边，高热、富硫化物与化学能、极度缺氧且几乎无光。',
    descEn: 'Deep sea black smokers rich in sulfide energy, heat and anoxia, almost lightless.',
    recommendedPresets: ['archaea-extremophile', 'eukaryote-generalist'],
    environment: {
      temperatureBase: 76, lightLevel: 0.04, oxygenLevel: 0.16, nutrientRichness: 0.95, toxinBackground: 0.1,
      uvIntensity: 0, radiationLevel: 0.08, flowStrength: 0.55, mutationMultiplier: 1.2, divisionEnergyCost: 55,
      carryingCapacityScale: 1.1, dayLengthSeconds: 120, disasterFrequency: 0.35
    }
  },
  {
    id: 'sunlit-reef',
    nameZh: '透光浅海',
    nameEn: 'Sunlit Reef',
    descZh: '阳光充沛的温暖浅海礁盘，光能、氧气与养分充足，利于光合与复杂神经系统演化。',
    descEn: 'Warm sunlit shallow reef with abundant light and oxygen for photosynthesis and sensory evolution.',
    recommendedPresets: ['eukaryote-generalist', 'cyanobacteria-photon', 'colonial-progenitor'],
    environment: {
      temperatureBase: 26, lightLevel: 0.94, oxygenLevel: 0.88, nutrientRichness: 0.68, toxinBackground: 0.015,
      uvIntensity: 0.24, radiationLevel: 0.02, flowStrength: 0.3, mutationMultiplier: 1, divisionEnergyCost: 50,
      carryingCapacityScale: 1.35, dayLengthSeconds: 90, disasterFrequency: 0.2
    }
  },
  {
    id: 'hypersaline-pool',
    nameZh: '极端盐湖',
    nameEn: 'Hypersaline Pool',
    descZh: '高盐、强蒸发、温度波动剧烈的封闭盐湖盆地，筛选渗透压调节与耐盐膜结构。',
    descEn: 'Hypersaline evaporative basin selecting for osmotic balance and resilient membranes.',
    recommendedPresets: ['archaea-extremophile'],
    environment: {
      temperatureBase: 35, lightLevel: 0.78, oxygenLevel: 0.42, nutrientRichness: 0.5, toxinBackground: 0.2,
      uvIntensity: 0.42, radiationLevel: 0.03, flowStrength: 0.12, mutationMultiplier: 1.45, divisionEnergyCost: 62,
      carryingCapacityScale: 0.8, dayLengthSeconds: 110, disasterFrequency: 0.4
    }
  },
  {
    id: 'primordial-soup',
    nameZh: '原始热汤',
    nameEn: 'Primordial Soup',
    descZh: '缺氧、温热、富有机分子的太古宙原始海洋，紫外强烈、突变活跃，生命起源熔炉。',
    descEn: 'Anoxic warm Archean ocean rich in organics with strong UV and high mutation flux.',
    recommendedPresets: ['bacteria-rapid', 'archaea-extremophile', 'eukaryote-generalist'],
    environment: {
      temperatureBase: 45, lightLevel: 0.36, oxygenLevel: 0.06, nutrientRichness: 0.92, toxinBackground: 0.05,
      uvIntensity: 0.5, radiationLevel: 0.12, flowStrength: 0.4, mutationMultiplier: 1.85, divisionEnergyCost: 42,
      carryingCapacityScale: 1.4, dayLengthSeconds: 75, disasterFrequency: 0.35
    }
  },
  {
    id: 'open-ocean',
    nameZh: '开阔大洋',
    nameEn: 'Open Ocean',
    descZh: '广阔相对稳定的大洋水体，营养盐斑块分布，驱动迁徙、主动捕食与感官演化。',
    descEn: 'Expansive open ocean with patchy nutrients driving migration, predation and sensing.',
    recommendedPresets: ['bacteria-rapid', 'protozoa-predator', 'eukaryote-generalist'],
    environment: {
      temperatureBase: 19, lightLevel: 0.65, oxygenLevel: 0.8, nutrientRichness: 0.44, toxinBackground: 0.01,
      uvIntensity: 0.28, radiationLevel: 0.02, flowStrength: 0.62, mutationMultiplier: 1, divisionEnergyCost: 52,
      carryingCapacityScale: 1.2, dayLengthSeconds: 100, disasterFrequency: 0.25
    }
  }
];
