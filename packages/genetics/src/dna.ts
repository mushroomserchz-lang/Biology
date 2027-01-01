import { STANDARD_CODON_TABLE } from '@biology/shared';
import type { DecodedGene, GeneInstruction, ProteinAnalysis, TriggerKind } from '@biology/shared';
import { summarizeInstructions } from './program';
import { clamp, hash8, round4 } from './utils';

export const PROMOTER_MOTIF = 'TATA';
export const PROMOTER_MOTIF_OFFSET = 0;
export const PROMOTER_MOTIF_LENGTH = 4;

export const PROMOTER_STRENGTH_OFFSET = PROMOTER_MOTIF_OFFSET + PROMOTER_MOTIF_LENGTH; // 4
export const PROMOTER_STRENGTH_LENGTH = 2;

export const TRIGGER_CODON_OFFSET = PROMOTER_STRENGTH_OFFSET + PROMOTER_STRENGTH_LENGTH; // 6
export const TRIGGER_CODON_LENGTH = 3;

export const PROMOTER_SPACER_SEQUENCE = 'GCGCGC';
export const PROMOTER_SPACER_OFFSET = TRIGGER_CODON_OFFSET + TRIGGER_CODON_LENGTH; // 9
export const PROMOTER_SPACER_LENGTH = PROMOTER_SPACER_SEQUENCE.length; // 6

export const START_CODON = 'ATG';
export const START_CODON_OFFSET = PROMOTER_SPACER_OFFSET + PROMOTER_SPACER_LENGTH; // 15
export const START_CODON_LENGTH = 3;

export const GENE_PREFIX_LENGTH = START_CODON_OFFSET + START_CODON_LENGTH; // 18 bp = 6 codons
export const CODING_SEQUENCE_OFFSET = GENE_PREFIX_LENGTH; // 18

export const STOP_CODON = 'TAA';
export const STOP_CODON_LENGTH = 3;
export const TERMINATOR_SEQUENCE = 'TTGCA';
export const TERMINATOR_LENGTH = TERMINATOR_SEQUENCE.length; // 5
export const SUFFIX_LENGTH = STOP_CODON_LENGTH + TERMINATOR_LENGTH; // 8

export const INSTRUCTION_CODON_COUNT = 3;
export const INSTRUCTION_BASE_LENGTH = INSTRUCTION_CODON_COUNT * 3; // 9 bp
export const MAX_GENE_INSTRUCTIONS = 360;
export const MAX_GENE_CODING_LENGTH = MAX_GENE_INSTRUCTIONS * INSTRUCTION_BASE_LENGTH;

const QUATERNARY_DIGITS = ['A', 'C', 'G', 'T'] as const;
const BASE4_VALUES: Record<string, number> = { A: 0, C: 1, G: 2, T: 3 };

export const PROMOTER_STRENGTH_TABLE: ReadonlyArray<readonly [string, number]> = [
  ['AA', 1.0],
  ['AC', 0.95],
  ['AG', 0.9],
  ['AT', 0.85],
  ['CA', 0.82],
  ['CC', 0.79],
  ['CG', 0.77],
  ['CT', 0.75],
  ['GA', 0.66],
  ['GC', 0.58],
  ['GT', 0.5],
  ['TA', 0.44],
  ['TC', 0.39],
  ['TG', 0.33],
  ['GG', 0.28],
  ['TT', 0.2]
];

export const TRIGGER_TO_CODON: Record<TriggerKind, string> = {
  constitutive: 'AAA',
  nutrient: 'GCT',
  light: 'GTT',
  temperature: 'GGT',
  toxin: 'TGT',
  crowding: 'AGC',
  damage: 'AGT'
};

export const CODON_TO_TRIGGER: Record<string, TriggerKind> = Object.fromEntries(
  Object.entries(TRIGGER_TO_CODON).map(([kind, codon]) => [codon, kind as TriggerKind])
);

export function validateBaseSequence(value: string): { valid: boolean; normalized: string; error: string | null } {
  const normalized = String(value ?? '').trim().toUpperCase();
  if (!/^[ATCG]*$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Sequence must contain only A, T, C, or G bases after trimming whitespace'
    };
  }
  return { valid: true, normalized, error: null };
}

export function coerceBaseSequence(value: string): { sequence: string; coerced: number } {
  const upper = String(value ?? '').replace(/\s+/g, '').toUpperCase();
  let coerced = 0;
  let out = '';
  for (let i = 0; i < upper.length; i += 1) {
    const ch = upper[i]!;
    if (ch === 'A' || ch === 'T' || ch === 'C' || ch === 'G') out += ch;
    else {
      out += 'A';
      coerced += 1;
    }
  }
  return { sequence: out, coerced };
}

export function reverseComplement(sequence: string): string {
  const map: Record<string, string> = { A: 'T', T: 'A', C: 'G', G: 'C' };
  const upper = sequence.toUpperCase();
  let out = '';
  for (let i = upper.length - 1; i >= 0; i -= 1) {
    out += map[upper[i]!] ?? 'N';
  }
  return out;
}

export function encodeProtein(codingSequence: string): string {
  const seq = codingSequence.toUpperCase();
  let out = '';
  for (let i = 0; i + 3 <= seq.length; i += 3) {
    const codon = seq.slice(i, i + 3);
    out += STANDARD_CODON_TABLE[codon] ?? 'X';
  }
  return out;
}

const HYDROPHOBIC = new Set(['I', 'V', 'L', 'F', 'C', 'M', 'A', 'W', 'Y']);
const CHARGED = new Set(['D', 'E', 'K', 'R', 'H']);
const POLAR_UNCHARGED = new Set(['S', 'T', 'N', 'Q', 'Y', 'C']);

export function analyzeProtein(aminoAcids: string): ProteinAnalysis {
  const upper = aminoAcids.toUpperCase();
  let stopCount = 0;
  for (let i = 0; i < upper.length; i += 1) if (upper[i] === '*') stopCount += 1;
  const clean = upper.replace(/\*/g, '');
  const length = clean.length;
  if (length === 0) {
    return {
      length: 0,
      hydrophobicFraction: 0,
      chargedFraction: 0,
      polarityIndex: 0,
      stability: 0.08,
      foldingEfficiency: 0.15
    };
  }
  let hydro = 0;
  let charged = 0;
  let polar = 0;
  let flex = 0;
  let maxChargeRun = 1;
  let run = 0;
  let prevCharged = false;
  for (let i = 0; i < length; i += 1) {
    const aa = clean[i]!;
    const isCharged = CHARGED.has(aa);
    if (HYDROPHOBIC.has(aa)) hydro += 1;
    if (isCharged) charged += 1;
    if (POLAR_UNCHARGED.has(aa)) polar += 1;
    if (aa === 'G' || aa === 'P') flex += 1;
    if (isCharged && prevCharged) {
      run += 1;
      if (run > maxChargeRun) maxChargeRun = run;
    } else {
      run = isCharged ? 1 : 0;
    }
    prevCharged = isCharged;
  }

  const hydrophobicFraction = hydro / length;
  const chargedFraction = charged / length;
  const polarityIndex = (polar + charged * 0.8) / length;

  const lengthFactor = length < 8 ? length / 8 : length > 120 ? Math.max(0.45, 1 - (length - 120) / 400) : 1;
  const hydroBalance = 1 - Math.min(1, Math.abs(hydrophobicFraction - 0.42) * 1.7);
  const chargeBalance = 1 - Math.min(1, Math.abs(chargedFraction - 0.25) * 1.5);
  const chargeClusterPenalty = Math.min(0.2, (maxChargeRun - 1) * 0.05);
  const flexPenalty = Math.max(0, flex / length - 0.28) * 0.8;
  const stopFraction = stopCount / Math.max(1, stopCount + length);
  const stopPenalty = stopFraction * 1.6;

  const stability = clamp(
    lengthFactor * (0.45 * hydroBalance + 0.35 * chargeBalance + 0.2 - chargeClusterPenalty - flexPenalty - stopPenalty * 0.5),
    0,
    1
  );
  const foldingEfficiency = clamp(lengthFactor * (0.25 + 0.72 * stability) - chargeClusterPenalty * 0.5 - stopPenalty * 0.25, 0.05, 1);

  return {
    length,
    hydrophobicFraction: round4(hydrophobicFraction),
    chargedFraction: round4(chargedFraction),
    polarityIndex: round4(polarityIndex),
    stability: round4(stability),
    foldingEfficiency: round4(foldingEfficiency)
  };
}

function encodeSixBitCodon(value6: number): string {
  const v = value6 & 63;
  return QUATERNARY_DIGITS[(v >> 4) & 3]! + QUATERNARY_DIGITS[(v >> 2) & 3]! + QUATERNARY_DIGITS[v & 3]!;
}

function decodeSixBitCodon(codon: string): number {
  const d0 = BASE4_VALUES[codon[0] ?? ''] ?? 0;
  const d1 = BASE4_VALUES[codon[1] ?? ''] ?? 0;
  const d2 = BASE4_VALUES[codon[2] ?? ''] ?? 0;
  return d0 * 16 + d1 * 4 + d2;
}

export function encodeInstructionToBases(instruction: GeneInstruction): string {
  const opcode = (Number.isFinite(instruction.opcode) ? Math.trunc(instruction.opcode) : 0) & 63;
  const target = (Number.isFinite(instruction.target) ? Math.trunc(instruction.target) : 0) & 63;
  const rawOperand = Number.isFinite(instruction.operand) ? instruction.operand : 0;
  const operandCode = clamp(Math.round(rawOperand * 32), -32, 31) + 32;
  // 18-bit word: [ opcode:6 | target:6 | operandCode:6 ], packed into 3 base-4 codons (6 bits each).
  const word = opcode * 4096 + target * 64 + operandCode;
  const c0 = (word >> 12) & 63;
  const c1 = (word >> 6) & 63;
  const c2 = word & 63;
  return encodeSixBitCodon(c0) + encodeSixBitCodon(c1) + encodeSixBitCodon(c2);
}

export function decodeInstructionFromBases(block9: string): GeneInstruction {
  const seq = block9.toUpperCase();
  const c0 = decodeSixBitCodon(seq.slice(0, 3));
  const c1 = decodeSixBitCodon(seq.slice(3, 6));
  const c2 = decodeSixBitCodon(seq.slice(6, 9));
  const word = (c0 & 63) * 4096 + (c1 & 63) * 64 + (c2 & 63);
  const opcode = (word >> 12) & 63;
  const target = (word >> 6) & 63;
  const operandCode = word & 63;
  return { opcode, target, operand: (operandCode - 32) / 32 };
}

export function encodeInstructionsToCodingSequence(instructions: GeneInstruction[]): string {
  let out = '';
  for (const inst of instructions) out += encodeInstructionToBases(inst);
  return out;
}

export function decodeCodingSequenceToInstructions(codingSequence: string): GeneInstruction[] {
  const seq = codingSequence.toUpperCase();
  const out: GeneInstruction[] = [];
  for (let i = 0; i + INSTRUCTION_BASE_LENGTH <= seq.length; i += INSTRUCTION_BASE_LENGTH) {
    out.push(decodeInstructionFromBases(seq.slice(i, i + INSTRUCTION_BASE_LENGTH)));
  }
  return out;
}

export function promoterStrengthToBases(strength: number): string {
  const target = clamp(Number.isFinite(strength) ? strength : 0.75, 0, 1);
  let best = PROMOTER_STRENGTH_TABLE[0]!;
  let bestDist = Math.abs(best[1] - target);
  for (const entry of PROMOTER_STRENGTH_TABLE) {
    const dist = Math.abs(entry[1] - target);
    if (dist < bestDist - 1e-9) {
      best = entry;
      bestDist = dist;
    }
  }
  return best[0];
}

export function basesToPromoterStrength(bases: string): number {
  const key = bases.toUpperCase();
  const found = PROMOTER_STRENGTH_TABLE.find((entry) => entry[0] === key);
  if (found) return found[1];
  if (key.length !== 2) return 0.5;
  const d0 = BASE4_VALUES[key[0]!] ?? 0;
  const d1 = BASE4_VALUES[key[1]!] ?? 0;
  return round4(1 - ((d0 * 4 + d1) / 15) * 0.8);
}

export function encodeGeneSegment(input: {
  instructions: GeneInstruction[];
  promoterStrength?: number;
  trigger?: TriggerKind;
}): string {
  const list = input.instructions.length > 0 ? input.instructions : [{ opcode: 0, target: 0, operand: 0 }];
  const strengthBases = promoterStrengthToBases(input.promoterStrength ?? 0.75);
  const trigger = input.trigger && TRIGGER_TO_CODON[input.trigger] ? input.trigger : 'constitutive';
  const triggerCodon = TRIGGER_TO_CODON[trigger];
  const coding = encodeInstructionsToCodingSequence(list);
  return (
    PROMOTER_MOTIF +
    strengthBases +
    triggerCodon +
    PROMOTER_SPACER_SEQUENCE +
    START_CODON +
    coding +
    STOP_CODON +
    TERMINATOR_SEQUENCE
  );
}

export const encodeGeneCassette = encodeGeneSegment;

export function findAndDecodeGenes(sequence: string, chromosomeId: string): DecodedGene[] {
  const seq = sequence.toUpperCase();
  const seqLen = seq.length;
  const genes: DecodedGene[] = [];
  let cursor = 0;

  while (cursor + GENE_PREFIX_LENGTH <= seqLen) {
    const pos = seq.indexOf(PROMOTER_MOTIF, cursor);
    if (pos < 0 || pos + GENE_PREFIX_LENGTH > seqLen) break;
    if (!seq.startsWith(START_CODON, pos + START_CODON_OFFSET)) {
      cursor = pos + 1;
      continue;
    }

    const codingStart = pos + CODING_SEQUENCE_OFFSET;
    let chosenCodingEnd = -1;
    let chosenGeneEnd = -1;
    let firstBareStop = -1;

    for (let len = INSTRUCTION_BASE_LENGTH; len <= MAX_GENE_CODING_LENGTH; len += INSTRUCTION_BASE_LENGTH) {
      const p = codingStart + len;
      if (p + STOP_CODON_LENGTH > seqLen) break;
      const isStop =
        seq.startsWith('TAA', p) || seq.startsWith('TAG', p) || seq.startsWith('TGA', p);
      if (!isStop) continue;
      if (firstBareStop < 0) firstBareStop = p;
      if (seq.startsWith(TERMINATOR_SEQUENCE, p + STOP_CODON_LENGTH)) {
        chosenCodingEnd = p;
        chosenGeneEnd = p + STOP_CODON_LENGTH + TERMINATOR_LENGTH;
        break;
      }
    }

    if (chosenCodingEnd < 0 && firstBareStop >= 0) {
      chosenCodingEnd = firstBareStop;
      const termStart = firstBareStop + STOP_CODON_LENGTH;
      const hasTerm = seq.startsWith(TERMINATOR_SEQUENCE, termStart);
      chosenGeneEnd = termStart + (hasTerm ? TERMINATOR_LENGTH : 0);
    }

    if (chosenCodingEnd < 0) {
      cursor = pos + 1;
      continue;
    }

    const codingSequence = seq.slice(codingStart, chosenCodingEnd);
    const instructions = decodeCodingSequenceToInstructions(codingSequence);
    if (instructions.length === 0) {
      cursor = pos + 1;
      continue;
    }

    const promoterStrength = basesToPromoterStrength(
      seq.slice(pos + PROMOTER_STRENGTH_OFFSET, pos + PROMOTER_STRENGTH_OFFSET + PROMOTER_STRENGTH_LENGTH)
    );
    const trigger = CODON_TO_TRIGGER[seq.slice(pos + TRIGGER_CODON_OFFSET, pos + TRIGGER_CODON_OFFSET + TRIGGER_CODON_LENGTH)] ?? 'constitutive';
    const segmentSlice = seq.slice(pos, chosenGeneEnd);
    const id = `${chromosomeId}:${pos}:${hash8(segmentSlice + ':' + seqLen)}`;

    genes.push({
      id,
      chromosomeId,
      start: pos,
      end: chosenGeneEnd,
      promoterStrength,
      trigger,
      codingSequence,
      aminoAcids: encodeProtein(codingSequence),
      instructions,
      summary: summarizeInstructions(instructions)
    });

    cursor = Math.max(chosenGeneEnd, pos + 1);
  }

  return genes;
}
