import type { Organism, WorldState } from '@biology/shared';
import { sampleEcology } from './ecology';
import { clamp } from './utils';

export function expressGenomeEnvFor(world: WorldState, org: Organism, crowding: number): {
  nutrientLevel: number;
  lightLevel: number;
  temperature: number;
  toxinLevel: number;
  crowdDensity: number;
  damageLevel: number;
  regulatorySignals: Record<string, number>;
} {
  const eco = sampleEcology(world, org.x, org.y);
  return {
    nutrientLevel: eco.nutrients,
    lightLevel: eco.light * (1 - org.depthLayer * 0.3),
    temperature: eco.temperature,
    toxinLevel: eco.toxin,
    crowdDensity: clamp(crowding, 0, 1),
    damageLevel: clamp(1 - org.health, 0, 1),
    regulatorySignals: {
      light: eco.light,
      nutrient: eco.nutrients,
      toxin: eco.toxin,
      damage: clamp(1 - org.health, 0, 1),
      crowding: clamp(crowding, 0, 1),
      energy: clamp(org.energy / Math.max(1, org.maxEnergy), 0, 1)
    }
  };
}
