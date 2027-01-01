import {
  advanceEpigeneticGeneration,
  createGameteFromGenome,
  editBaseSequence,
  encodeGeneSegment,
  expressGenome,
  fertilizeGametes,
  findAndDecodeGenes,
  injectBlueprintIntoGenome,
  mutateGenome
} from '@biology/genetics';
import { cachedReproductiveIsolation } from './gene-cache';
import { GENE_OPCODES } from '@biology/shared';
import type {
  GameteSample,
  GeneCardBlueprint,
  Genome,
  MutationEvent,
  MutationOptions,
  Organism,
  RandomSource,
  VirusStrain,
  WorldState
} from '@biology/shared';
import { clamp, pickRandomChromosomeId, t as unitTrait } from './utils';
import { expressGenomeEnvFor } from './env-bridge';
import { symbiontChlBoost, recomputeMorphology } from './morphology';
import { grantMilestoneReward, hasMilestone } from './species';
import type { IdGeneratorLike } from './morphology';

export function mutationOptionsFor(world: WorldState, org: Organism, extraUv = 0): MutationOptions {
  const expr = org.expression;
  const mutRate = unitTrait(expr, 'mutationRate');
  const fidelity = unitTrait(expr, 'germlineFidelity');
  const repair = unitTrait(expr, 'repair') * org.dnaRepairLevel;
  const mult = clamp(world.settings.environment.mutationMultiplier, 0, 50);
  const baseRate = clamp(
    (0.00012 + mutRate * 0.00035 + (1 - fidelity) * 0.0001) * mult * (1 - clamp(repair * 0.25, 0, 0.4)),
    0.00004,
    0.01
  );
  return {
    baseRate,
    uvIntensity: clamp(world.settings.environment.uvIntensity * 0.22 + extraUv * 0.2, 0, 0.6),
    radiationLevel: clamp(world.settings.environment.radiationLevel * 0.5, 0, 0.4),
    chemicalMutagenLevel: clamp(world.settings.environment.toxinBackground * 0.15 + (org.viralInfection?.viralLoad ?? 0) * 0.1, 0, 0.3),
    viralLoad: org.viralInfection ? clamp(org.viralInfection.viralLoad * 0.25, 0, 0.6) : 0,
    generation: org.genome.generation + 1
  };
}

export function asexualOffspringGenome(parent: Organism, world: WorldState, rng: RandomSource): { genome: Genome; events: MutationEvent[] } {
  try {
    const result = mutateGenome(parent.genome, mutationOptionsFor(world, parent), rng);
    const genome = result.genome;
    genome.lineageId = parent.lineageId;
    genome.generation = Math.max(parent.genome.generation + 1, genome.generation || 0);
    if (genome.epigenetics.length > 0) {
      genome.epigenetics = advanceEpigeneticGeneration(genome).epigenetics;
    }
    return { genome, events: result.events };
  } catch {
    const copy = JSON.parse(JSON.stringify(parent.genome)) as Genome;
    copy.generation = parent.genome.generation + 1;
    if (copy.epigenetics.length > 0) copy.epigenetics = advanceEpigeneticGeneration(copy).epigenetics;
    return { genome: copy, events: [] };
  }
}

export function buildGameteSample(
  org: Organism,
  kind: 'sperm' | 'ovum',
  world: WorldState,
  rng: RandomSource,
  ids: IdGeneratorLike
): GameteSample {
  const recomb = clamp(0.15 + unitTrait(org.expression, 'crossoverRate') * 0.7, 0.05, 0.95);
  const { gameteGenome } = createGameteFromGenome(org.genome, kind, rng, recomb);
  gameteGenome.lineageId = org.lineageId;
  return {
    id: ids.next('gam'),
    genome: gameteGenome,
    sourceOrganismId: org.id,
    kind,
    createdAtSimSeconds: world.simTimeSeconds
  };
}

export interface FertilizationOutcome {
  genome: Genome | null;
  compatible: boolean;
  chromosomeMismatches: number;
  notes: string[];
}

export function fertilizeTwoGenomes(
  genomeA: Genome,
  genomeB: Genome,
  world: WorldState,
  rng: RandomSource,
  allowIncompatible = false
): FertilizationOutcome {
  let male = genomeA;
  let female = genomeB;
  try {
    const gA = createGameteFromGenome(genomeA, 'sperm', rng, 0.3);
    const gB = createGameteFromGenome(genomeB, 'ovum', rng, 0.3);
    male = gA.gameteGenome;
    female = gB.gameteGenome;
  } catch {
    // Fall back to raw genomes if gamete generation rejects extreme chromosome layouts.
  }
  return combineGameteGenomes(male, female, world, rng, allowIncompatible, genomeA.generation, genomeB.generation);
}

export function combineGameteGenomes(
  male: Genome,
  female: Genome,
  world: WorldState,
  rng: RandomSource,
  allowIncompatible = false,
  genA?: number,
  genB?: number
): FertilizationOutcome {
  const notes: string[] = [];
  const baseGenA = genA ?? male.generation;
  const baseGenB = genB ?? female.generation;

  let fertilized;
  try {
    fertilized = fertilizeGametes(male, female, rng);
  } catch (err) {
    return {
      genome: null,
      compatible: false,
      chromosomeMismatches: 1,
      notes: [`受精失败：${err instanceof Error ? err.message : '染色体配对异常'}`]
    };
  }

  const mismatches = fertilized.chromosomeMismatches;
  const compatible = Boolean(fertilized.compatible) && mismatches < 3;
  if (!compatible && !allowIncompatible) {
    notes.push(`合子染色体不兼容（不配对染色体数 ${mismatches}），胚胎未能形成`);
    return { genome: null, compatible: false, chromosomeMismatches: mismatches, notes };
  }
  if (mismatches > 0) {
    notes.push(`存在 ${mismatches} 处同源染色体差异，后代携带额外变异负荷`);
  }

  let genome = fertilized.genome;
  genome = advanceEpigeneticGeneration(genome);
  if (world.settings.zoneMeta.zone === 'normal') {
    try {
      const mut = mutateGenome(genome, {
        baseRate: 0.0004 * world.settings.environment.mutationMultiplier,
        uvIntensity: 0,
        radiationLevel: 0,
        chemicalMutagenLevel: 0,
        viralLoad: 0,
        generation: Math.max(baseGenA, baseGenB) + 1
      }, rng);
      genome = mut.genome;
      if (mut.events.length > 0) notes.push(`合子期发生 ${mut.events.length} 处新生突变`);
    } catch {
      // Keep fertilized genome if mutator cannot process rare structural combinations.
    }
  } else {
    genome.generation = Math.max(baseGenA, baseGenB) + 1;
  }
  return { genome, compatible: true, chromosomeMismatches: mismatches, notes };
}

export function checkMateCompatibility(genomeA: Genome, genomeB: Genome): { compatible: boolean; distance: number; score: number } {
  const r = cachedReproductiveIsolation(genomeA, genomeB);
  return {
    compatible: !r.reproductivelyIsolated && r.compatibilityScore > 0.2,
    distance: Number.isFinite(r.distance) ? r.distance : 0,
    score: Number.isFinite(r.compatibilityScore) ? r.compatibilityScore : 0.5
  };
}

export function inheritHiddenLuck(a: number, b?: number, rng?: RandomSource): number {
  const mean = b === undefined ? a : (a + b) * 0.5;
  const jitter = rng ? rng.gaussian() * 0.045 : 0;
  return clamp(mean + jitter, 0.02, 0.98);
}

export function infectOrganismWithVirus(
  world: WorldState,
  organism: Organism,
  strain: VirusStrain,
  rng: RandomSource,
  force = false
): boolean {
  const expr = organism.expression;
  const res = unitTrait(expr, 'viralResistance') * 0.65 + unitTrait(expr, 'immuneStrength') * 0.35;
  const hasMemory = organism.immuneMemory.includes(strain.id);
  const defense = clamp(res + (hasMemory ? 0.45 : 0), 0, 0.97);
  if (!force && rng.next() < defense) {
    if (!hasMemory && rng.next() < 0.3) organism.immuneMemory.push(strain.id);
    return false;
  }
  organism.viralInfection = {
    virusId: strain.id,
    viralLoad: clamp(0.15 + strain.infectivity * 0.25, 0.1, 0.5),
    insertedSequence: ''
  };
  organism.lastActionLabel = `感染病毒 ${strain.name}`;
  return true;
}

export function integrateVirusIntoGenome(
  world: WorldState,
  organism: Organism,
  strain: VirusStrain,
  rng: RandomSource,
  ids: IdGeneratorLike
): string[] {
  void ids;
  if (organism.genome.chromosomes.length === 0) return [];
  const rawSeq = strain.sequence && strain.sequence.length >= 12
    ? strain.sequence
    : 'ATGGCATTCGGAATGCGTACGTAGCTTGGCAA';
  const fragment = rawSeq.slice(0, Math.min(90, rawSeq.length)).replace(/[^ATCG]/g, 'A');
  const chrId = pickRandomChromosomeId(organism.genome, rng);
  const targetChr = organism.genome.chromosomes.find((c) => c.id === chrId);
  const homLen = targetChr?.homologs[0]?.length ?? 120;
  const disruptMode = homLen > 200 && rng.next() < 0.5;
  try {
    const edit = disruptMode
      ? {
          type: 'insert' as const,
          chromosomeId: chrId,
          position: rng.int(0, Math.max(0, homLen - 1)),
          value: fragment.slice(0, 45)
        }
      : {
          type: 'append-cassette' as const,
          chromosomeId: chrId,
          segment: encodeGeneSegment({
            instructions: [
              { opcode: GENE_OPCODES.VIRAL_RESISTANCE, target: 0, operand: 0.2 },
              { opcode: GENE_OPCODES.TOXIN, target: 0, operand: 0.35 }
            ],
            promoterStrength: 0.4,
            trigger: 'constitutive'
          })
        };
    const result = editBaseSequence(organism.genome, edit);
    organism.genome = result.genome;
    organism.genome.lineageId = organism.lineageId;
    if (organism.viralInfection && organism.viralInfection.virusId === strain.id) {
      organism.viralInfection.insertedSequence = edit.type === 'append-cassette' ? edit.segment : (edit.value ?? fragment);
    }
    organism.expression = expressGenome(organism.genome, expressGenomeEnvFor(world, organism, 0));
    recomputeMorphology(organism.body, organism.expression, symbiontChlBoost(organism));
    organism.mutationLoad = clamp(organism.mutationLoad + 0.06, 0, 1);
    world.stats.mutations += Math.max(1, result.events.length);
    organism.lastActionLabel = `病毒 ${strain.name} 的核酸片段整合入基因组（${fragment.length} bp）`;
    return [...result.notes, `病毒整合：${fragment.length} bp 片段插入染色体 ${chrId}`];
  } catch (err) {
    return [`病毒整合失败：${err instanceof Error ? err.message : '未知原因'}`];
  }
}

export function transferHorizontalGene(
  world: WorldState,
  donor: Organism,
  recipient: Organism,
  rng: RandomSource
): string[] {
  if (donor.genome.chromosomes.length === 0 || recipient.genome.chromosomes.length === 0) return [];
  const donorChr = rng.pick(donor.genome.chromosomes);
  const sourceHomolog = donorChr.homologs[rng.int(0, Math.max(0, donorChr.homologs.length - 1))] ?? donorChr.homologs[0] ?? '';
  if (sourceHomolog.length < 12) return [];
  // Prefer copying a complete functional gene cassette (promoter + coding + terminator) from the donor.
  const donorGenes = findAndDecodeGenes(sourceHomolog, donorChr.id);
  let segment = '';
  if (donorGenes.length > 0) {
    const chosen = rng.pick(donorGenes);
    const gs = Math.max(0, chosen.start - 12);
    const ge = Math.min(sourceHomolog.length, chosen.end + 6);
    segment = sourceHomolog.slice(gs, ge);
  }
  if (segment.length < 12) {
    const segLen = Math.min(sourceHomolog.length, 45 + rng.int(0, 45));
    const maxStart = Math.max(0, sourceHomolog.length - segLen);
    const start = rng.int(0, maxStart);
    segment = sourceHomolog.slice(start, start + segLen);
  }
  if (!segment || segment.length < 3) return [];

  const targetChrId = pickRandomChromosomeId(recipient.genome, rng);
  try {
    const result = editBaseSequence(recipient.genome, {
      type: 'append-cassette',
      chromosomeId: targetChrId,
      segment
    });
    recipient.genome = result.genome;
    recipient.genome.lineageId = recipient.lineageId;
    recipient.expression = expressGenome(recipient.genome, expressGenomeEnvFor(world, recipient, 0));
    recomputeMorphology(recipient.body, recipient.expression, symbiontChlBoost(recipient));
    world.stats.hgtEvents += 1;
    world.stats.mutations += Math.max(1, result.events.length);
    recipient.lastActionLabel = `水平基因转移：从邻近个体获得 ${segment.length} bp 外源片段`;
    if (!hasMilestone(world, 'first-hgt')) {
      grantMilestoneReward(world, {
        kind: 'first-hgt',
        title: '首次水平基因转移',
        detail: `外源 DNA 片段（${segment.length} bp）跨越个体边界整合到受体基因组，开启了非垂直演化通道。`,
        speciesId: recipient.speciesId,
        organismId: recipient.id,
        rarity: 'adaptive'
      }, rng, 1, 80);
    }
    return [`HGT：从 ${donor.name} 转移 ${segment.length} bp 片段至 ${recipient.name}`, ...result.notes];
  } catch (err) {
    return [`水平基因转移未完成：${err instanceof Error ? err.message : '序列整合失败'}`];
  }
}

export function attemptEndosymbiosis(
  world: WorldState,
  host: Organism,
  prey: Organism,
  rng: RandomSource,
  force = false
): boolean {
  const affinity = unitTrait(host.expression, 'symbiosisAffinity');
  if (!force) {
    const smallness = prey.body.cells.length <= 4 ? 1 : 0.3;
    const chance = clamp(affinity * 0.22 * smallness, 0, 0.35);
    if (rng.next() > chance) return false;
  }

  const preyExpr = prey.expression;
  const isPhoto = unitTrait(preyExpr, 'photosynthesis') > 0.28 || unitTrait(preyExpr, 'photosynthesis') > unitTrait(preyExpr, 'chemosynthesis');
  const kind: 'chloroplast' | 'mitochondrion' = isPhoto ? 'chloroplast' : 'mitochondrion';
  const efficiency = clamp(0.35 + (kind === 'chloroplast' ? unitTrait(preyExpr, 'photosynthesis') : unitTrait(preyExpr, 'metabolism')) * 0.5, 0.2, 0.95);

  const existing = host.symbionts.find((s) => s.kind === kind);
  if (existing) {
    const totalCount = existing.count + 4;
    existing.efficiency = (existing.efficiency * existing.count + efficiency * 4) / totalCount;
    existing.count = Math.min(60, totalCount);
  } else {
    host.symbionts.push({ kind, efficiency, count: 4 });
  }

  world.stats.endosymbiosisCount += 1;
  recomputeMorphology(host.body, host.expression, symbiontChlBoost(host));
  host.maxEnergy *= 1.06;
  host.lastActionLabel = kind === 'chloroplast'
    ? '内共生事件：吞噬光合微生物并保留为叶绿体样共生体'
    : '内共生事件：吞噬高能微生物并保留为线粒体样共生体';

  const isFirst = !hasMilestone(world, 'endosymbiosis');
  grantMilestoneReward(world, {
    kind: isFirst ? 'endosymbiosis' : 'endosymbiosis-repeat',
    title: kind === 'chloroplast' ? '内共生起源：光合共生体入驻' : '内共生起源：能量共生体入驻',
    detail: kind === 'chloroplast'
      ? `宿主吞噬了光合微生物却未将其消化，形成可遗传的叶绿体样共生结构，光合作用能力跃升。`
      : `宿主与好氧/化能微生物建立长期共生，有氧能量转化效率得到提升。`,
    speciesId: host.speciesId,
    organismId: host.id,
    rarity: isFirst ? 'epic' : 'common'
  }, rng, isFirst ? 3 : 0, isFirst ? 150 : 20);

  return true;
}

export function injectBlueprintIntoTarget(
  world: WorldState,
  target: Organism,
  blueprint: GeneCardBlueprint,
  chromosomeId: string | undefined,
  rng: RandomSource
): { ok: boolean; notes: string[] } {
  if (target.genome.chromosomes.length === 0) {
    return { ok: false, notes: ['目标基因组没有可用染色体'] };
  }
  const chrId = pickRandomChromosomeId(target.genome, rng, chromosomeId);
  try {
    const beforeTraits = keyTraitSnapshot(target);
    const res = injectBlueprintIntoGenome(target.genome, blueprint, chrId);
    target.genome = res.genome;
    target.genome.lineageId = target.lineageId;
    target.expression = expressGenome(target.genome, expressGenomeEnvFor(world, target, 0));
    const afterTraits = keyTraitSnapshot(target);
    const diffNote = describeTraitChanges(beforeTraits, afterTraits);
    target.lastActionLabel = `注入基因卡「${blueprint.name}」：${diffNote || '基因组 cassette 已插入并重新表达'}`;
    return { ok: true, notes: [`插入区间 ${res.addedRange.start}..${res.addedRange.end}（染色体 ${chrId}）`, diffNote || '表达谱已刷新'] };
  } catch (err) {
    return { ok: false, notes: [`基因卡注入失败：${err instanceof Error ? err.message : '未知错误'}`] };
  }
}

const TRACKED_TRAITS = [
  ['photosynthesis', '光合能力'],
  ['adhesion', '黏附性'],
  ['division', '分裂倾向'],
  ['motilityFlagella', '鞭毛运动'],
  ['motilityMuscle', '肌肉收缩'],
  ['lightSensitivity', '感光灵敏度'],
  ['toxin', '毒素分泌'],
  ['armor', '甲壳强度'],
  ['differentiation', '细胞分化'],
  ['bioluminescence', '生物发光'],
  ['growth', '生长速度'],
  ['memoryPlasticity', '突触可塑性']
] as const;

function keyTraitSnapshot(org: Organism): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, label] of TRACKED_TRAITS) out[label] = unitTrait(org.expression, k);
  return out;
}

function describeTraitChanges(before: Record<string, number>, after: Record<string, number>): string {
  const changes: Array<{ label: string; delta: number; text: string }> = [];
  for (const label of Object.keys(before)) {
    const b = before[label]!;
    const a = after[label]!;
    const delta = a - b;
    if (Math.abs(delta) >= 0.015) {
      changes.push({
        label,
        delta: Math.abs(delta),
        text: `${label} ${b.toFixed(2)} -> ${a.toFixed(2)}`
      });
    }
  }
  changes.sort((x, y) => y.delta - x.delta);
  return changes.slice(0, 4).map((c) => c.text).join('，');
}

export function stepVirusesInWorld(
  world: WorldState,
  livingDetailed: Organism[],
  rng: RandomSource,
  ids: IdGeneratorLike,
  neighborProvider: (org: Organism, radius: number) => Organism[],
  onIntegrate: (org: Organism) => void,
  dtSeconds: number
): void {
  const totalPop = livingDetailed.length + world.backgroundPools.reduce((a, p) => a + p.count, 0);
  if (world.viruses.length === 0) {
    if (totalPop > 60 && rng.next() < 0.05) {
      world.viruses.push(createVirusStrain(ids, rng, world.tick, 0));
    }
    return;
  }

  // Viral prevalence tracks infection state smoothly.
  let infectedCount = 0;
  for (const org of livingDetailed) {
    if (org.viralInfection) infectedCount += 1;
  }
  const observedPrevalence = totalPop > 0 ? clamp(infectedCount / Math.max(1, livingDetailed.length), 0, 1) : 0;
  for (const strain of world.viruses) {
    strain.prevalence = clamp(strain.prevalence * 0.94 + Math.max(strain.prevalence * 0.4, observedPrevalence) * 0.06, 0.0005, 0.95);
    strain.infectivity = clamp(strain.infectivity + (rng.next() - 0.48) * 0.004, 0.01, 0.9);
    strain.virulence = clamp(strain.virulence + (rng.next() - 0.52) * 0.003, 0.02, 0.85);
  }

  for (let i = 0; i < livingDetailed.length; i += 1) {
    const org = livingDetailed[i]!;
    const expr = org.expression;
    const immune = unitTrait(expr, 'immuneStrength');
    const vres = unitTrait(expr, 'viralResistance');
    const anti = unitTrait(expr, 'antitoxin');

    if (!org.viralInfection) {
      // Direct contact transmission plus environmental prevalence exposure.
      let exposure = 0;
      let sourceStrain: VirusStrain | null = null;
      const neighbors = neighborProvider(org, 48);
      for (const nb of neighbors) {
        if (nb.viralInfection && nb.alive !== false) {
          const strain = world.viruses.find((s) => s.id === nb.viralInfection!.virusId) ?? world.viruses[0]!;
          exposure += strain.infectivity * 0.06;
          sourceStrain = strain;
        }
      }
      for (const strain of world.viruses) {
        const ambientExp = strain.infectivity * strain.prevalence * 0.04 * dtSeconds;
        if (rng.next() < ambientExp) {
          exposure += ambientExp;
          sourceStrain = strain;
          break;
        }
      }
      if (sourceStrain && exposure > 0 && rng.next() < clamp(exposure, 0, 0.6)) {
        infectOrganismWithVirus(world, org, sourceStrain, rng, false);
      }
    } else {
      const inf = org.viralInfection;
      const strain = world.viruses.find((s) => s.id === inf.virusId);
      const virulence = strain ? strain.virulence : 0.2;
      const memoryBonus = strain && org.immuneMemory.includes(strain.id) ? 0.5 : 0;
      const clearance = clamp(immune * 0.08 + vres * 0.06 + memoryBonus * 0.2, 0.005, 0.5) * dtSeconds;
      const replication = clamp(0.045 - immune * 0.03 - vres * 0.02, -0.02, 0.06) * dtSeconds;
      inf.viralLoad = clamp(inf.viralLoad + replication - clearance * 0.5, 0, 1.5);

      const damage = Math.max(0, virulence * inf.viralLoad - immune * 0.05 - anti * 0.03) * 0.5 * dtSeconds;
      org.health -= damage;

      if (strain && rng.next() < strain.integrationProbability * 0.04 * dtSeconds) {
        const notes = integrateVirusIntoGenome(world, org, strain, rng, ids);
        if (notes.length > 0) {
          onIntegrate(org);
          org.lastActionLabel = notes[notes.length - 1]!;
        }
      }

      if (inf.viralLoad < 0.04) {
        if (strain && !org.immuneMemory.includes(strain.id)) {
          org.immuneMemory.push(strain.id);
          if (org.immuneMemory.length > 16) org.immuneMemory.shift();
        }
        org.viralInfection = null;
        org.lastActionLabel = '免疫系统清除了病毒感染，形成免疫记忆';
      }
    }
  }
}

export function createVirusStrain(ids: IdGeneratorLike, rng: RandomSource, tick: number, seedIndex: number): VirusStrain {
  const bases = ['ATCGGCTA', 'TTGCAATG', 'GCGTACGA', 'CTAGGCAT'];
  let seq = '';
  for (let i = 0; i < 12; i += 1) {
    const chunk = rng.pick(bases);
    seq += chunk.slice(0, rng.int(2, 8));
  }
  const seqClean = seq.replace(/[^ATCG]/g, 'A');
  return {
    id: ids.next('virus'),
    name: `远古噬菌株 V-${tick + seedIndex}`,
    sequence: seqClean,
    infectivity: 0.12 + rng.next() * 0.15,
    virulence: 0.12 + rng.next() * 0.2,
    integrationProbability: 0.04 + rng.next() * 0.12,
    prevalence: 0.02 + rng.next() * 0.04
  };
}
