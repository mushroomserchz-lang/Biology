import { describe, expect, it } from 'vitest';
import { SimulationEngineHost } from '../../engine/engineAdapter';

describe('SimulationEngineHost 与真实 @biology/sim SimulationEngine 集成', () => {
  it('启动、步进、暂停调速、碱基编辑返回 notes、渲染快照与导入隔离标记均正常工作', async () => {
    const host = new SimulationEngineHost();
    const world = await host.start({
      presetId: 'eukaryote-generalist',
      templateId: 'sunlit-reef',
      zoneMode: 'normal'
    });
    expect(world.organisms.length).toBeGreaterThan(0);
    expect(world.settings.zoneMeta.zone).toBe('normal');

    const pausedWorld = host.getWorld();
    host.pause(true);
    expect(pausedWorld.paused).toBe(true);
    host.setSpeed(2.5);
    expect(pausedWorld.speedMultiplier).toBe(2.5);
    host.pause(false);

    const beforeTick = host.getWorld().tick;
    await host.stepTicks(2);
    expect(host.getWorld().tick).toBe(beforeTick + 2);

    const target = host.getWorld().organisms[0]!;
    await host.executeCommand({ type: 'select-organism', id: target.id });
    expect(host.getWorld().selectedOrganismId).toBe(target.id);

    const notes = await host.executeCommand({
      type: 'base-edit',
      edit: {
        type: 'append-cassette',
        chromosomeId: target.genome.chromosomes[0]!.id,
        value: 'ATGAAACCCGGGTTTTAA'
      }
    });
    expect(Array.isArray(notes) || typeof notes === 'object').toBe(true);

    // Custom local store commands for market blueprint unlock & quarantine provenance.
    await host.executeCommand({ type: 'mark-provenance', sandboxModified: true });
    expect(host.getWorld().settings.zoneMeta.sandboxModified).toBe(true);

    const snap = host.getRenderSnapshot();
    expect(snap.organisms.length).toBeGreaterThan(0);
    expect(typeof snap.organisms[0]!.radius).toBe('number');
    expect(snap.tick).toBe(host.getWorld().tick);
  }, 25_000);
});
