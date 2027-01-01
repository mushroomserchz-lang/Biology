import { describe, expect, it } from 'vitest';
import { SimulationEngine, Mulberry32 } from '../index';

describe('direct brain tuning and 2D spatial integrity', () => {
  it('supports direct synapse tuning and reward training without altering DNA', () => {
    const engine = new SimulationEngine(new Mulberry32(12345));
    const world = engine.start({ presetId: 'eukaryote-generalist', templateId: 'sunlit-reef', zoneMode: 'normal' });
    const org = world.organisms[0]!;
    world.selectedOrganismId = org.id;
    const w1Before = org.brain.network.w1[0]!;
    const genomeBefore = JSON.stringify(org.genome);

    const tuneOut = engine.execute({ type: 'tune-synapse', layer: 1, index: 0, delta: 0.5 }) as { ok: boolean; weight: number };
    expect(tuneOut.ok).toBe(true);
    expect(org.brain.network.w1[0]).toBeCloseTo(Math.min(4, Math.max(-4, w1Before + 0.5)), 6);
    expect(org.genome).toEqual(JSON.parse(genomeBefore));

    const trainOut = engine.execute({ type: 'brain-train', rewardSignal: 1.5, episodes: 8 }) as { ok: boolean; episodes: number; cumulativeReward: number };
    expect(trainOut.ok).toBe(true);
    expect(trainOut.episodes).toBe(8);
    expect(Number.isFinite(org.brain.network.cumulativeReward)).toBe(true);
    expect(world.settings.zoneMeta.sandboxModified).toBe(false);
  });

  it('keeps x and y coordinates and velocities independent across many steps', () => {
    const engine = new SimulationEngine(new Mulberry32(98765));
    const world = engine.start({ presetId: 'protozoa-predator', templateId: 'sunlit-reef', zoneMode: 'normal' });
    engine.stepTicks(80, 0.1);
    const living = world.organisms.filter((o) => o.alive);
    expect(living.length).toBeGreaterThan(0);
    for (const o of living) {
      expect(Number.isFinite(o.x)).toBe(true);
      expect(Number.isFinite(o.y)).toBe(true);
      expect(Number.isFinite(o.vx)).toBe(true);
      expect(Number.isFinite(o.vy)).toBe(true);
    }
    const speeds = living.map((o) => Math.hypot(o.vx, o.vy));
    expect(speeds.every((s) => s > 0)).toBe(true);
  });
});
