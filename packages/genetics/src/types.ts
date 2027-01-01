import type { CustomRuleCompileResult, GeneCardBlueprint, GeneInstruction, Genome } from '@biology/shared';

export interface BaseEdit {
  type: 'set-base' | 'replace-range' | 'insert' | 'delete' | 'append-cassette' | 'replace-homolog';
  chromosomeId: string;
  homologIndex?: number;
  position?: number;
  end?: number;
  value?: string;
  segment?: string;
}

export interface AppliedEditRecord {
  chromosomeId: string;
  position: number;
  before: string;
  after: string;
  reason: string;
}

export interface GenomePresetInfo {
  id: string;
  name: string;
  description: string;
  chromosomeRange: [number, number];
  basePairRange: [number, number];
  tags: string[];
}

export interface MacroAdjustmentOutput {
  genome: Genome;
  appliedEdits: AppliedEditRecord[];
  sideEffects: string[];
}

export interface MateCompatibility {
  distance: number;
  reproductivelyIsolated: boolean;
  compatibilityScore: number;
}

export interface ViabilityResult {
  viable: boolean;
  survivedTicks: number;
  finalEnergy: number;
  homeostasisScore: number;
  notes: string[];
}

export interface RuleCompileOutput {
  result: CustomRuleCompileResult;
  blueprint: GeneCardBlueprint | null;
  instructions: GeneInstruction[];
}

export interface ExpressionEnvironmentLike {
  nutrientLevel: number;
  lightLevel: number;
  temperature: number;
  toxinLevel: number;
  crowdDensity: number;
  damageLevel: number;
  regulatorySignals: Record<string, number>;
}
