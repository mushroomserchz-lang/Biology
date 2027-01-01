import type { GeneCardBlueprint, Organism, WorldState } from '@biology/shared';
import { SimulationEngine, listStarterPresets } from '@biology/sim';

const templateCache = new Map<string, WorldState>();

export function makeTestWorld(name = '测试生态缸', tick = 0, zoneMode: 'normal' | 'special' = 'normal'): WorldState {
  let template = templateCache.get(zoneMode);
  if (!template) {
    const engine = new SimulationEngine();
    const built = engine.start({
      presetId: 'eukaryote-generalist',
      templateId: 'sunlit-reef',
      zoneMode
    });
    built.organisms = built.organisms.slice(0, 2).map((o) => {
      const copy = structuredClone(o);
      for (const chr of copy.genome.chromosomes) {
        chr.homologs = chr.homologs.map((h) => h.slice(0, 300));
      }
      return copy;
    });
    built.ecology = built.ecology.slice(0, 8);
    built.id = `world_tpl_${zoneMode}`;
    templateCache.set(zoneMode, built);
    template = built;
  }
  const world = structuredClone(template);
  world.id = `${template.id}_${Math.random().toString(36).slice(2, 9)}`;
  world.name = name;
  world.tick = tick;
  return world;
}

export function makeTestOrganism(index = 2): Organism {
  const presets = listStarterPresets();
  const preset = presets[index % presets.length] ?? presets[0];
  return structuredClone(preset!.organism);
}

export function makeBlueprint(id = 'bp_test_1', originZone: 'normal' | 'special' = 'normal'): GeneCardBlueprint {
  return {
    id,
    name: `测试基因卡 ${id}`,
    description: '用于单元测试的基因蓝图',
    rarity: 'rare',
    origin: 'custom',
    originZone,
    dnaSegment: 'ATGAAACCCGGGTTTTAA',
    summary: {
      dominantTraits: ['motilityFlagella'],
      instructionCount: 4,
      complexity: 3,
      expressionCost: 0.2,
      summary: '测试基因表达摘要',
      tags: ['test']
    },
    createdAt: new Date().toISOString()
  };
}
