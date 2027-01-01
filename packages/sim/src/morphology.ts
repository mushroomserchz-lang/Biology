import type {
  BodyCellNode,
  BodyOrgan,
  CellLineageKind,
  GenomeExpression,
  Morphology3D,
  Organism,
  RandomSource,
  TraitName
} from '@biology/shared';
import { clamp, t as unitTrait, T } from './utils';

export const MAX_BODY_CELLS = 128;

export interface IdGeneratorLike {
  next(prefix: string): string;
}

const SIX_NEIGHBORS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]
];

const ORGAN_INFO: Record<CellLineageKind, { bucket: string; kind: BodyOrgan['kind']; label: string }> = {
  stem: { bucket: 'stem', kind: 'structural', label: '干细胞巢' },
  epithelial: { bucket: 'structural', kind: 'structural', label: '上皮被覆' },
  muscle: { bucket: 'muscle', kind: 'motor', label: '肌肉束' },
  sensory_light: { bucket: 'sensory_light', kind: 'sensory', label: '感光器官' },
  sensory_chemical: { bucket: 'sensory_chemical', kind: 'sensory', label: '化学感受器' },
  sensory_touch: { bucket: 'sensory_touch', kind: 'sensory', label: '触觉感受器' },
  neural: { bucket: 'neural', kind: 'neural', label: '神经中枢' },
  digestive: { bucket: 'digestive', kind: 'digestive', label: '消化囊' },
  photosynthetic: { bucket: 'photosynthetic', kind: 'symbiotic', label: '光合组织' },
  endothelial: { bucket: 'structural', kind: 'structural', label: '循环内皮' },
  structural: { bucket: 'structural', kind: 'structural', label: '支撑骨架' },
  germ: { bucket: 'germ', kind: 'reproductive', label: '生殖腺' },
  immune: { bucket: 'immune', kind: 'structural', label: '免疫屏障' }
};

const KIND_MULTIPLIERS: Record<CellLineageKind, Array<[TraitName, number]>> = {
  stem: [['stemness', 1.8], ['division', 1.25], ['differentiation', 1.2]],
  epithelial: [['armor', 1.5], ['extracellularMatrix', 1.4], ['membraneFluidity', 1.1]],
  muscle: [['motilityMuscle', 1.9], ['motilityFlagella', 1.2], ['division', 0.7], ['stemness', 0.5]],
  sensory_light: [['lightSensitivity', 2.2], ['differentiation', 1.1]],
  sensory_chemical: [['chemoSensitivity', 2.2], ['investigationDrive', 1.1]],
  sensory_touch: [['touchSensitivity', 2.2], ['painResponse', 1.3]],
  neural: [['communication', 1.7], ['memoryPlasticity', 1.8], ['learnRate', 1.5]],
  digestive: [['metabolism', 1.5], ['sugarSynthesis', 1.35], ['lipidSynthesis', 1.25]],
  photosynthetic: [['photosynthesis', 1.85], ['lightSensitivity', 1.3], ['motilityMuscle', 0.6]],
  endothelial: [['oxygenAffinity', 1.4], ['extracellularMatrix', 1.2]],
  structural: [['structuralDensity', 1.8], ['extracellularMatrix', 1.7], ['division', 0.7]],
  germ: [['matingDrive', 1.5], ['germlineFidelity', 1.3], ['offspringInvestment', 1.4]],
  immune: [['immuneStrength', 1.9], ['viralResistance', 1.5], ['antigenDiversity', 1.4]]
};

export function voxelKey(ix: number, iy: number, iz: number): number {
  return (ix + 1024) + (iy + 1024) * 2048 + (iz + 1024) * 4194304;
}

export function buildLocalCellExpression(
  base: GenomeExpression,
  kind: CellLineageKind,
  methylationLocal: number,
  somaticCount = 0,
  driverBoost = 0
): GenomeExpression {
  const values = base.traits.values.slice();
  const factors = KIND_MULTIPLIERS[kind] ?? [];
  for (const [name, mul] of factors) {
    const idx = T[name];
    if (idx < values.length) values[idx] = (values[idx] ?? 0) * mul;
  }
  const methFactor = 1 - 0.35 * clamp(methylationLocal, 0, 1);
  if (methFactor < 1) {
    for (let i = 0; i < values.length; i += 1) values[i] = values[i]! * methFactor;
  }
  if (somaticCount > 0 || driverBoost > 0) {
    const divBoost = 1 + 0.35 * (somaticCount + driverBoost);
    values[T.division] = (values[T.division] ?? 0) * divBoost;
    values[T.growth] = (values[T.growth] ?? 0) * (1 + 0.2 * (somaticCount + driverBoost));
  }
  const rounded = values.map((v) => Math.round(v * 1000) / 1000);
  return {
    genes: [],
    traits: { values: rounded },
    proteinProfile: {
      averageStability: base.proteinProfile.averageStability,
      averageFoldingEfficiency: base.proteinProfile.averageFoldingEfficiency,
      energyDemand: base.proteinProfile.energyDemand,
      metabolicCapacity: base.proteinProfile.metabolicCapacity
    },
    expressionCost: base.expressionCost * methFactor,
    dnaLength: base.dnaLength
  };
}

function makeCellNode(
  id: string,
  ix: number,
  iy: number,
  iz: number,
  kind: CellLineageKind,
  expr: GenomeExpression,
  parentCellId: string | null
): BodyCellNode {
  return {
    id,
    ix,
    iy,
    iz,
    kind,
    expression: expr,
    methylationLocal: 0.25,
    age: 0,
    energy: 10,
    health: 1,
    somaticMutations: 0,
    differentiationStage: kind === 'stem' ? 0 : 1,
    parentCellId
  };
}

export function computeMaxEnergy(expression: GenomeExpression, body: Morphology3D, baseCost = 50): number {
  const sizeFactor = 1 + 0.22 * Math.max(0, body.cells.length - 1);
  const storage = unitTrait(expression, 'storageCapacity');
  const lipid = unitTrait(expression, 'lipidSynthesis');
  return Math.max(baseCost * 1.8, baseCost * (2.1 + 1.4 * storage + 0.8 * lipid) * sizeFactor);
}

export function createInitialBody(
  expression: GenomeExpression,
  ids: IdGeneratorLike,
  initialCellCount = 1
): Morphology3D {
  const voxelSize = 4.5 + 3.5 * unitTrait(expression, 'structuralDensity');
  const cells: BodyCellNode[] = [];
  const startKind: CellLineageKind = 'stem';
  const first = makeCellNode(ids.next('cell'), 0, 0, 0, startKind, buildLocalCellExpression(expression, startKind, 0.25), null);
  cells.push(first);
  const offsets: Array<[number, number, number]> = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0]];
  for (let i = 1; i < Math.min(initialCellCount, offsets.length + 1); i += 1) {
    const [ix, iy, iz] = offsets[i - 1]!;
    const kind: CellLineageKind = i === 1 ? 'epithelial' : 'stem';
    cells.push(makeCellNode(ids.next('cell'), ix, iy, iz, kind, buildLocalCellExpression(expression, kind, 0.25), first.id));
  }
  const body: Morphology3D = {
    voxelSize,
    cells,
    bounds: { min: { x: -voxelSize, y: -voxelSize, z: -voxelSize }, max: { x: voxelSize, y: voxelSize, z: voxelSize } },
    hullResolution: 12,
    estimatedVolume: voxelSize ** 3,
    surfaceArea: 6 * voxelSize * voxelSize,
    appendageCount: 0,
    flagellaCount: 0,
    photosyntheticSurface: 0,
    sensoryPoints: [],
    cancers: [],
    organs: []
  };
  recomputeMorphology(body, expression);
  return body;
}

export function recomputeMorphology(body: Morphology3D, expression: GenomeExpression, symbiontBoost = 0): void {
  const vs = Math.max(1, body.voxelSize);
  body.voxelSize = vs;
  if (body.cells.length === 0) return;

  let minIx = Infinity, minIy = Infinity, minIz = Infinity;
  let maxIx = -Infinity, maxIy = -Infinity, maxIz = -Infinity;
  const occupied = new Set<number>();
  const indexByKey = new Map<number, number>();
  for (let i = 0; i < body.cells.length; i += 1) {
    const c = body.cells[i]!;
    if (c.ix < minIx) minIx = c.ix;
    if (c.iy < minIy) minIy = c.iy;
    if (c.iz < minIz) minIz = c.iz;
    if (c.ix > maxIx) maxIx = c.ix;
    if (c.iy > maxIy) maxIy = c.iy;
    if (c.iz > maxIz) maxIz = c.iz;
    const key = voxelKey(c.ix, c.iy, c.iz);
    occupied.add(key);
    indexByKey.set(key, i);
  }

  body.bounds = {
    min: { x: (minIx - 0.5) * vs, y: (minIy - 0.5) * vs, z: (minIz - 0.5) * vs },
    max: { x: (maxIx + 0.5) * vs, y: (maxIy + 0.5) * vs, z: (maxIz + 0.5) * vs }
  };

  let exposedFaces = 0;
  const sensoryPoints: Morphology3D['sensoryPoints'] = [];
  const kindCounts: Partial<Record<CellLineageKind, number>> = {};
  for (let i = 0; i < body.cells.length; i += 1) {
    const c = body.cells[i]!;
    kindCounts[c.kind] = (kindCounts[c.kind] ?? 0) + 1;
    for (let n = 0; n < 6; n += 1) {
      const [dx, dy, dz] = SIX_NEIGHBORS[n]!;
      if (!occupied.has(voxelKey(c.ix + dx, c.iy + dy, c.iz + dz))) exposedFaces += 1;
    }
    if (sensoryPoints.length < 32) {
      const pos = { x: c.ix * vs, y: c.iy * vs, z: c.iz * vs };
      if (c.kind === 'sensory_light') {
        sensoryPoints.push({ position: pos, kind: 'light', strength: Math.min(1, 0.3 + unitTrait(expression, 'lightSensitivity')) });
      } else if (c.kind === 'sensory_chemical') {
        sensoryPoints.push({ position: pos, kind: 'chemical', strength: Math.min(1, 0.3 + unitTrait(expression, 'chemoSensitivity')) });
      } else if (c.kind === 'sensory_touch') {
        sensoryPoints.push({ position: pos, kind: 'touch', strength: Math.min(1, 0.3 + unitTrait(expression, 'touchSensitivity')) });
      }
    }
  }

  body.estimatedVolume = body.cells.length * vs * vs * vs;
  body.surfaceArea = Math.max(6 * vs * vs, exposedFaces * vs * vs);

  const flagTrait = unitTrait(expression, 'motilityFlagella');
  const surfaceFlagellaCells = (kindCounts.muscle ?? 0) * 0.08;
  body.flagellaCount = flagTrait > 0.16
    ? Math.min(24, Math.max(1, 1 + Math.round((flagTrait - 0.16) * 5) + Math.floor(surfaceFlagellaCells)))
    : 0;
  const cilia = unitTrait(expression, 'motilityCilia');
  const muscle = unitTrait(expression, 'motilityMuscle');
  body.appendageCount = Math.min(24,
    (cilia > 0.24 ? 1 + Math.floor(cilia * 5) : 0) + (muscle > 0.5 && body.cells.length >= 6 ? 1 + Math.floor(muscle * 3) : 0)
  );

  const photoCells = (kindCounts.photosynthetic ?? 0) * vs * vs * 4;
  body.photosyntheticSurface = Math.min(body.surfaceArea * 2, unitTrait(expression, 'photosynthesis') * body.surfaceArea + photoCells + symbiontBoost);

  body.organs = groupContiguousOrgans(body.cells, vs, indexByKey);
}

function groupContiguousOrgans(
  cells: BodyCellNode[],
  voxelSize: number,
  indexByKey: Map<number, number>
): BodyOrgan[] {
  const visited = new Uint8Array(cells.length);
  const organs: BodyOrgan[] = [];
  for (let i = 0; i < cells.length; i += 1) {
    if (visited[i]) continue;
    const start = cells[i]!;
    const info = ORGAN_INFO[start.kind];
    const queue = [i];
    const members: number[] = [];
    // BFS only expands through matching bucket; non-matching nodes are not marked visited.
    for (let q = 0; q < queue.length; q += 1) {
      const idx = queue[q]!;
      const cell = cells[idx]!;
      visited[idx] = 1;
      members.push(idx);
      for (const [dx, dy, dz] of SIX_NEIGHBORS) {
        const nIdx = indexByKey.get(voxelKey(cell.ix + dx, cell.iy + dy, cell.iz + dz));
        if (nIdx !== undefined && !visited[nIdx] && ORGAN_INFO[cells[nIdx]!.kind].bucket === info.bucket) {
          visited[nIdx] = 1;
          queue.push(nIdx);
        }
      }
    }
    const isFunctional = info.bucket !== 'structural';
    if ((members.length >= 2 && isFunctional) || members.length >= 4) {
      let cx = 0, cy = 0, cz = 0, act = 0;
      const cellIds: string[] = [];
      for (const m of members) {
        const c = cells[m]!;
        cx += c.ix;
        cy += c.iy;
        cz += c.iz;
        act += c.health;
        cellIds.push(c.id);
      }
      const inv = 1 / members.length;
      organs.push({
        id: `${info.bucket}_${i}`,
        label: info.label,
        kind: info.kind,
        center: { x: cx * inv * voxelSize, y: cy * inv * voxelSize, z: cz * inv * voxelSize },
        cellIds,
        activity: Math.min(1, act * inv)
      });
    }
  }
  return organs;
}

export interface LocalContextSignals {
  light: number;
  nutrient: number;
  toxin: number;
  temperature: number;
  crowding: number;
}

export function findFreeNeighborSites(
  cells: BodyCellNode[],
  occupied: Set<number>,
  originCell: BodyCellNode,
  maxSites = 6
): Array<[number, number, number]> {
  const sites: Array<[number, number, number]> = [];
  for (const [dx, dy, dz] of SIX_NEIGHBORS) {
    const ix = originCell.ix + dx;
    const iy = originCell.iy + dy;
    const iz = originCell.iz + dz;
    if (!occupied.has(voxelKey(ix, iy, iz))) {
      sites.push([ix, iy, iz]);
      if (sites.length >= maxSites) return sites;
    }
  }
  if (sites.length === 0) {
    for (const c of cells) {
      for (const [dx, dy, dz] of SIX_NEIGHBORS) {
        const ix = c.ix + dx;
        const iy = c.iy + dy;
        const iz = c.iz + dz;
        if (!occupied.has(voxelKey(ix, iy, iz))) {
          sites.push([ix, iy, iz]);
          if (sites.length >= maxSites) return sites;
        }
      }
    }
  }
  return sites;
}

export function scoreCellKind(
  ix: number,
  iy: number,
  iz: number,
  cells: BodyCellNode[],
  occupied: Set<number>,
  adjacentKindCounts: Partial<Record<CellLineageKind, number>>,
  expr: GenomeExpression,
  signals: LocalContextSignals,
  org: Organism,
  rng: RandomSource
): CellLineageKind {
  const diff = unitTrait(expr, 'differentiation');
  let neighbors = 0;
  for (const [dx, dy, dz] of SIX_NEIGHBORS) {
    if (occupied.has(voxelKey(ix + dx, iy + dy, iz + dz))) neighbors += 1;
  }
  const isSurface = neighbors <= 4;
  const r = Math.sqrt(ix * ix + iy * iy + iz * iz);
  const rNorm = r / Math.max(1.5, bodyRadiusVoxels(cells));
  const nc = (k: CellLineageKind) => adjacentKindCounts[k] ?? 0;

  if (diff < 0.08 && rng.next() > diff * 4) {
    return rNorm < 0.5 ? 'stem' : 'epithelial';
  }

  const lightTrait = unitTrait(expr, 'lightSensitivity');
  const chemTrait = unitTrait(expr, 'chemoSensitivity');
  const touchTrait = unitTrait(expr, 'touchSensitivity');
  const photo = unitTrait(expr, 'photosynthesis');
  const chloroplasts = org.symbionts.reduce((acc, s) => acc + (s.kind === 'chloroplast' ? s.count * s.efficiency : 0), 0);
  const muscleT = unitTrait(expr, 'motilityMuscle');
  const comm = unitTrait(expr, 'communication');
  const meta = unitTrait(expr, 'metabolism');
  const sugar = unitTrait(expr, 'sugarSynthesis');
  const armor = unitTrait(expr, 'armor');
  const imm = unitTrait(expr, 'immuneStrength');
  const stem = unitTrait(expr, 'stemness');
  const sd = unitTrait(expr, 'structuralDensity');
  const ecm = unitTrait(expr, 'extracellularMatrix');
  const mate = unitTrait(expr, 'matingDrive');

  const scores: Array<[CellLineageKind, number]> = [
    ['sensory_light', (isSurface ? 1 : 0.05) * (lightTrait * 3.0 + diff * 0.7) * (signals.light > 0.12 ? 1.15 : 0.35) - nc('sensory_light') * 1.1],
    ['sensory_chemical', (isSurface ? 1 : 0.05) * (chemTrait * 2.4 + diff * 0.5) - nc('sensory_chemical') * 0.9],
    ['sensory_touch', (isSurface ? 1 : 0.05) * (touchTrait * 2.2 + diff * 0.4) - nc('sensory_touch') * 0.9],
    ['photosynthetic', (isSurface ? 1.2 : 0.45) * (photo * 3.4 + chloroplasts * 0.12 + diff * 0.3) * (0.4 + signals.light)],
    ['epithelial', (isSurface ? 1.4 : 0.12) * (0.7 + armor * 1.6 + diff * 0.6)],
    ['muscle', (rNorm < 0.92 ? 1 : 0.5) * (muscleT * 3.2 + diff * 0.5) + nc('muscle') * 0.35],
    ['neural', (rNorm < 0.7 ? 1.3 : 0.35) * (comm * 2.2 + diff * 1.5) - nc('neural') * 0.35],
    ['digestive', (!isSurface ? 1.2 : 0.18) * (0.45 + meta * 1.8 + sugar * 0.8 + diff * 0.6) + nc('digestive') * 0.28],
    ['immune', (imm * 1.8 + (signals.toxin > 0.18 || org.viralInfection ? 0.9 : 0)) * (0.5 + diff)],
    ['structural', sd * 1.6 + ecm * 1.2 + (!isSurface ? 0.4 : 0)],
    ['germ', (!isSurface && mate > 0.3 && diff > 0.28) ? mate * 1.8 + unitTrait(expr, 'offspringInvestment') * 1.2 : 0],
    ['stem', stem * 1.9 + Math.max(0, 0.35 - diff) * 2]
  ];

  const noiseScale = 0.08 + (1 - diff) * 0.35;
  let best: CellLineageKind = 'epithelial';
  let bestScore = -Infinity;
  for (const [kind, baseScore] of scores) {
    const s = baseScore + rng.next() * noiseScale;
    if (s > bestScore) {
      bestScore = s;
      best = kind;
    }
  }
  return best;
}

function bodyRadiusVoxels(cells: BodyCellNode[]): number {
  let maxR = 0;
  for (const c of cells) {
    const r = Math.sqrt(c.ix * c.ix + c.iy * c.iy + c.iz * c.iz);
    if (r > maxR) maxR = r;
  }
  return maxR;
}

export interface CellDivisionResult {
  bonded: boolean;
  newCell: BodyCellNode;
  somaticMutationOccurred: boolean;
}

export function attemptLocalCellDivision(
  org: Organism,
  rng: RandomSource,
  ids: IdGeneratorLike,
  signals: LocalContextSignals,
  localDivisionDrive: number,
  forceBond?: boolean
): CellDivisionResult | null {
  const expr = org.expression;
  const body = org.body;
  const occ = new Set<number>();
  for (const c of body.cells) occ.add(voxelKey(c.ix, c.iy, c.iz));

  let parentCell = body.cells[0]!;
  let bestRank = -Infinity;
  for (const c of body.cells) {
    const isCancer = c.somaticMutations >= 3 ? 2.5 : 0;
    const rank = (c.kind === 'stem' ? 2 : 0) + (c.somaticMutations * 0.5) + isCancer + rng.next() * 1.5 - c.age * 0.002;
    if (rank > bestRank) {
      bestRank = rank;
      parentCell = c;
    }
  }

  const sites = findFreeNeighborSites(body.cells, occ, parentCell, 6);
  if (sites.length === 0) return null;

  let chosen = sites[rng.int(0, sites.length - 1)]!;
  const hydro = unitTrait(expr, 'hydrodynamicShape');
  if (hydro > 0.4 && rng.next() < hydro * 0.5) {
    let bestAxis = -Infinity;
    for (const s of sites) {
      const axial = Math.abs(s[0]) * (0.6 + hydro) - (Math.abs(s[2]) * (1 - hydro * 0.6));
      if (axial > bestAxis) {
        bestAxis = axial;
        chosen = s;
      }
    }
  }
  const [ix, iy, iz] = chosen;

  const adjacentCounts: Partial<Record<CellLineageKind, number>> = {};
  for (const c of body.cells) {
    const d = Math.abs(c.ix - ix) + Math.abs(c.iy - iy) + Math.abs(c.iz - iz);
    if (d === 1) adjacentCounts[c.kind] = (adjacentCounts[c.kind] ?? 0) + 1;
  }

  const kind = scoreCellKind(ix, iy, iz, body.cells, occ, adjacentCounts, expr, signals, org, rng);

  const germFid = unitTrait(expr, 'germlineFidelity');
  const uvStress = Math.min(1, org.mutationLoad * 0.05);
  const mutRate = unitTrait(expr, 'mutationRate');
  const pSomatic = (0.05 + (1 - germFid) * 0.08 + uvStress * 0.05 + mutRate * 0.05) * (signals.light > 0.6 ? 1.25 : 1);
  const somaticOccurred = rng.next() < pSomatic;
  const methylation = clamp(methylationDrift(parentCell.methylationLocal, rng), 0, 1);

  const daughter = makeCellNode(
    ids.next('cell'),
    ix,
    iy,
    iz,
    kind,
    buildLocalCellExpression(expr, kind, methylation),
    parentCell.id
  );
  daughter.methylationLocal = methylation;
  daughter.age = 0;
  daughter.energy = parentCell.energy * 0.45;
  if (somaticOccurred) {
    daughter.somaticMutations = parentCell.somaticMutations + 1;
    daughter.expression = buildLocalCellExpression(expr, kind, methylation, daughter.somaticMutations, daughter.somaticMutations * 0.4);
  } else {
    daughter.somaticMutations = Math.max(0, parentCell.somaticMutations - 1);
  }

  const ecm = unitTrait(expr, 'extracellularMatrix');
  const coop = unitTrait(expr, 'cooperation');
  const adh = unitTrait(expr, 'adhesion');
  const effectiveAdhesion = adh * 0.75 + ecm * 0.2 + coop * 0.1 + (localDivisionDrive < 0.3 ? 0.05 : 0);
  const bondThreshold = 0.34;
  const bonded = forceBond !== undefined ? forceBond : (effectiveAdhesion >= bondThreshold && body.cells.length < MAX_BODY_CELLS);

  if (bonded) {
    body.cells.push(daughter);
    recomputeMorphology(body, expr, symbiontChlBoost(org));
  }
  return { bonded, newCell: daughter, somaticMutationOccurred: somaticOccurred };
}

function methylationDrift(current: number, rng: RandomSource): number {
  return current + (rng.next() - 0.5) * 0.08;
}

export function symbiontChlBoost(org: Organism): number {
  let sum = 0;
  for (const s of org.symbionts) {
    if (s.kind === 'chloroplast') sum += s.count * s.efficiency * 14;
  }
  return sum;
}

export function stepCellularHomeostasis(
  org: Organism,
  signals: LocalContextSignals,
  dtSeconds: number,
  ids: IdGeneratorLike,
  rng: RandomSource,
  onCancerStateChange: () => void
): { cancerDrain: number; cancerDeath: boolean; cellRemoved: boolean } {
  const expr = org.expression;
  const repair = unitTrait(expr, 'repair');
  const apoptosis = unitTrait(expr, 'apoptosis');
  const cancerSup = unitTrait(expr, 'cancerSuppression');
  const immune = unitTrait(expr, 'immuneStrength');
  const cellHazard = signals.toxin * (1 - unitTrait(expr, 'antitoxin') * 0.7 - unitTrait(expr, 'detox') * 0.5) * 0.12;

  const cells = org.body.cells;
  let cancerDrain = 0;
  let totalCancerCells = 0;
  let removedAny = false;
  let clearedCancer = false;
  let writeIdx = 0;
  for (let i = 0; i < cells.length; i += 1) {
    const c = cells[i]!;
    c.age += dtSeconds;
    const targetMeth = c.kind === 'sensory_light' && signals.light > 0.5 ? 0.12 : 0.28;
    if (c.methylationLocal !== targetMeth) {
      c.methylationLocal = clamp(c.methylationLocal + (targetMeth - c.methylationLocal) * dtSeconds * 0.05, 0, 1);
    }

    const isCancer = c.somaticMutations >= 3;
    if (isCancer) {
      totalCancerCells += 1;
      cancerDrain += (0.6 + c.somaticMutations * 0.25) * dtSeconds;
      const clearProb = (immune * 0.14 + cancerSup * 0.12 + apoptosis * 0.08) * dtSeconds;
      if (rng.next() < clearProb) {
        c.somaticMutations = 0;
        c.kind = 'epithelial';
        c.differentiationStage = 1;
        c.expression = buildLocalCellExpression(expr, 'epithelial', c.methylationLocal, 0);
        clearedCancer = true;
      }
    } else {
      if (c.somaticMutations > 0) c.somaticMutations = Math.max(0, c.somaticMutations - (cancerSup * 0.03 + 0.005) * dtSeconds);
      c.health = Math.min(1, c.health + repair * 0.08 * dtSeconds);
      c.health -= cellHazard * dtSeconds;
    }
    if (c.health <= 0.05 && apoptosis > 0.3 && cells.length > 1) {
      removedAny = true;
      continue;
    }
    cells[writeIdx] = c;
    writeIdx += 1;
  }

  let cancerDeath = false;
  if (totalCancerCells >= 3) {
    const severity = (totalCancerCells / Math.max(1, cells.length)) * (1 - cancerSup * 0.5);
    org.health -= severity * 0.12 * dtSeconds;
    if (org.health <= 0.15 && totalCancerCells >= 4) {
      cancerDeath = true;
    }
  }

  if (removedAny && writeIdx > 0) {
    cells.length = writeIdx;
  } else {
    removedAny = false;
  }

  const hadCancer = org.body.cancers.length > 0 || totalCancerCells > 0 || cells.some((c) => c.somaticMutations >= 2);
  if (hadCancer) {
    const prevCancerCount = org.body.cancers.length;
    org.body.cancers = computeCancerClusters(cells, ids);
    if ((org.body.cancers.length > 0 && prevCancerCount === 0) || clearedCancer) {
      onCancerStateChange();
      recomputeMorphology(org.body, expr, symbiontChlBoost(org));
      return { cancerDrain, cancerDeath, cellRemoved: removedAny };
    }
  } else if (org.body.cancers.length > 0) {
    org.body.cancers = [];
  }
  if (removedAny || clearedCancer) {
    recomputeMorphology(org.body, expr, symbiontChlBoost(org));
  }
  return { cancerDrain, cancerDeath, cellRemoved: removedAny };
}

function computeCancerClusters(cells: BodyCellNode[], ids: IdGeneratorLike): Morphology3D['cancers'] {
  if (!cells.some((c) => c.somaticMutations >= 3)) return [];
  const cancerCells = cells.filter((c) => c.somaticMutations >= 3);
  const byKey = new Map<number, BodyCellNode>();
  for (const c of cancerCells) byKey.set(voxelKey(c.ix, c.iy, c.iz), c);
  const visited = new Set<string>();
  const clusters: Morphology3D['cancers'] = [];
  for (const start of cancerCells) {
    if (visited.has(start.id)) continue;
    visited.add(start.id);
    const queue = [start];
    const members: BodyCellNode[] = [];
    for (let q = 0; q < queue.length; q += 1) {
      const c = queue[q]!;
      members.push(c);
      for (const [dx, dy, dz] of SIX_NEIGHBORS) {
        const n = byKey.get(voxelKey(c.ix + dx, c.iy + dy, c.iz + dz));
        if (n && !visited.has(n.id)) {
          visited.add(n.id);
          queue.push(n);
        }
      }
    }
    if (members.length >= 2) {
      clusters.push({
        id: ids.next('cancer'),
        originCellId: start.id,
        cellCount: members.length,
        aggression: Math.min(1, members.reduce((a, m) => a + m.somaticMutations, 0) / (members.length * 10))
      });
    }
  }
  return clusters;
}

export function selectConnectedBudCluster(org: Organism, maxBudCells: number, rng: RandomSource): BodyCellNode[] {
  const cells = org.body.cells;
  if (cells.length <= 1) return [];
  const candidates = cells.filter((c) => c.kind === 'stem' || c.kind === 'germ');
  const seed = candidates.length > 0 && rng.next() < 0.6 ? rng.pick(candidates) : rng.pick(cells);
  const byKey = new Map<number, BodyCellNode>();
  for (const c of cells) byKey.set(voxelKey(c.ix, c.iy, c.iz), c);
  const targetCount = Math.max(1, Math.min(maxBudCells, Math.floor(cells.length * 0.45)));
  const visited = new Set<string>([seed.id]);
  const queue = [seed];
  const pickedIds = new Set<string>();
  const bud: BodyCellNode[] = [];
  for (let q = 0; q < queue.length && bud.length < targetCount; q += 1) {
    const c = queue[q]!;
    pickedIds.add(c.id);
    bud.push(c);
    for (const [dx, dy, dz] of SIX_NEIGHBORS) {
      const n = byKey.get(voxelKey(c.ix + dx, c.iy + dy, c.iz + dz));
      if (n && !visited.has(n.id)) {
        visited.add(n.id);
        queue.push(n);
      }
    }
  }
  const bx = seed.ix, by = seed.iy, bz = seed.iz;
  for (const b of bud) {
    b.ix -= bx;
    b.iy -= by;
    b.iz -= bz;
  }
  let remaining = cells.filter((c) => !pickedIds.has(c.id));
  if (remaining.length === 0 && bud.length > 0) {
    const keep = bud.pop()!;
    keep.ix = 0;
    keep.iy = 0;
    keep.iz = 0;
    remaining = [keep];
  }
  org.body.cells = remaining;
  return bud;
}

export function adoptBudCellsIntoNewBody(cells: BodyCellNode[], expr: GenomeExpression, ids: IdGeneratorLike): Morphology3D {
  if (cells.length === 0) return createInitialBody(expr, ids, 1);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  for (const c of cells) {
    if (c.ix < minX) minX = c.ix;
    if (c.iy < minY) minY = c.iy;
    if (c.iz < minZ) minZ = c.iz;
  }
  for (const c of cells) {
    c.ix -= minX;
    c.iy -= minY;
    c.iz -= minZ;
  }
  const vs = 4.5 + 3.5 * unitTrait(expr, 'structuralDensity');
  const body: Morphology3D = {
    voxelSize: vs,
    cells,
    bounds: { min: { x: -vs, y: -vs, z: -vs }, max: { x: vs, y: vs, z: vs } },
    hullResolution: 12,
    estimatedVolume: vs ** 3,
    surfaceArea: 6 * vs * vs,
    appendageCount: 0,
    flagellaCount: 0,
    photosyntheticSurface: 0,
    sensoryPoints: [],
    cancers: [],
    organs: []
  };
  recomputeMorphology(body, expr);
  return body;
}

export function remodelBodyFromExpression(org: Organism, rng: RandomSource, ids: IdGeneratorLike, envLight = 0.5): void {
  const expr = org.expression;
  org.body.voxelSize = 4.5 + 3.5 * unitTrait(expr, 'structuralDensity');
  const desiredCells = Math.min(24, 1 + Math.floor(unitTrait(expr, 'growth') * 4 + unitTrait(expr, 'extracellularMatrix') * 2));
  let added = 0;
  while (org.body.cells.length < desiredCells && added < 4 && org.body.cells.length < MAX_BODY_CELLS) {
    const signals: LocalContextSignals = { light: envLight, nutrient: 0.5, toxin: 0, temperature: 25, crowding: 0 };
    const res = attemptLocalCellDivision(org, rng, ids, signals, unitTrait(expr, 'division'), true);
    if (!res) break;
    added += 1;
  }
  for (const c of org.body.cells) {
    c.expression = buildLocalCellExpression(expr, c.kind, c.methylationLocal, c.somaticMutations);
  }
  recomputeMorphology(org.body, expr, symbiontChlBoost(org));
  org.maxEnergy = computeMaxEnergy(expr, org.body);
  org.courtshipSignal = unitTrait(expr, 'courtshipDisplay') * 0.7 + unitTrait(expr, 'bioluminescence') * 0.3;
}

export function refreshAllCellExpressions(org: Organism): void {
  const expr = org.expression;
  for (const c of org.body.cells) {
    c.expression = buildLocalCellExpression(expr, c.kind, c.methylationLocal, c.somaticMutations);
  }
  recomputeMorphology(org.body, expr, symbiontChlBoost(org));
  org.maxEnergy = computeMaxEnergy(expr, org.body);
}

export function organismRadius(body: Morphology3D): number {
  const spanX = body.bounds.max.x - body.bounds.min.x;
  const spanY = body.bounds.max.y - body.bounds.min.y;
  const volR = Math.cbrt(Math.max(1, body.estimatedVolume)) * 0.62;
  return Math.max(body.voxelSize * 0.65, Math.min(Math.max(spanX, spanY) * 0.55, volR * 1.8));
}
