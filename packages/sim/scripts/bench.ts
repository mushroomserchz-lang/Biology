import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { SimulationEngine, serializeWorld } from '../src/index';
import { Mulberry32 } from '../src/testing';

function main(): void {
  const rng = new Mulberry32(20270101);
  const engine = new SimulationEngine(rng);
  const world = engine.start({
    presetId: 'eukaryote-generalist',
    templateId: 'sunlit-reef',
    zoneMode: 'normal',
    worldName: 'LOD 性能基准世界'
  });

  world.targetDetailBudget = 1100;
  engine.populateForBenchmark(1050, 12000);

  // Warm-up ticks to populate caches (spatial grid, expression cache, variant reservoir) before timed measurement.
  engine.stepTicks(5);

  assert.ok(world.organisms.length >= 1000, `expected >=1000 detailed organisms before bench, got ${world.organisms.length}`);

  const timings: number[] = [];
  for (let i = 0; i < 30; i += 1) {
    const t0 = performance.now();
    engine.stepTicks(1);
    timings.push(performance.now() - t0);
  }

  const backgroundCount = world.backgroundPools.reduce((sum, p) => sum + Math.max(0, Math.round(p.count)), 0);
  const detailedCount = world.organisms.length;
  const avgTickMs = timings.reduce((a, b) => a + b, 0) / timings.length;
  const maxTickMs = Math.max(...timings);
  const sorted = timings.slice().sort((a, b) => a - b);
  const p95TickMs = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]!;

  assert.ok(Number.isFinite(avgTickMs), 'avgTickMs must be finite');
  assert.ok(backgroundCount >= 10000, `expected backgroundCount >= 10000, got ${backgroundCount}`);
  assert.ok(detailedCount >= 1000, `expected detailedCount >= 1000, got ${detailedCount}`);

  const tRender0 = performance.now();
  const snap = engine.getRenderSnapshot();
  const renderSnapshotMs = performance.now() - tRender0;

  const tSer0 = performance.now();
  const serialized = serializeWorld(world);
  const serializeMs = performance.now() - tSer0;

  const budgetTargetMet = avgTickMs < 200;
  const report = {
    avgTickMs: Math.round(avgTickMs * 100) / 100,
    p95TickMs: Math.round(p95TickMs * 100) / 100,
    maxTickMs: Math.round(maxTickMs * 100) / 100,
    detailedCount,
    renderOrganismCount: snap.organisms.length,
    backgroundCount,
    speciesCount: snap.speciesCount,
    avgGenerationIndex: world.generationIndex,
    renderSnapshotMs: Math.round(renderSnapshotMs * 100) / 100,
    serializeMs: Math.round(serializeMs * 100) / 100,
    snapshotMegabytes: Math.round((serialized.length / 1024 / 1024) * 100) / 100,
    budgetTargetMet
  };

  console.log(JSON.stringify(report, null, 2));

  if (!budgetTargetMet) {
    assert.ok(avgTickMs <= 500, `avgTickMs ${avgTickMs.toFixed(2)} exceeded CI hard ceiling 500ms`);
    console.warn('avgTickMs exceeded 200ms target but remained within the 500ms CI safety ceiling.');
  }
  assert.ok(serializeMs < 2000, `serializeWorld took ${serializeMs.toFixed(1)}ms, expected < 2000ms`);
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err));
  process.exit(1);
}
