import { GENE_OPCODES, STANDARD_CODON_TABLE, TRAIT_NAMES } from '@biology/shared';
import type {
  Chromosome,
  DecodedGene,
  GeneCardBlueprint,
  GeneInstruction,
  Genome,
  MacroAdjustmentInput,
  MutationEvent,
  MutationOptions,
  MutationResult,
  RandomSource,
  TriggerKind
} from '@biology/shared';
import {
  CODING_SEQUENCE_OFFSET,
  INSTRUCTION_BASE_LENGTH,
  PROMOTER_STRENGTH_OFFSET,
  PROMOTER_STRENGTH_TABLE,
  coerceBaseSequence,
  encodeGeneSegment,
  encodeInstructionToBases,
  findAndDecodeGenes,
  reverseComplement
} from './dna';
import { OPCODE_TRAIT_EFFECTS, applyInstructionProgram, traitIndexByName } from './program';
import type { AppliedEditRecord, BaseEdit, MacroAdjustmentOutput } from './types';
import { BASE_TRAIT_VALUES } from './program';
import { expressGenome } from './vm';
import { clamp, cloneGenome, finiteOr, hash8, round4 } from './utils';

const MAX_PLOIDY = 8;
const ESSENTIAL_TRAITS = new Set(['metabolism', 'repair', 'osmoticBalance', 'phTolerance', 'growth']);

type MutationCause = MutationEvent['cause'];
type MutationTypeName = MutationEvent['type'];

function randomBase(rng: RandomSource): string {
  return ['A', 'T', 'C', 'G'][rng.int(0, 3)]!;
}

function randomBaseExcluding(rng: RandomSource, exclude: string): string {
  const choices = ['A', 'T', 'C', 'G'].filter((b) => b !== exclude);
  return choices[rng.int(0, choices.length - 1)]!;
}

function randomDna(rng: RandomSource, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) out += randomBase(rng);
  return out;
}

function transversionBase(rng: RandomSource, base: string): string {
  const map: Record<string, string[]> = { A: ['C', 'T'], G: ['C', 'T'], C: ['A', 'G'], T: ['A', 'G'] };
  const opts = map[base] ?? ['A'];
  return opts[rng.int(0, opts.length - 1)]!;
}

function uvTransitionBase(rng: RandomSource, base: string): string {
  if (base === 'C') return rng.next() < 0.88 ? 'T' : randomBaseExcluding(rng, 'C');
  if (base === 'T') return rng.next() < 0.88 ? 'C' : randomBaseExcluding(rng, 'T');
  if (rng.next() < 0.55) return base === 'A' ? 'G' : 'A';
  return transversionBase(rng, base);
}

interface LocalActivity {
  vector: number[];
  magnitude: number;
  isEssential: boolean;
  codingStart: number;
}

function computeGeneActivity(gene: DecodedGene): LocalActivity {
  const res = applyInstructionProgram(gene.instructions, [...BASE_TRAIT_VALUES], {});
  const vector = res.traits.slice(0, 64).map((v, i) => (v - (BASE_TRAIT_VALUES[i] ?? 0)) * gene.promoterStrength);
  let magnitude = 0;
  for (const v of vector) magnitude += Math.abs(v);
  const isEssential = gene.summary.dominantTraits.some((t) => ESSENTIAL_TRAITS.has(t));
  return { vector, magnitude, isEssential, codingStart: gene.start + CODING_SEQUENCE_OFFSET };
}

function activityL1Delta(a: LocalActivity, b: LocalActivity): number {
  let sum = 0;
  for (let i = 0; i < a.vector.length; i += 1) sum += Math.abs((b.vector[i] ?? 0) - (a.vector[i] ?? 0));
  return sum;
}

interface InternalEditInfo {
  event: MutationEvent;
  homologIndex: number;
  originalStart: number;
  originalEnd: number;
  lengthDelta: number;
  isPoint: boolean;
}

function classifyHomologEdits(
  beforeHomolog: string,
  afterHomolog: string,
  chromosomeId: string,
  edits: InternalEditInfo[]
): void {
  if (edits.length === 0) return;
  const beforeGenes = findAndDecodeGenes(beforeHomolog, chromosomeId);
  const afterGenes = findAndDecodeGenes(afterHomolog, chromosomeId);
  const beforeActivities = beforeGenes.map(computeGeneActivity);
  const afterActivities = afterGenes.map(computeGeneActivity);

  const totalDeleted = edits.reduce((sum, e) => sum + Math.max(0, -e.lengthDelta), 0);
  const severeDamage = totalDeleted > Math.max(150, beforeHomolog.length * 0.15);
  const frameshiftCounts = new Map<string, number>();
  for (const e of edits) {
    if (e.lengthDelta !== 0 && Math.abs(e.lengthDelta) % 3 !== 0) {
      const gene = beforeGenes.find((g) => e.originalStart >= g.start && e.originalStart < g.end);
      if (gene) frameshiftCounts.set(gene.id, (frameshiftCounts.get(gene.id) ?? 0) + 1);
    }
  }
  const multiFrameshift = [...frameshiftCounts.values()].some((c) => c >= 2) || severeDamage;

  for (const edit of edits) {
    const s = edit.originalStart;
    const ePos = Math.max(s + 1, edit.originalEnd);
    const overlapping = beforeGenes
      .map((g, idx) => ({ g, idx }))
      .filter(({ g }) => s <= g.end && ePos >= g.start);

    let lethal = multiFrameshift || severeDamage;
    let neutral = false;
    let detail = '';

    if (edit.event.type === 'aneuploidy') {
      neutral = false;
      lethal = lethal || edit.event.length >= 2;
      edit.event.neutral = neutral;
      edit.event.lethal = lethal;
      continue;
    }

    if (overlapping.length === 0) {
      const newGeneNearby = afterGenes.find((g) => s <= g.end && ePos >= g.start - 20);
      if (newGeneNearby && edit.event.type !== 'substitution') {
        neutral = false;
        detail = 'structural change altered non-coding regulatory region';
      } else if (newGeneNearby && edit.isPoint && afterGenes.length > beforeGenes.length) {
        neutral = false;
        detail = 'point mutation created a new promoter/gene cassette';
      } else {
        neutral = true;
        detail = 'non-coding intergenic change outside promoters';
      }
      edit.event.neutral = neutral;
      edit.event.lethal = lethal;
      edit.event.summary = `${edit.event.summary} (${detail})`;
      continue;
    }

    const first = overlapping[0]!;
    const bg = first.g;
    const ba = beforeActivities[first.idx]!;
    let bestAfterIdx = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < afterGenes.length; i += 1) {
      const ag = afterGenes[i]!;
      const dist = Math.abs(ag.start - bg.start);
      if (dist < bestDist) {
        bestDist = dist;
        bestAfterIdx = i;
      }
    }
    const matchAfter = bestAfterIdx >= 0 && bestDist <= Math.max(40, Math.abs(edit.lengthDelta) + 12) ? afterGenes[bestAfterIdx]! : null;
    const aa = matchAfter ? afterActivities[bestAfterIdx]! : null;

    let synonymous = false;
    let missense = false;
    if (edit.isPoint && edit.lengthDelta === 0) {
      const rel = s - ba.codingStart;
      if (rel >= 0 && rel < bg.codingSequence.length) {
        const codonRel = rel - (rel % 3);
        const codonStart = ba.codingStart + codonRel;
        const oldCodon = beforeHomolog.slice(codonStart, codonStart + 3);
        const newCodon = afterHomolog.slice(codonStart, codonStart + 3);
        const oldAA = STANDARD_CODON_TABLE[oldCodon];
        const newAA = STANDARD_CODON_TABLE[newCodon];
        if (oldAA && newAA && oldAA === newAA && oldAA !== '*') synonymous = true;
        else if (oldAA && newAA && oldAA !== newAA) missense = true;
      }
    }

    if (!matchAfter || !aa) {
      lethal = lethal || (ba.isEssential && bg.promoterStrength >= 0.45);
      neutral = false;
      detail = `disrupted or eliminated gene ${bg.id} (${bg.summary.dominantTraits.slice(0, 2).join(', ') || 'regulatory'})`;
    } else {
      const absDelta = activityL1Delta(ba, aa);
      const relDelta = absDelta / Math.max(0.2, ba.magnitude);
      const tiny = absDelta < 0.04 || relDelta < 0.025;
      const frameshift = edit.lengthDelta !== 0 && Math.abs(edit.lengthDelta) % 3 !== 0 && s < bg.end;
      if (frameshift) {
        neutral = false;
        detail = `frameshift in gene ${bg.id} (length delta ${edit.lengthDelta} bp, ${Math.abs(edit.lengthDelta) % 3 !== 0 ? 'reading frame shifted' : 'in-frame'})`;
        if (ba.isEssential && relDelta > 0.94 && bg.promoterStrength >= 0.7) lethal = true;
      } else if (edit.isPoint) {
        if (tiny) {
          neutral = true;
          detail = synonymous
            ? `synonymous/minor coding substitution in gene ${bg.id} (tiny expression effect)`
            : `minor regulatory/operand shift in gene ${bg.id}`;
        } else if (synonymous) {
          neutral = relDelta < 0.06;
          detail = neutral
            ? `synonymous codon change in gene ${bg.id}`
            : `synonymous amino acid but regulatory target shift in gene ${bg.id}`;
        } else {
          neutral = false;
          detail = missense
            ? `missense/nonsense coding change in gene ${bg.id} (${bg.aminoAcids.length} -> ${matchAfter.aminoAcids.length} aa)`
            : `coding program change in gene ${bg.id} (${bg.instructions.length} -> ${matchAfter.instructions.length} instructions)`;
        }
      } else {
        neutral = tiny;
        detail = `structural edit in gene ${bg.id}: ${bg.instructions.length} -> ${matchAfter.instructions.length} instructions`;
      }
    }

    edit.event.neutral = neutral;
    edit.event.lethal = lethal;
    edit.event.summary = `${edit.event.summary} (${detail})`;
  }
}

function genomeFitnessProxy(values: number[], expressionCost: number, energyDemand: number, folding: number): number {
  const w = (name: string) => {
    const idx = traitIndexByName(name);
    return idx >= 0 ? clamp(values[idx] ?? 0, 0, 6) : 0;
  };
  const benefit =
    w('metabolism') * 1.2 +
    w('photosynthesis') * 0.9 +
    w('chemosynthesis') * 0.8 +
    w('repair') * 0.9 +
    w('osmoticBalance') * 0.7 +
    w('phTolerance') * 0.5 +
    w('detox') * 0.5 +
    w('growth') * 0.4 +
    w('motilityFlagella') * 0.3;
  const cost = expressionCost * 0.03 + energyDemand * 0.025 + (1 - folding) * 1.5;
  return benefit + 2 - cost;
}

interface PendingHomologOp {
  type: MutationTypeName;
  cause: MutationCause;
  start: number;
  removeLength: number;
  insertText: string;
  summary: string;
}

export function mutateGenome(genome: Genome, options: MutationOptions, rng: RandomSource): MutationResult {
  const out = cloneGenome(genome);
  const fidelity = clamp(finiteOr(genome.replicationFidelity, 0.99), 0.5, 0.9999);
  const beforeExpr = expressGenome(genome);
  const repairIdx = traitIndexByName('repair');
  const repairTrait = repairIdx >= 0 ? (beforeExpr.traits.values[repairIdx] ?? 0.3) : 0.3;
  const repairProtection = clamp(1 / (1 + Math.max(0, repairTrait - 0.25) * 0.7), 0.2, 1.2);
  const fidelityProtection = clamp((1 - fidelity) / 0.01, 0.05, 6);
  const mutRateTraitIdx = traitIndexByName('mutationRate');
  const mutRateTrait = mutRateTraitIdx >= 0 ? beforeExpr.traits.values[mutRateTraitIdx] ?? 0.2 : 0.2;
  const mutTraitScale = clamp(mutRateTrait / 0.25, 0.3, 3);

  const totalBases = genome.chromosomes.reduce(
    (sum, c) => sum + c.homologs.reduce((s, h) => s + h.length, 0),
    0
  );
  const gen = finiteOr(options.generation, genome.generation);
  const baseCount = Math.min(400, Math.round(totalBases * Math.max(0, finiteOr(options.baseRate, 0)) * fidelityProtection * repairProtection * mutTraitScale));
  const uvCount = Math.min(300, Math.round(totalBases * Math.max(0, finiteOr(options.uvIntensity, 0)) * 0.0007 * repairProtection * clamp(fidelityProtection, 0.3, 2)));
  const chemCount = Math.min(250, Math.round(totalBases * Math.max(0, finiteOr(options.chemicalMutagenLevel, 0)) * 0.0008 * repairProtection));
  const radIndels = Math.min(70, Math.round(Math.max(0, finiteOr(options.radiationLevel, 0)) * 6 * fidelityProtection * repairProtection));
  const radSubCount = Math.min(150, Math.round(Math.max(0, finiteOr(options.radiationLevel, 0)) * 18 * repairProtection));
  const viralBudget = Math.max(0, finiteOr(options.viralLoad, 0));
  const viralEvents = viralBudget > 0 && rng.next() < Math.min(0.85, viralBudget * 0.3) ? Math.min(8, 1 + Math.floor(viralBudget * 2)) : 0;

  const pendingByHomolog = new Map<string, PendingHomologOp[]>();
  const pickTarget = (): { ci: number; hi: number; chrom: Chromosome } => {
    const ci = rng.int(0, out.chromosomes.length - 1);
    const chrom = out.chromosomes[ci]!;
    const hi = rng.int(0, chrom.homologs.length - 1);
    return { ci, hi, chrom };
  };

  const enqueue = (key: string, op: PendingHomologOp) => {
    const list = pendingByHomolog.get(key) ?? [];
    list.push(op);
    pendingByHomolog.set(key, list);
  };

  const addSubstitution = (cause: MutationCause, uvBias: boolean, chemBias: boolean) => {
    if (out.chromosomes.length === 0) return;
    const { chrom, hi } = pickTarget();
    const seq = chrom.homologs[hi]!;
    if (seq.length === 0) return;
    const pos = rng.int(0, seq.length - 1);
    const oldBase = seq[pos]!.toUpperCase();
    const nextBase = uvBias ? uvTransitionBase(rng, oldBase) : chemBias ? transversionBase(rng, oldBase) : randomBaseExcluding(rng, oldBase);
    enqueue(`${chrom.id}|${hi}`, {
      type: 'substitution',
      cause,
      start: pos,
      removeLength: 1,
      insertText: nextBase,
      summary: `Base substitution ${oldBase}->${nextBase} at position ${pos} (${cause})`
    });
  };

  for (let i = 0; i < baseCount; i += 1) addSubstitution('replication', false, false);
  for (let i = 0; i < uvCount; i += 1) addSubstitution('uv', true, false);
  for (let i = 0; i < chemCount; i += 1) addSubstitution('chemical', false, true);
  for (let i = 0; i < radSubCount; i += 1) addSubstitution('radiation', false, rng.next() < 0.5);

  for (let i = 0; i < radIndels; i += 1) {
    if (out.chromosomes.length === 0) break;
    const { chrom, hi } = pickTarget();
    const seq = chrom.homologs[hi]!;
    if (seq.length < 4) continue;
    const pos = rng.int(1, seq.length - 2);
    const isInsertion = rng.next() < 0.45;
    const len = rng.next() < 0.85 ? rng.int(1, 5) : rng.int(6, 24);
    if (isInsertion) {
      enqueue(`${chrom.id}|${hi}`, {
        type: 'insertion',
        cause: 'radiation',
        start: pos,
        removeLength: 0,
        insertText: randomDna(rng, len),
        summary: `Radiation-induced insertion of ${len} bp at ${pos}`
      });
    } else {
      enqueue(`${chrom.id}|${hi}`, {
        type: 'deletion',
        cause: 'radiation',
        start: pos,
        removeLength: Math.min(len, seq.length - pos),
        insertText: '',
        summary: `Radiation-induced deletion of ${Math.min(len, seq.length - pos)} bp at ${pos}`
      });
    }
  }

  const structuralCount = Math.min(20, Math.floor(baseCount * 0.03) + (radIndels > 0 ? rng.int(0, Math.min(3, radIndels)) : 0));
  for (let i = 0; i < structuralCount && out.chromosomes.length > 0; i += 1) {
    const { chrom, hi } = pickTarget();
    const seq = chrom.homologs[hi]!;
    if (seq.length < 40) continue;
    const roll = rng.next();
    const start = rng.int(5, seq.length - 20);
    const segLen = Math.min(rng.int(15, 120), seq.length - start);
    if (roll < 0.35) {
      const slice = seq.slice(start, start + segLen);
      enqueue(`${chrom.id}|${hi}`, {
        type: 'inversion',
        cause: 'radiation',
        start,
        removeLength: slice.length,
        insertText: reverseComplement(slice),
        summary: `Inversion of ${slice.length} bp segment at ${start}`
      });
    } else if (roll < 0.7) {
      const slice = seq.slice(start, start + segLen);
      enqueue(`${chrom.id}|${hi}`, {
        type: 'duplication',
        cause: 'replication',
        start: start + slice.length,
        removeLength: 0,
        insertText: slice,
        summary: `Segment duplication of ${slice.length} bp after position ${start}`
      });
    } else {
      const insLen = Math.min(segLen, 60);
      enqueue(`${chrom.id}|${hi}`, {
        type: 'insertion',
        cause: 'chemical',
        start,
        removeLength: 0,
        insertText: randomDna(rng, insLen),
        summary: `Chemical mutagen insertion of ${insLen} bp at ${start}`
      });
    }
  }

  for (let i = 0; i < viralEvents && out.chromosomes.length > 0; i += 1) {
    const { chrom, hi } = pickTarget();
    const seq = chrom.homologs[hi]!;
    const pos = seq.length > 0 ? rng.int(0, seq.length) : 0;
    const len = rng.int(24, 90);
    enqueue(`${chrom.id}|${hi}`, {
      type: 'insertion',
      cause: 'virus',
      start: pos,
      removeLength: 0,
      insertText: randomDna(rng, len),
      summary: `Viral sequence integration of ${len} bp at position ${pos}`
    });
  }

  const aneuploidyChance = Math.min(
    0.06,
    0.0012 * (1 + Math.max(0, finiteOr(options.radiationLevel, 0)) * 2) * clamp(fidelityProtection, 0.2, 4)
  );
  const aneuploidyEvents: MutationEvent[] = [];
  if (out.chromosomes.length > 0 && rng.next() < aneuploidyChance) {
    const ci = rng.int(0, out.chromosomes.length - 1);
    const chrom = out.chromosomes[ci]!;
    if (chrom.homologs.length < MAX_PLOIDY && rng.next() < 0.6) {
      chrom.homologs.push(rng.pick(chrom.homologs));
      aneuploidyEvents.push({
        type: 'aneuploidy',
        chromosomeId: chrom.id,
        start: 0,
        length: 1,
        generation: gen,
        cause: 'replication',
        lethal: chrom.homologs.length >= 5,
        neutral: false,
        summary: `Aneuploidy: duplicated homolog in ${chrom.id} (ploidy ${chrom.homologs.length})`
      });
    } else {
      const newId = `${chrom.id}_dup_${gen}_${hash8(chrom.id + gen).slice(0, 4)}`;
      out.chromosomes.push({
        id: newId,
        label: `${chrom.label} (duplicate)`,
        homologs: chrom.homologs.map((h) => h)
      });
      aneuploidyEvents.push({
        type: 'aneuploidy',
        chromosomeId: chrom.id,
        start: 0,
        length: out.chromosomes.length,
        generation: gen,
        cause: 'replication',
        lethal: out.chromosomes.length > chrom.homologs.length + 8,
        neutral: false,
        summary: `Aneuploidy: duplicated chromosome ${chrom.id} -> ${newId}`
      });
    }
  }

  const allEvents: MutationEvent[] = [];

  for (const chrom of out.chromosomes) {
    for (let hi = 0; hi < chrom.homologs.length; hi += 1) {
      const key = `${chrom.id}|${hi}`;
      const ops = pendingByHomolog.get(key);
      if (!ops || ops.length === 0) continue;

      const original = chrom.homologs[hi]!;
      const sorted = [...ops].sort((a, b) => b.start - a.start || b.removeLength - a.removeLength);
      const infos: Array<{ op: PendingHomologOp; info: InternalEditInfo }> = [];
      let working = original;

      for (const op of sorted) {
        const start = clamp(Math.round(op.start), 0, working.length);
        const end = clamp(start + Math.max(0, op.removeLength), start, working.length);
        working = working.slice(0, start) + op.insertText + working.slice(end);
        infos.push({
          op,
          info: {
            event: {
              type: op.type,
              chromosomeId: chrom.id,
              start,
              length: op.insertText.length || op.removeLength || 1,
              generation: gen,
              cause: op.cause,
              lethal: false,
              neutral: false,
              summary: op.summary
            },
            homologIndex: hi,
            originalStart: start,
            originalEnd: end,
            lengthDelta: op.insertText.length - (end - start),
            isPoint: op.type === 'substitution' && op.removeLength === 1 && op.insertText.length === 1
          }
        });
      }

      chrom.homologs[hi] = working;
      const listForClassify = infos.map((x) => x.info);
      classifyHomologEdits(original, working, chrom.id, listForClassify);
      for (const x of infos) allEvents.push(x.info.event);
    }
  }

  allEvents.push(...aneuploidyEvents);
  allEvents.sort((a, b) => a.chromosomeId.localeCompare(b.chromosomeId) || a.start - b.start);

  const afterExpr = expressGenome(out);
  const afterRepair = repairIdx >= 0 ? (afterExpr.traits.values[repairIdx] ?? repairTrait) : repairTrait;
  const fidelityShift = clamp((afterRepair - 0.4) * 0.0004, -0.0015, 0.0015);
  out.replicationFidelity = Math.round(clamp(fidelity + fidelityShift, 0.8, 0.9999) * 1000000) / 1000000;
  out.generation = Number.isFinite(options.generation) ? Math.max(genome.generation, Math.trunc(options.generation)) : genome.generation + 1;

  const beforeFit = genomeFitnessProxy(
    beforeExpr.traits.values,
    beforeExpr.expressionCost,
    beforeExpr.proteinProfile.energyDemand,
    beforeExpr.proteinProfile.averageFoldingEfficiency
  );
  const afterFit = genomeFitnessProxy(
    afterExpr.traits.values,
    afterExpr.expressionCost,
    afterExpr.proteinProfile.energyDemand,
    afterExpr.proteinProfile.averageFoldingEfficiency
  );
  const fitnessDeltaEstimate = round4(clamp((afterFit - beforeFit) / Math.max(1, Math.abs(beforeFit)), -1, 1));

  return { genome: out, events: allEvents, fitnessDeltaEstimate };
}

function summarizeSequenceChangeNotes(
  beforeGenome: Genome,
  afterGenome: Genome,
  chromosomeId: string,
  homologIndex: number,
  beforeSeq: string,
  afterSeq: string,
  notes: string[]
): void {
  const beforeGenes = findAndDecodeGenes(beforeSeq, chromosomeId);
  const afterGenes = findAndDecodeGenes(afterSeq, chromosomeId);
  notes.push(`Gene cassettes on homolog ${homologIndex} of ${chromosomeId}: ${beforeGenes.length} -> ${afterGenes.length}.`);

  const matchedPairs: Array<{ before: DecodedGene; after: DecodedGene }> = [];
  const matchedAfter = new Set<string>();
  const lost: DecodedGene[] = [];
  for (const bg of beforeGenes) {
    const ag = afterGenes.find((cand) => !matchedAfter.has(cand.id) && Math.abs(cand.start - bg.start) <= 60);
    if (!ag) {
      lost.push(bg);
      continue;
    }
    matchedAfter.add(ag.id);
    matchedPairs.push({ before: bg, after: ag });
  }
  const gained = afterGenes.filter((ag) => !matchedAfter.has(ag.id));

  if (lost.length === 0 && gained.length === 0 && matchedPairs.every((p) => p.before.id === p.after.id)) {
    notes.push('All gene cassettes retained identical coding sequences and promoters.');
  } else {
    for (const lg of lost.slice(0, 3)) {
      notes.push(`Lost gene cassette at ${lg.start}..${lg.end} (was ${lg.instructions.length} instructions, trigger ${lg.trigger}, ${lg.aminoAcids.length} aa); gene is no longer expressed.`);
    }
    for (const gg of gained.slice(0, 3)) {
      notes.push(`New gene cassette detected at ${gg.start}..${gg.end} (${gg.instructions.length} instructions, strength ${gg.promoterStrength}, trigger ${gg.trigger}).`);
    }
    for (const pair of matchedPairs.filter((p) => p.before.id !== p.after.id).slice(0, 4)) {
      notes.push(
        `Modified gene at ${pair.before.start} (start ${pair.before.start}->${pair.after.start}, strength ${pair.before.promoterStrength}->${pair.after.promoterStrength}, instructions ${pair.before.instructions.length}->${pair.after.instructions.length}, translated chain ${pair.before.aminoAcids.length}->${pair.after.aminoAcids.length} aa).`
      );
    }
  }

  const beforeExpr = expressGenome(beforeGenome);
  const afterExpr = expressGenome(afterGenome);
  const changes: Array<{ name: string; diff: number; from: number; to: number }> = [];
  for (let i = 0; i < TRAIT_NAMES.length; i += 1) {
    const from = beforeExpr.traits.values[i] ?? 0;
    const to = afterExpr.traits.values[i] ?? 0;
    const diff = to - from;
    if (Math.abs(diff) >= 0.005) changes.push({ name: TRAIT_NAMES[i]!, diff, from, to });
  }
  changes.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  if (changes.length > 0) {
    notes.push(
      'Re-expressed trait changes: ' +
        changes
          .slice(0, 4)
          .map((c) => `${c.name} ${c.from.toFixed(3)} -> ${c.to.toFixed(3)} (${c.diff >= 0 ? '+' : ''}${c.diff.toFixed(3)})`)
          .join('; ')
    );
  } else {
    notes.push('Re-expressed trait profile remained effectively unchanged (silent or non-expressed change).');
  }
  const beforeProtein = beforeExpr.proteinProfile;
  const afterProtein = afterGenome ? afterExpr.proteinProfile : beforeProtein;
  notes.push(
    `Protein folding efficiency ${beforeProtein.averageFoldingEfficiency.toFixed(3)} -> ${afterProtein.averageFoldingEfficiency.toFixed(3)}, expression cost ${beforeExpr.expressionCost.toFixed(2)} -> ${afterExpr.expressionCost.toFixed(2)}.`
  );
}

export function editBaseSequence(
  genome: Genome,
  edit: BaseEdit
): { genome: Genome; events: MutationEvent[]; notes: string[] } {
  const next = cloneGenome(genome);
  const notes: string[] = [];
  const events: MutationEvent[] = [];
  const chromIdx = next.chromosomes.findIndex((c) => c.id === edit.chromosomeId);
  if (chromIdx < 0) {
    notes.push(`Chromosome '${edit.chromosomeId}' was not found; no bases were changed.`);
    return { genome: next, events, notes };
  }

  const chrom = next.chromosomes[chromIdx]!;
  let hi = edit.homologIndex ?? 0;
  if (!Number.isFinite(hi) || hi < 0) hi = 0;
  hi = Math.trunc(hi);

  const coerceOrReport = (raw: string): string => {
    const { sequence, coerced } = coerceBaseSequence(raw);
    if (coerced > 0) {
      notes.push(`Input contained ${coerced} non-ATCG character(s); coerced them to A to preserve sequence coordinates.`);
    }
    return sequence;
  };

  const makeEvent = (
    type: MutationEvent['type'],
    start: number,
    length: number,
    summary: string
  ): MutationEvent => ({
    type,
    chromosomeId: chrom.id,
    start,
    length,
    generation: genome.generation,
    cause: 'player',
    lethal: false,
    neutral: false,
    summary
  });

  if (edit.type === 'append-cassette' && hi >= chrom.homologs.length && chrom.homologs.length < MAX_PLOIDY) {
    const baseCopy = chrom.homologs[0] ?? 'ATGATG';
    while (chrom.homologs.length <= hi && chrom.homologs.length < MAX_PLOIDY) {
      chrom.homologs.push(baseCopy);
    }
    if (hi >= chrom.homologs.length) hi = chrom.homologs.length - 1;
    notes.push(`Created new homolog slot ${hi} on ${chrom.id} before appending cassette.`);
  }

  if (hi < 0 || hi >= chrom.homologs.length) {
    notes.push(`Homolog index ${hi} is out of range for ${chrom.id} (homologs: ${chrom.homologs.length}); no edit applied.`);
    return { genome: next, events, notes };
  }

  const beforeSeq = chrom.homologs[hi]!;
  let afterSeq = beforeSeq;
  const editsForClassify: InternalEditInfo[] = [];

  const pushInfo = (ev: MutationEvent, start: number, end: number, lengthDelta: number, isPoint: boolean) => {
    events.push(ev);
    editsForClassify.push({ event: ev, homologIndex: hi, originalStart: start, originalEnd: end, lengthDelta, isPoint });
  };

  if (edit.type === 'set-base') {
    const value = coerceOrReport(edit.value ?? 'A');
    const insert = value.length > 0 ? value : 'A';
    const pos = clamp(Math.round(finiteOr(edit.position, 0)), 0, beforeSeq.length - 1);
    const end = Math.min(beforeSeq.length, pos + insert.length);
    afterSeq = beforeSeq.slice(0, pos) + insert + beforeSeq.slice(end);
    notes.push(`Set base(s) at position ${pos} on ${chrom.id} homolog ${hi}: '${beforeSeq.slice(pos, end)}' -> '${insert}'.`);
    pushInfo(makeEvent('substitution', pos, insert.length, `Manual base set ${beforeSeq.slice(pos, end)}->${insert} at ${pos}`), pos, end, insert.length - (end - pos), insert.length === 1);
  } else if (edit.type === 'replace-range') {
    const rawValue = edit.value ?? edit.segment ?? '';
    const { sequence: value, coerced } = coerceBaseSequence(rawValue);
    if (coerced > 0) notes.push(`Coerced ${coerced} invalid base character(s) in replacement range to A.`);
    const start = clamp(Math.round(finiteOr(edit.position, 0)), 0, beforeSeq.length);
    const end = clamp(Math.round(finiteOr(edit.end, start)), start, beforeSeq.length);
    afterSeq = beforeSeq.slice(0, start) + value + beforeSeq.slice(end);
    const oldLen = end - start;
    const type: MutationEvent['type'] = value.length === oldLen ? 'substitution' : value.length > oldLen ? 'insertion' : 'deletion';
    notes.push(`Replaced range ${start}..${end} (${oldLen} bp: '${beforeSeq.slice(start, end)}') with ${value.length} bp ('${value}') on homolog ${hi}.`);
    pushInfo(makeEvent(type, start, value.length || oldLen, `Manual range replacement ${oldLen} bp -> ${value.length} bp at ${start}..${end}`), start, end, value.length - oldLen, type === 'substitution' && oldLen === 1 && value.length === 1);
  } else if (edit.type === 'insert') {
    const value = coerceOrReport(edit.value ?? edit.segment ?? '');
    if (value.length === 0) {
      notes.push('Insert edit had an empty value; nothing was inserted.');
    } else {
      const pos = clamp(Math.round(finiteOr(edit.position, beforeSeq.length)), 0, beforeSeq.length);
      afterSeq = beforeSeq.slice(0, pos) + value + beforeSeq.slice(pos);
      const frameshift = value.length % 3 !== 0;
      notes.push(`Inserted ${value.length} bp at position ${pos} on homolog ${hi}${frameshift ? ' (length not divisible by 3: causes frameshift inside overlapping coding sequences)' : ' (in-frame multiple of 3 bp)'}.`);
      pushInfo(makeEvent('insertion', pos, value.length, `Manual insertion of ${value.length} bp at ${pos}`), pos, pos, value.length, false);
    }
  } else if (edit.type === 'delete') {
    const start = clamp(Math.round(finiteOr(edit.position, 0)), 0, beforeSeq.length);
    const end = clamp(Math.round(finiteOr(edit.end, start + 1)), start, beforeSeq.length);
    const deletedLen = end - start;
    if (deletedLen === 0) {
      notes.push('Delete range was empty; nothing was removed.');
    } else {
      afterSeq = beforeSeq.slice(0, start) + beforeSeq.slice(end);
      const frameshift = deletedLen % 3 !== 0;
      notes.push(`Deleted ${deletedLen} bp (${start}..${end}: '${beforeSeq.slice(start, end)}') on homolog ${hi}${frameshift ? ' (length not divisible by 3: reading frame shifts downstream of edit)' : ' (in-frame deletion)'}.`);
      pushInfo(makeEvent('deletion', start, deletedLen, `Manual deletion of ${deletedLen} bp at ${start}..${end}`), start, end, -deletedLen, false);
    }
  } else if (edit.type === 'append-cassette') {
    const raw = edit.segment ?? edit.value ?? '';
    let segment = coerceOrReport(raw);
    if (segment.length === 0) {
      segment = encodeGeneSegment({
        instructions: [{ opcode: GENE_OPCODES.METABOLIZE, target: 0, operand: 0.5 }],
        promoterStrength: 0.5,
        trigger: 'nutrient'
      });
      notes.push('No segment supplied; appended a default nutrient-triggered metabolic cassette.');
    }
    const spacer = 'GCGCGC';
    afterSeq = beforeSeq + spacer + segment;
    notes.push(`Appended ${segment.length} bp cassette to end of ${chrom.id} homolog ${hi} after a 6 bp non-coding spacer.`);
    pushInfo(makeEvent('insertion', beforeSeq.length, segment.length + spacer.length, `Manual append-cassette of ${segment.length} bp to ${chrom.id} homolog ${hi}`), beforeSeq.length, beforeSeq.length, spacer.length + segment.length, false);
  } else if (edit.type === 'replace-homolog') {
    const value = coerceOrReport(edit.value ?? edit.segment ?? '');
    afterSeq = value;
    notes.push(`Replaced entire homolog ${hi} of ${chrom.id}: ${beforeSeq.length} bp -> ${afterSeq.length} bp.`);
    pushInfo(makeEvent('substitution', 0, Math.max(beforeSeq.length, afterSeq.length), `Manual whole-homolog replacement (${beforeSeq.length} -> ${afterSeq.length} bp)`), 0, beforeSeq.length, afterSeq.length - beforeSeq.length, false);
  }

  chrom.homologs[hi] = afterSeq;
  classifyHomologEdits(beforeSeq, afterSeq, chrom.id, editsForClassify);
  summarizeSequenceChangeNotes(genome, next, chrom.id, hi, beforeSeq, afterSeq, notes);

  return { genome: next, events, notes };
}

export function injectBlueprintIntoGenome(
  genome: Genome,
  blueprint: GeneCardBlueprint,
  chromosomeId: string,
  targetHomolog: number | 'all' = 'all'
): { genome: Genome; addedRange: { start: number; end: number } } {
  const next = cloneGenome(genome);
  let chrom = next.chromosomes.find((c) => c.id === chromosomeId);
  if (!chrom) chrom = next.chromosomes[0];
  if (!chrom) {
    chrom = { id: chromosomeId || 'ch_injected', label: 'Injected chromosome', homologs: [''] };
    next.chromosomes.push(chrom);
  }

  const segment = coerceBaseSequence(blueprint.dnaSegment).sequence;
  const spacer = 'GCGCGC';
  const insertion = spacer + segment;

  const targets: number[] = [];
  if (targetHomolog === 'all') {
    for (let i = 0; i < chrom.homologs.length; i += 1) targets.push(i);
    if (targets.length === 0) targets.push(0);
  } else {
    let idx = Number.isFinite(targetHomolog) ? Math.trunc(targetHomolog) : 0;
    if (idx < 0) idx = 0;
    while (chrom.homologs.length <= idx && chrom.homologs.length < MAX_PLOIDY) {
      chrom.homologs.push(chrom.homologs[0] ?? '');
    }
    if (idx >= chrom.homologs.length) idx = Math.max(0, chrom.homologs.length - 1);
    targets.push(idx);
  }

  let addedRange = { start: 0, end: 0 };
  for (let t = 0; t < targets.length; t += 1) {
    const hi = targets[t]!;
    const oldLen = chrom.homologs[hi]?.length ?? 0;
    const current = chrom.homologs[hi] ?? '';
    chrom.homologs[hi] = current + insertion;
    if (t === 0) addedRange = { start: oldLen, end: oldLen + insertion.length };
  }

  return { genome: next, addedRange };
}

const MACRO_TARGET_TRAITS: Record<string, string[]> = {
  metabolism: ['metabolism', 'sugarSynthesis', 'lipidSynthesis', 'chemosynthesis'],
  size: ['growth', 'structuralDensity', 'storageCapacity'],
  division: ['division', 'growth', 'differentiation'],
  adhesion: ['adhesion', 'extracellularMatrix', 'cooperation'],
  motility: ['motilityFlagella', 'motilityCilia', 'motilityMuscle', 'hydrodynamicShape'],
  defense: ['armor', 'antitoxin', 'detox', 'immuneStrength'],
  sensory: ['lightSensitivity', 'chemoSensitivity', 'touchSensitivity'],
  reproduction: ['matingDrive', 'courtshipDisplay', 'offspringInvestment', 'crossoverRate'],
  repair: ['repair', 'germlineFidelity', 'ploidyStability', 'detox'],
  longevity: ['longevity', 'repair', 'cancerSuppression', 'germlineFidelity']
};

const MACRO_SIDE_EFFECT_TRAITS: Record<string, { trait: string; sign: number; label: string }> = {
  metabolism: { trait: 'hungerDrive', sign: 1, label: 'increased metabolic throughput stimulates appetite/hunger drive' },
  size: { trait: 'motilityFlagella', sign: -1, label: 'larger structural investment imposes drag on swimming flagella' },
  division: { trait: 'cancerSuppression', sign: -1, label: 'accelerated cell-cycle signaling suppresses anti-tumor checkpoints' },
  adhesion: { trait: 'motilityFlagella', sign: -1, label: 'stronger adhesion matrix restricts flagellar swimming freedom' },
  motility: { trait: 'storageCapacity', sign: -1, label: 'muscle and flagellar energy allocation diverts storage reserves' },
  defense: { trait: 'growth', sign: -1, label: 'armor and immune protein synthesis divert resources from growth' },
  sensory: { trait: 'fearResponse', sign: 1, label: 'heightened sensory acuity increases vigilance and fear response' },
  reproduction: { trait: 'longevity', sign: -1, label: 'reproductive investment trades off against somatic longevity' },
  repair: { trait: 'division', sign: -1, label: 'DNA repair checkpoints slow the cell division cycle' },
  longevity: { trait: 'division', sign: -1, label: 'longevity maintenance pathways prioritize quiescence over division' }
};

interface DnaPatch {
  chromIdx: number;
  homIdx: number;
  position: number;
  before: string;
  after: string;
  reason: string;
}

function applyPatchesToGenome(genome: Genome, patches: DnaPatch[]): Genome {
  const out = cloneGenome(genome);
  const seen = new Set<string>();
  const ordered = [...patches].sort((a, b) => b.position - a.position);
  for (const p of ordered) {
    const key = `${p.chromIdx}:${p.homIdx}:${p.position}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const homologs = out.chromosomes[p.chromIdx]!.homologs;
    const seq = homologs[p.homIdx]!;
    if (seq.slice(p.position, p.position + p.before.length) !== p.before) continue;
    homologs[p.homIdx] = seq.slice(0, p.position) + p.after + seq.slice(p.position + p.before.length);
  }
  return out;
}

function instructionDiffPatches(
  chromIdx: number,
  chromId: string,
  homIdx: number,
  absInstructionStart: number,
  oldBlock: string,
  newBlock: string,
  reason: string
): DnaPatch[] {
  const patches: DnaPatch[] = [];
  for (let offset = 0; offset < INSTRUCTION_BASE_LENGTH; offset += 3) {
    const b = oldBlock.slice(offset, offset + 3);
    const a = newBlock.slice(offset, offset + 3);
    if (b !== a) {
      patches.push({
        chromIdx,
        homIdx,
        position: absInstructionStart + offset,
        before: b,
        after: a,
        reason: `${reason} (homolog ${homIdx})`
      });
    }
  }
  void chromId;
  return patches;
}

function findInstructionRelevance(inst: GeneInstruction, traitSet: Set<number>): number {
  const op = clamp(finiteOr(inst.operand, 0), -1, 1);
  const opcode = inst.opcode & 63;
  if (opcode >= GENE_OPCODES.SET_TRAIT && opcode <= GENE_OPCODES.MIN_TRAIT) {
    const idx = ((Math.trunc(inst.target) % 64) + 64) % 64 % TRAIT_NAMES.length;
    return traitSet.has(idx) ? 2 + Math.abs(op) : 0;
  }
  const effects = OPCODE_TRAIT_EFFECTS[opcode] ?? [];
  let score = 0;
  for (const [name, coeff] of effects) {
    const idx = traitIndexByName(name);
    if (idx >= 0 && traitSet.has(idx)) score += coeff * (op >= 0 ? 0.5 + op * 0.5 : 0.6);
  }
  return score;
}

function nextStrengthBases(currentBases: string, direction: number): string {
  const sorted = [...PROMOTER_STRENGTH_TABLE].sort((a, b) => a[1] - b[1]);
  const curIdx = sorted.findIndex((entry) => entry[0] === currentBases);
  const idx = curIdx >= 0 ? curIdx : 7;
  const nextIdx = clamp(idx + (direction > 0 ? 2 : -2), 0, sorted.length - 1);
  return sorted[nextIdx]![0];
}

function rewriteInstructionToAddTrait(
  patches: DnaPatch[],
  usedPositions: Set<string>,
  chromIdx: number,
  homIdx: number,
  homologSeq: string,
  gene: DecodedGene,
  instIdx: number,
  traitIdx: number,
  operand: number,
  reason: string
): boolean {
  if (instIdx < 0 || instIdx >= gene.instructions.length) return false;
  const absStart = gene.start + CODING_SEQUENCE_OFFSET + instIdx * INSTRUCTION_BASE_LENGTH;
  for (let o = 0; o < 9; o += 3) {
    if (usedPositions.has(`${chromIdx}:${homIdx}:${absStart + o}`)) return false;
  }
  const oldBlock = homologSeq.slice(absStart, absStart + 9);
  if (oldBlock.length !== 9) return false;
  const newInst: GeneInstruction = {
    opcode: GENE_OPCODES.ADD_TRAIT,
    target: traitIdx,
    operand: clamp(Math.round(operand * 32) / 32, -1, 0.96875)
  };
  const newBlock = encodeInstructionToBases(newInst);
  for (let o = 0; o < 9; o += 3) usedPositions.add(`${chromIdx}:${homIdx}:${absStart + o}`);
  patches.push(...instructionDiffPatches(chromIdx, '', homIdx, absStart, oldBlock, newBlock, reason));
  return true;
}

export function applyMacroAdjustment(
  genome: Genome,
  input: MacroAdjustmentInput,
  rng: RandomSource
): MacroAdjustmentOutput {
  const out = cloneGenome(genome);
  const delta = clamp(finiteOr(input.delta, 0), -1, 1);
  if (Math.abs(delta) < 1e-9) return { genome: out, appliedEdits: [], sideEffects: [] };

  const targetNames = MACRO_TARGET_TRAITS[input.kind] ?? ['metabolism'];
  const traitIndices = targetNames.map(traitIndexByName).filter((idx) => idx >= 0);
  const primaryTraitIdx = traitIndices[0] ?? 0;
  const traitSet = new Set(traitIndices);
  const primaryTraitName = TRAIT_NAMES[primaryTraitIdx] ?? 'metabolism';

  const beforeExpr = expressGenome(genome);

  interface GeneRef {
    chromIdx: number;
    chromId: string;
    homIdx: number;
    gene: DecodedGene;
    homologSeq: string;
    relevance: number;
  }
  const geneRefs: GeneRef[] = [];
  for (let ci = 0; ci < out.chromosomes.length; ci += 1) {
    const chrom = out.chromosomes[ci]!;
    for (let hi = 0; hi < chrom.homologs.length; hi += 1) {
      const seq = chrom.homologs[hi]!;
      for (const gene of findAndDecodeGenes(seq, chrom.id)) {
        let relevance = 0;
        for (const inst of gene.instructions) relevance = Math.max(relevance, findInstructionRelevance(inst, traitSet));
        geneRefs.push({ chromIdx: ci, chromId: chrom.id, homIdx: hi, gene, homologSeq: seq, relevance });
      }
    }
  }

  const patches: DnaPatch[] = [];
  const usedPositions = new Set<string>();
  const isFree = (ci: number, hi: number, pos: number, len: number) => {
    for (let o = 0; o < len; o += 1) if (usedPositions.has(`${ci}:${hi}:${pos + o}`)) return false;
    return true;
  };
  const markUsed = (ci: number, hi: number, pos: number, len: number) => {
    for (let o = 0; o < len; o += 1) usedPositions.add(`${ci}:${hi}:${pos + o}`);
  };

  const orderedRefs = [...geneRefs]
    .map((r) => ({ ...r, jitter: rng.next() }))
    .sort((a, b) => b.relevance - a.relevance || a.jitter - b.jitter);
  const nonEmptyRefs = orderedRefs.filter((r) => r.gene.instructions.length > 0);

  const applyDirectedTraitEdits = (tIdx: number, count: number, operand: number, reasonPrefix: string): number => {
    let applied = 0;
    const qOperand = clamp(Math.round(operand * 32) / 32, -1, 0.96875);
    const singleSet = new Set([tIdx]);
    const refOrder = nonEmptyRefs
      .map((r) => {
        let tr = 0;
        for (const inst of r.gene.instructions) tr = Math.max(tr, findInstructionRelevance(inst, singleSet));
        return { ref: r, tr };
      })
      .sort((a, b) => b.tr - a.tr || a.ref.chromIdx - b.ref.chromIdx || a.ref.homIdx - b.ref.homIdx);

    for (const { ref } of refOrder) {
      const indices = ref.gene.instructions.map((inst, i) => {
        const isTraitOp = inst.opcode >= GENE_OPCODES.SET_TRAIT && inst.opcode <= GENE_OPCODES.MIN_TRAIT;
        const instTraitIdx = ((Math.trunc(inst.target) % 64) + 64) % 64 % TRAIT_NAMES.length;
        const rank = isTraitOp && instTraitIdx === tIdx
          ? 0
          : findInstructionRelevance(inst, traitSet) === 0
            ? 1
            : 2;
        return { i, rank };
      }).sort((a, b) => a.rank - b.rank || a.i - b.i);

      for (const { i } of indices) {
        const ok = rewriteInstructionToAddTrait(
          patches,
          usedPositions,
          ref.chromIdx,
          ref.homIdx,
          ref.homologSeq,
          ref.gene,
          i,
          tIdx,
          qOperand,
          `${reasonPrefix} (homolog ${ref.homIdx})`
        );
        if (ok) {
          applied += 1;
          break;
        }
      }
      if (applied >= count) break;
    }
    return applied;
  };

  applyDirectedTraitEdits(
    primaryTraitIdx,
    Math.min(6, Math.max(2, Math.round(2 + Math.abs(delta) * 3))),
    delta * 0.75,
    `Macro ${input.kind} coding substitution targeting ${primaryTraitName}`
  );

  for (const secondaryIdx of traitIndices.slice(1)) {
    applyDirectedTraitEdits(secondaryIdx, 2, delta * 0.4, `Macro ${input.kind} secondary coding tuning on ${TRAIT_NAMES[secondaryIdx]!}`);
  }

  const promoterRefs = orderedRefs.filter((r) => r.relevance > 0).slice(0, 3);
  for (const ref of promoterRefs) {
    const pos = ref.gene.start + PROMOTER_STRENGTH_OFFSET;
    if (!isFree(ref.chromIdx, ref.homIdx, pos, 2)) continue;
    const before = ref.homologSeq.slice(pos, pos + 2);
    const after = nextStrengthBases(before, delta);
    if (before === after || before.length !== 2) continue;
    markUsed(ref.chromIdx, ref.homIdx, pos, 2);
    patches.push({
      chromIdx: ref.chromIdx,
      homIdx: ref.homIdx,
      position: pos,
      before,
      after,
      reason: `Macro ${input.kind} promoter strength ${delta > 0 ? 'upregulation' : 'downregulation'} (homolog ${ref.homIdx})`
    });
  }

  const sideSpec = MACRO_SIDE_EFFECT_TRAITS[input.kind];
  if (sideSpec) {
    const sideIdx = traitIndexByName(sideSpec.trait);
    if (sideIdx >= 0) {
      applyDirectedTraitEdits(
        sideIdx,
        1,
        sideSpec.sign * delta * 0.45,
        `Pleiotropic off-target base substitution affecting ${sideSpec.trait}`
      );
    }
  }

  const avgTargetTrait = (expr: ReturnType<typeof expressGenome>): number => {
    let sum = 0;
    for (const idx of traitIndices) sum += expr.traits.values[idx] ?? 0;
    return traitIndices.length > 0 ? sum / traitIndices.length : (expr.traits.values[primaryTraitIdx] ?? 0);
  };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const checkExpr = expressGenome(applyPatchesToGenome(genome, patches));
    const primChange = (checkExpr.traits.values[primaryTraitIdx] ?? 0) - (beforeExpr.traits.values[primaryTraitIdx] ?? 0);
    const meanChange = avgTargetTrait(checkExpr) - avgTargetTrait(beforeExpr);
    const primOk = delta > 0 ? primChange > 0.025 : primChange < -0.025;
    const meanOk = delta > 0 ? meanChange > 0.01 : meanChange < -0.01;
    if (primOk && meanOk) break;
    applyDirectedTraitEdits(
      primaryTraitIdx,
      4,
      delta * 0.85,
      `Macro ${input.kind} reinforcing coding substitution on ${primaryTraitName}`
    );
    if (!meanOk) {
      for (const secondaryIdx of traitIndices.slice(1)) {
        applyDirectedTraitEdits(secondaryIdx, 1, delta * 0.4, `Macro ${input.kind} reinforcing secondary trait ${TRAIT_NAMES[secondaryIdx]!}`);
      }
    }
  }

  const finalGenome = applyPatchesToGenome(genome, patches);
  const afterFinalExpr = expressGenome(finalGenome);

  const sideEffects: string[] = [];

  if (sideSpec) {
    const sideIdx = traitIndexByName(sideSpec.trait);
    if (sideIdx >= 0) {
      const beforeV = beforeExpr.traits.values[sideIdx] ?? 0;
      const afterV = afterFinalExpr.traits.values[sideIdx] ?? 0;
      if (Math.abs(afterV - beforeV) > 0.001) {
        sideEffects.push(
          `Pleiotropic side effect on ${sideSpec.trait}: ${beforeV.toFixed(3)} -> ${afterV.toFixed(3)} (${sideSpec.label}).`
        );
      }
    }
  }
  const targetSetNames = new Set(targetNames);
  const offTargetChanges: string[] = [];
  for (let i = 0; i < TRAIT_NAMES.length; i += 1) {
    const name = TRAIT_NAMES[i]!;
    if (targetSetNames.has(name) || (sideSpec && name === sideSpec.trait)) continue;
    const diff = (afterFinalExpr.traits.values[i] ?? 0) - (beforeExpr.traits.values[i] ?? 0);
    if (Math.abs(diff) >= 0.015) offTargetChanges.push(`${name} ${diff > 0 ? '+' : ''}${diff.toFixed(3)}`);
  }
  if (offTargetChanges.length > 0) {
    sideEffects.push(`Additional emergent off-target trait shifts: ${offTargetChanges.slice(0, 3).join(', ')}.`);
  }
  if (Math.abs(afterFinalExpr.expressionCost - beforeExpr.expressionCost) > 0.01) {
    sideEffects.push(
      `Total protein expression cost shifted from ${beforeExpr.expressionCost.toFixed(2)} to ${afterFinalExpr.expressionCost.toFixed(2)}.`
    );
  }
  if (sideEffects.length === 0) {
    sideEffects.push('Macro base substitutions also perturbed non-target codons and promoter motifs (pleiotropic noise).');
  }

  const appliedEdits: AppliedEditRecord[] = [];
  const finalPatches = [...patches].sort((a, b) => a.chromIdx - b.chromIdx || a.homIdx - b.homIdx || a.position - b.position);
  const seenOut = new Set<string>();
  for (const p of finalPatches) {
    const key = `${p.chromIdx}:${p.homIdx}:${p.position}`;
    if (seenOut.has(key)) continue;
    seenOut.add(key);
    const origSeq = genome.chromosomes[p.chromIdx]!.homologs[p.homIdx]!;
    const actualBefore = origSeq.slice(p.position, p.position + p.before.length);
    if (actualBefore !== p.before) continue;
    appliedEdits.push({
      chromosomeId: genome.chromosomes[p.chromIdx]!.id,
      position: p.position,
      before: p.before,
      after: p.after,
      reason: p.reason
    });
  }

  return { genome: finalGenome, appliedEdits, sideEffects };
}
