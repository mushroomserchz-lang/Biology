import {
  createBuiltinGeneLibrary,
  createBlueprintFromInstructions,
  generateMutantGeneCard
} from '@biology/genetics';
import { GENE_OPCODES, type GeneInstruction } from '@biology/shared';
import type {
  GeneCardBlueprint,
  GeneCardCatalogEntry,
  RarityLevel,
  RandomSource,
  WorldState
} from '@biology/shared';
import { clamp } from './utils';
import { generateLuckHint } from './species';
import type { GachaDrawResult } from './types';

export const GACHA_POOLS = ['standard', 'metabolism', 'morphology', 'neural', 'symbiosis', 'extreme', 'targeted'] as const;

const POOL_KEYWORDS: Record<string, string[]> = {
  metabolism: ['metabolism', 'photosynthesis', 'chemosynthesis', 'sugar', 'lipid', 'oxygen', 'anaerobic', 'storage', '消化', '代谢', '光合', '化能', '能量'],
  morphology: ['adhesion', 'growth', 'division', 'structural', 'extracellular', 'armor', 'motility', 'hydrodynamic', '形态', '黏附', '分裂', '鞭毛', '结构', '生长'],
  neural: ['learn', 'plasticity', 'memory', 'sens', 'light', 'touch', 'chemo', 'communicat', 'fear', 'hunger', 'courtship', '神经', '学习', '感知', '趋光', '记忆'],
  symbiosis: ['symbiosis', 'hgt', 'immune', 'viral', 'antigen', 'endosymbiosis', 'cooperation', '共生', '免疫', '病毒', '水平转移', '合作'],
  extreme: ['tolerance', 'heat', 'cold', 'radiation', 'osmotic', 'salinity', 'phTolerance', 'toxin', 'antitoxin', 'detox', '耐受', '抗逆', '辐射', '盐', '温度', '毒']
};

function matchesKeywords(bp: GeneCardBlueprint, pool: string): boolean {
  if (pool === 'standard') return true;
  const keywords = POOL_KEYWORDS[pool];
  if (!keywords || keywords.length === 0) return true;
  const hay = `${bp.name} ${bp.description} ${bp.summary.tags.join(' ')} ${bp.summary.dominantTraits.join(' ')}`.toLowerCase();
  return keywords.some((k) => hay.includes(k.toLowerCase()));
}

function fallbackStarterBlueprints(originZone: 'normal' | 'special'): GeneCardBlueprint[] {
  const specs: Array<{ name: string; desc: string; rarity: RarityLevel; instructions: GeneInstruction[] }> = [
    { name: '叶绿光反应模块', desc: '增强捕光色素与光反应电子传递链，提升光合产能量。', rarity: 'common', instructions: [{ opcode: GENE_OPCODES.PHOTOSYNTHESIZE, target: 0, operand: 48 }, { opcode: GENE_OPCODES.ADD_TRAIT, target: 12, operand: 35 }] },
    { name: '鞭毛摆动基序', desc: '驱动鞭毛基体装配与摆动，显著提高游动推进力。', rarity: 'common', instructions: [{ opcode: GENE_OPCODES.FLAGELLA_FORCE, target: 0, operand: 42 }, { opcode: GENE_OPCODES.ADD_TRAIT, target: 6, operand: 32 }] },
    { name: '糖萼黏附连接', desc: '促进细胞表面黏附分子与细胞外基质分泌，利于多细胞聚集。', rarity: 'common', instructions: [{ opcode: GENE_OPCODES.ADHERE, target: 0, operand: 50 }, { opcode: GENE_OPCODES.ADD_TRAIT, target: 3, operand: 38 }] },
    { name: '溶菌吞噬消化酶', desc: '分泌消化酶分解有机碎屑，提高异养吸收效率。', rarity: 'adaptive', instructions: [{ opcode: GENE_OPCODES.DIGEST, target: 0, operand: 44 }, { opcode: GENE_OPCODES.METABOLIZE, target: 0, operand: 36 }] },
    { name: '细胞骨架加固束', desc: '增强微管与结构蛋白表达，提高甲壳和机械强度。', rarity: 'common', instructions: [{ opcode: GENE_OPCODES.MEMBRANE_RIGIDITY, target: 0, operand: 40 }, { opcode: GENE_OPCODES.ARMOR, target: 0, operand: 32 }] },
    { name: '光感受视蛋白簇', desc: '编码新型感光蛋白与信号转导级联，增强趋光性。', rarity: 'adaptive', instructions: [{ opcode: GENE_OPCODES.SENSE_LIGHT, target: 0, operand: 52 }, { opcode: GENE_OPCODES.ADD_TRAIT, target: 24, operand: 40 }] },
    { name: '免疫抗菌肽盒', desc: '提升抗菌肽合成与病毒识别能力，降低感染风险。', rarity: 'adaptive', instructions: [{ opcode: GENE_OPCODES.VIRAL_RESISTANCE, target: 0, operand: 45 }, { opcode: GENE_OPCODES.IMMUNE_MEMORY, target: 0, operand: 35 }] },
    { name: '抗氧化解毒回路', desc: '催化活性氧与代谢毒素清除，提高恶劣环境存活率。', rarity: 'common', instructions: [{ opcode: GENE_OPCODES.DETOX, target: 0, operand: 45 }, { opcode: GENE_OPCODES.ANTITOXIN, target: 0, operand: 35 }] },
    { name: '突触可塑性因子', desc: '上调神经可塑性与学习速率调控通路。', rarity: 'rare', instructions: [{ opcode: GENE_OPCODES.PLASTICITY, target: 0, operand: 55 }, { opcode: GENE_OPCODES.LEARN_RATE, target: 0, operand: 45 }] },
    { name: '蓝绿荧光素酶匣', desc: '合成发光蛋白与荧光素底物，发出幽蓝生物荧光。', rarity: 'rare', instructions: [{ opcode: GENE_OPCODES.BIOLUMINESCENCE, target: 0, operand: 60 }, { opcode: GENE_OPCODES.PIGMENT, target: 0, operand: 30 }] }
  ];
  return specs.map((s, i) => {
    const bp = createBlueprintFromInstructions({
      name: s.name,
      description: s.desc,
      instructions: s.instructions,
      rarity: s.rarity,
      origin: 'natural',
      originZone
    });
    bp.id = `starter_fallback_${i + 1}`;
    return bp;
  });
}

export function createInitialGeneCatalog(rng: RandomSource, originZone: 'normal' | 'special'): Record<string, GeneCardCatalogEntry> {
  void rng;
  let library: GeneCardBlueprint[] = [];
  try {
    library = createBuiltinGeneLibrary() ?? [];
  } catch {
    library = [];
  }
  const starterExtras = fallbackStarterBlueprints(originZone);
  const combined = library.length >= 8 ? [...library] : [...starterExtras];
  for (const extra of starterExtras) {
    if (combined.length >= 10) break;
    if (!combined.some((b) => b.name === extra.name)) combined.push(extra);
  }

  const catalog: Record<string, GeneCardCatalogEntry> = {};
  const starterCount = Math.min(combined.length, Math.max(8, Math.min(10, combined.length)));
  for (let i = 0; i < combined.length; i += 1) {
    const bp = combined[i]!;
    const isStarter = i < starterCount;
    catalog[bp.id] = {
      blueprint: bp,
      unlocked: isStarter,
      timesInjected: 0,
      source: isStarter ? 'starter' : 'natural'
    };
  }
  return catalog;
}

function rarityIndex(r: RarityLevel): number {
  switch (r) {
    case 'common': return 0;
    case 'adaptive': return 1;
    case 'rare': return 2;
    case 'epic': return 3;
    case 'singularity': return 4;
    default: return 0;
  }
}

const RARITIES: RarityLevel[] = ['common', 'adaptive', 'rare', 'epic', 'singularity'];

function rollRarity(rng: RandomSource, luck: number, targeted: boolean, diversityBonus: number): RarityLevel {
  const l = clamp(luck, 0, 1);
  const weights = targeted
    ? [0, 0, 0.56, 0.32, 0.12]
    : [0.50, 0.30, 0.14, 0.05, 0.01];
  const luckCurve = 0.55 + 1.45 * l + diversityBonus;
  const adjusted = weights.map((w, idx) => w * Math.pow(luckCurve, idx * 0.85));
  const total = adjusted.reduce((a, b) => a + b, 0);
  let roll = rng.next() * total;
  for (let i = 0; i < RARITIES.length; i += 1) {
    roll -= adjusted[i]!;
    if (roll <= 0) return RARITIES[i]!;
  }
  return targeted ? 'rare' : 'common';
}

function boostForRarity(rarity: RarityLevel): number {
  return [0, 0.45, 1.2, 2.3, 4.2][rarityIndex(rarity)] ?? 0;
}

function pruneCatalogIfLarge(catalog: Record<string, GeneCardCatalogEntry>): void {
  const keys = Object.keys(catalog);
  if (keys.length <= 900) return;
  let removed = 0;
  for (const k of keys) {
    if (removed >= 120) break;
    const entry = catalog[k];
    if (entry && entry.source === 'gacha') {
      delete catalog[k];
      removed += 1;
    }
  }
}

export function executeGachaDraw(
  world: WorldState,
  options: { count: 1 | 10; pool: string; useRareCurrency?: boolean; targetedKind?: string },
  rng: RandomSource,
  luckBias: number
): GachaDrawResult[] {
  const count: 1 | 10 = options.count === 10 ? 10 : 1;
  const pool = options.pool || 'standard';
  const targeted = Boolean(options.useRareCurrency) || pool === 'targeted';
  const isSpecial = world.settings.zoneMeta.zone === 'special';

  const cost = targeted ? (count === 10 ? 35 : 4) : (count === 10 ? 950 : 100);
  if (!isSpecial) {
    if (targeted) {
      if (world.resources.targetedCurrency < cost) return [];
      world.resources.targetedCurrency = Math.max(0, world.resources.targetedCurrency - cost);
    } else {
      if (world.resources.evolutionEnergy < cost) return [];
      world.resources.evolutionEnergy = Math.max(0, world.resources.evolutionEnergy - cost);
    }
  }
  world.resources.totalDraws += count;

  const allEntries = Object.values(world.geneCatalog);
  const poolCandidates = allEntries.filter((e) => matchesKeywords(e.blueprint, pool));
  const basePool = poolCandidates.length >= 3 ? poolCandidates : allEntries;

  const activeSpeciesCount = Object.values(world.species).filter((s) => s.extantCount > 0).length;
  const diversityBonus = Math.min(0.35, activeSpeciesCount * 0.012);
  const results: GachaDrawResult[] = [];

  const targetKind = options.targetedKind && options.targetedKind !== 'standard' ? options.targetedKind.toLowerCase() : null;

  for (let i = 0; i < count; i += 1) {
    const rarity = rollRarity(rng, luckBias, targeted, diversityBonus);
    let candidates = basePool;
    if (targetKind) {
      const filtered = basePool.filter((e) => {
        const hay = `${e.blueprint.name} ${e.blueprint.summary.tags.join(' ')} ${e.blueprint.summary.dominantTraits.join(' ')}`.toLowerCase();
        return hay.includes(targetKind);
      });
      if (filtered.length > 0) candidates = filtered;
    }
    const preferredRarity = candidates.filter((e) => rarityIndex(e.blueprint.rarity) >= Math.max(0, rarityIndex(rarity) - 1));
    const pickFrom = preferredRarity.length >= 3 ? preferredRarity : candidates;
    if (pickFrom.length === 0) continue;

    const archetypeEntry = rng.pick(pickFrom);
    const archetype = archetypeEntry.blueprint;
    const isVariant = rng.next() < 0.8;

    if (isVariant) {
      let card: GeneCardBlueprint;
      try {
        card = generateMutantGeneCard(archetype, rng, boostForRarity(rarity) + luckBias * 0.4);
      } catch {
        card = { ...archetype, id: `gacha_var_${world.tick}_${i}_${world.resources.totalDraws}` };
      }
      card.rarity = targeted && rarityIndex(rarity) < 2 ? (rng.next() < 0.7 ? 'rare' : 'epic') : rarity;
      if (targeted && rarityIndex(card.rarity) < 2) card.rarity = 'rare';
      card.origin = 'gacha';
      card.originZone = world.settings.zoneMeta.zone;
      card.createdAt = new Date((world.tick * 1000) + i).toISOString();
      if (world.geneCatalog[card.id]) {
        card.id = `${card.id}_u${world.resources.totalDraws}_${i}`;
      }
      world.geneCatalog[card.id] = {
        blueprint: card,
        unlocked: true,
        timesInjected: 0,
        source: 'gacha'
      };
      pruneCatalogIfLarge(world.geneCatalog);
      results.push({ rarity: card.rarity, blueprint: card, isNewUnlock: true });
    } else {
      // Rediscover a known archetype from catalog (may unlock a still-locked natural blueprint).
      const poolForRediscovery = candidates.length > 0 ? candidates : allEntries;
      const entry = rng.pick(poolForRediscovery);
      const alreadyUnlocked = entry.unlocked;
      entry.unlocked = true;
      if (entry.source === 'natural') entry.source = 'gacha';
      let awardedRarity = entry.blueprint.rarity;
      if (targeted && rarityIndex(awardedRarity) < 2) {
        // Targeted pulls upgrade rediscovered lower-tier blueprints into fresh rare variants.
        try {
          const upgraded = generateMutantGeneCard(entry.blueprint, rng, boostForRarity('rare'));
          upgraded.rarity = rarityIndex(upgraded.rarity) >= 2 ? upgraded.rarity : 'rare';
          upgraded.origin = 'gacha';
          upgraded.originZone = world.settings.zoneMeta.zone;
          upgraded.createdAt = new Date(world.tick * 1000 + i).toISOString();
          if (world.geneCatalog[upgraded.id]) upgraded.id = `${upgraded.id}_t${world.resources.totalDraws}_${i}`;
          world.geneCatalog[upgraded.id] = { blueprint: upgraded, unlocked: true, timesInjected: 0, source: 'gacha' };
          pruneCatalogIfLarge(world.geneCatalog);
          results.push({ rarity: upgraded.rarity, blueprint: upgraded, isNewUnlock: true });
          continue;
        } catch {
          awardedRarity = entry.blueprint.rarity;
        }
      }
      if (alreadyUnlocked && !isSpecial) {
        world.resources.evolutionEnergy = Math.min(1e7, world.resources.evolutionEnergy + 20);
      }
      results.push({ rarity: awardedRarity, blueprint: entry.blueprint, isNewUnlock: !alreadyUnlocked });
    }
  }

  world.resources.lastLuckHint = generateLuckHint(rng);
  return results;
}
