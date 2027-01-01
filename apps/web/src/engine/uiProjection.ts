import type { BrainSnapshot, Organism, WorldState } from '@biology/shared';

function compactBrainForList(brain: BrainSnapshot): BrainSnapshot {
  const net = brain.network;
  return {
    ...brain,
    network: {
      ...net,
      w1: [],
      b1: [],
      w2: [],
      b2: [],
      trace1: [],
      trace2: []
    }
  };
}

function compactOrganismForUi(org: Organism): Organism {
  const genome = {
    ...org.genome,
    chromosomes: (org.genome?.chromosomes ?? []).map((chr) => ({
      ...chr,
      homologs: (chr.homologs ?? []).map((h) => (h ? 'AT' : h))
    }))
  };
  return {
    ...org,
    genome,
    expression: { ...org.expression, genes: [] },
    brain: compactBrainForList(org.brain),
    gametes: [],
    pregnancy: null,
    body: {
      ...org.body,
      cells: (org.body?.cells ?? []).map((c) => ({ ...c, expression: org.expression }))
    }
  };
}

export function buildUiWorldProjection(world: WorldState): WorldState {
  const selectedId = world.selectedOrganismId ?? null;
  const organisms = (world.organisms ?? []).map((org) => (org.id === selectedId ? org : compactOrganismForUi(org)));
  return {
    ...world,
    organisms,
    backgroundPools: (world.backgroundPools ?? []).map((pool) => ({
      ...pool,
      genome: {
        ...pool.genome,
        chromosomes: (pool.genome?.chromosomes ?? []).map((chr) => ({
          ...chr,
          homologs: (chr.homologs ?? []).map((h) => (h ? 'AT' : h))
        }))
      }
    })),
    embryoCultures: (world.embryoCultures ?? []).map((culture) => ({
      ...culture,
      initialGenome: {
        ...culture.initialGenome,
        chromosomes: (culture.initialGenome?.chromosomes ?? []).map((chr) => ({
          ...chr,
          homologs: (chr.homologs ?? []).map((h) => (h ? 'AT' : h))
        }))
      }
    }))
  };
}
