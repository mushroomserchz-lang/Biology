import { TRAIT_NAMES } from '@biology/shared';
import type { EpigeneticMark, Genome, GenomeExpression, TriggerKind } from '@biology/shared';
import { analyzeProtein, findAndDecodeGenes } from './dna';
import { BASE_TRAIT_VALUES, TRAIT_VECTOR_LENGTH, applyInstructionProgram } from './program';
import type { ExpressionEnvironmentLike } from './types';
import { clamp, finiteOr, round4 } from './utils';

export const EPIGENETIC_INFLUENCE_RADIUS = 150;

interface NormalizedEnvironment {
  nutrientLevel: number;
  lightLevel: number;
  temperature: number;
  toxinLevel: number;
  crowdDensity: number;
  damageLevel: number;
  regulatorySignals: Record<string, number>;
}

function normalizeEnvironment(environment?: Partial<ExpressionEnvironmentLike>): NormalizedEnvironment {
  const rawTemp = finiteOr(environment?.temperature, 0.5);
  const tempNorm = rawTemp > 2 ? (rawTemp - 5) / 45 : rawTemp;
  const cleanSignals: Record<string, number> = {};
  if (environment?.regulatorySignals && typeof environment.regulatorySignals === 'object') {
    for (const [key, val] of Object.entries(environment.regulatorySignals)) {
      cleanSignals[key] = finiteOr(val, 0);
    }
  }
  return {
    nutrientLevel: clamp(finiteOr(environment?.nutrientLevel, 0.6), 0, 2),
    lightLevel: clamp(finiteOr(environment?.lightLevel, 0.5), 0, 2),
    temperature: clamp(tempNorm, 0, 1),
    toxinLevel: clamp(finiteOr(environment?.toxinLevel, 0.1), 0, 2),
    crowdDensity: clamp(finiteOr(environment?.crowdDensity, 0.2), 0, 2),
    damageLevel: clamp(finiteOr(environment?.damageLevel, 0.05), 0, 2),
    regulatorySignals: cleanSignals
  };
}

function triggerResponsiveness(trigger: TriggerKind, env: NormalizedEnvironment): number {
  switch (trigger) {
    case 'constitutive':
      return 1.0;
    case 'nutrient':
      return 0.35 + 0.95 * env.nutrientLevel;
    case 'light':
      return 0.2 + 1.1 * env.lightLevel;
    case 'temperature':
      return 0.35 + 1.3 * Math.min(1.4, Math.abs(env.temperature - 0.5) * 2.5);
    case 'toxin':
      return 0.25 + 1.2 * env.toxinLevel;
    case 'crowding':
      return 0.25 + 1.15 * env.crowdDensity;
    case 'damage':
      return 0.25 + 1.2 * env.damageLevel;
    default:
      return 1.0;
  }
}

export function epigeneticMultiplierAt(
  marks: readonly EpigeneticMark[],
  chromosomeId: string,
  geneStart: number
): number {
  let weightSum = 0;
  let meth = 0;
  let act = 0;
  for (const mark of marks) {
    if (mark.chromosomeId !== chromosomeId) continue;
    const dist = Math.abs(finiteOr(mark.position, 0) - geneStart);
    if (dist > EPIGENETIC_INFLUENCE_RADIUS) continue;
    const w = 1 - dist / (EPIGENETIC_INFLUENCE_RADIUS + 1);
    weightSum += w;
    meth += clamp(finiteOr(mark.methylation, 0), 0, 1) * w;
    act += clamp(finiteOr(mark.activation, 0), 0, 1) * w;
  }
  if (weightSum <= 0) return 1;
  const m = clamp(meth / weightSum, 0, 1);
  const a = clamp(act / weightSum, 0, 1);
  return clamp(1 - 0.95 * m + 0.85 * a, 0.05, 1.8);
}

export function expressGenome(genome: Genome, environment?: Partial<ExpressionEnvironmentLike>): GenomeExpression {
  const env = normalizeEnvironment(environment);
  const genes: GenomeExpression['genes'] = [];

  let values = [...BASE_TRAIT_VALUES];
  const sharedSignals: Record<string, number> = {
    nutrientLevel: env.nutrientLevel,
    lightLevel: env.lightLevel,
    temperature: env.temperature,
    toxinLevel: env.toxinLevel,
    crowdDensity: env.crowdDensity,
    damageLevel: env.damageLevel,
    ...env.regulatorySignals
  };

  let dnaLength = 0;
  let stabilityWeighted = 0;
  let foldingWeighted = 0;
  let weightTotal = 0;
  let energyDemand = 2;
  let expressionCost = 0;

  for (const chrom of genome.chromosomes) {
    for (const homolog of chrom.homologs) {
      dnaLength += homolog.length;
      const found = findAndDecodeGenes(homolog, chrom.id);
      for (const gene of found) {
        const protein = analyzeProtein(gene.aminoAcids);
        const triggerFactor = triggerResponsiveness(gene.trigger, env);
        const epiFactor = epigeneticMultiplierAt(genome.epigenetics, chrom.id, gene.start);
        const foldingFactor = 0.4 + 0.6 * protein.foldingEfficiency;
        const expressionLevel = round4(clamp(gene.promoterStrength * triggerFactor * epiFactor * foldingFactor, 0.05, 1.8));
        genes.push({ ...gene, expressionLevel });

        const res = applyInstructionProgram(gene.instructions, values, sharedSignals);
        for (let i = 0; i < TRAIT_VECTOR_LENGTH; i += 1) {
          const before = values[i] ?? 0;
          const after = res.traits[i] ?? before;
          values[i] = clamp(before + (after - before) * expressionLevel, 0, MAX_EXPRESSION_TRAIT);
        }
        for (const [k, v] of Object.entries(res.signals)) {
          if (Number.isFinite(v) && Math.abs(v) < 1e4) sharedSignals[k] = v;
        }

        stabilityWeighted += protein.stability * expressionLevel;
        foldingWeighted += protein.foldingEfficiency * expressionLevel;
        weightTotal += expressionLevel;
        energyDemand += expressionLevel * (0.5 + gene.summary.expressionCost * 0.18);
        expressionCost += (gene.summary.expressionCost + 0.15) * expressionLevel;
      }
    }
  }

  const averageStability = weightTotal > 0 ? stabilityWeighted / weightTotal : 0.5;
  const averageFoldingEfficiency = weightTotal > 0 ? foldingWeighted / weightTotal : 0.5;
  const cleanValues = values.map((v) => round4(clamp(finiteOr(v, 0), 0, MAX_EXPRESSION_TRAIT)));
  const v = (name: string) => {
    const idx = TRAIT_NAMES.indexOf(name as (typeof TRAIT_NAMES)[number]);
    return idx >= 0 ? (cleanValues[idx] ?? 0) : 0;
  };

  const metabolicCapacity =
    (v('metabolism') * 0.45 + v('photosynthesis') * 0.35 + v('chemosynthesis') * 0.35 + v('sugarSynthesis') * 0.25 + v('lipidSynthesis') * 0.15) *
    (0.6 + 0.4 * averageFoldingEfficiency);

  return {
    genes,
    traits: { values: cleanValues },
    proteinProfile: {
      averageStability: round4(clamp(averageStability, 0, 1)),
      averageFoldingEfficiency: round4(clamp(averageFoldingEfficiency, 0, 1)),
      energyDemand: round4(energyDemand),
      metabolicCapacity: round4(Math.max(0, metabolicCapacity))
    },
    expressionCost: round4(Math.max(0, expressionCost)),
    dnaLength
  };
}

const MAX_EXPRESSION_TRAIT = 12;

export function editEpigeneticMark(
  genome: Genome,
  mark: { chromosomeId: string; position: number; methylation: number; activation: number }
): Genome {
  const next: Genome = {
    ...genome,
    chromosomes: genome.chromosomes.map((c) => ({ ...c, homologs: [...c.homologs] })),
    epigenetics: genome.epigenetics.map((m) => ({ ...m }))
  };
  const chromosome = next.chromosomes.find((c) => c.id === mark.chromosomeId);
  if (!chromosome) return next;
  const position = Math.max(0, Math.round(finiteOr(mark.position, 0)));
  const methylation = round4(clamp(finiteOr(mark.methylation, 0), 0, 1));
  const activation = round4(clamp(finiteOr(mark.activation, 0), 0, 1));

  const existing = next.epigenetics.find((m) => m.chromosomeId === mark.chromosomeId && m.position === position);
  if (existing) {
    existing.methylation = methylation;
    existing.activation = activation;
    existing.stabilityGenerations = Math.max(6, existing.stabilityGenerations);
  } else {
    next.epigenetics.push({
      chromosomeId: mark.chromosomeId,
      position,
      methylation,
      activation,
      stabilityGenerations: 8
    });
  }
  return next;
}

export function advanceEpigeneticGeneration(genome: Genome): Genome {
  const epigenetics = genome.epigenetics
    .map((mark) => ({
      chromosomeId: mark.chromosomeId,
      position: mark.position,
      methylation: round4(mark.methylation * 0.85),
      activation: round4(mark.activation * 0.82),
      stabilityGenerations: Math.max(0, Math.round(mark.stabilityGenerations) - 1)
    }))
    .filter((mark) => mark.stabilityGenerations > 0 && (mark.methylation >= 0.01 || mark.activation >= 0.01));

  return {
    ...genome,
    chromosomes: genome.chromosomes.map((c) => ({ ...c, homologs: [...c.homologs] })),
    epigenetics
  };
}
