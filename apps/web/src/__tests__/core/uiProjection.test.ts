import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '@biology/sim';
import { encodeBiocodeBytes, decodeBiocodeBytes } from '@biology/shared';
import { buildUiWorldProjection } from '../../engine/uiProjection';

const KIND = 'world-snapshot' as const;

describe('UI projection', () => {
  it('compacts non-selected homologs and decodes full packed bytes faithfully', async () => {
    const engine = new SimulationEngine();
    engine.start({ presetId: 'eukaryote-generalist', templateId: 'sunlit-reef', zoneMode: 'normal' });
    const w = engine.getState();
    const first = w.organisms[0]!;
    const second = w.organisms[1] ?? first;
    w.selectedOrganismId = first.id;

    const ui = buildUiWorldProjection(w);
    const uiFirst = ui.organisms.find((o) => o.id === first.id)!;
    const uiSecond = ui.organisms.find((o) => o.id === second.id)!;

    expect(uiFirst.genome.chromosomes[0]!.homologs[0]).toBe(first.genome.chromosomes[0]!.homologs[0]);
    expect(uiSecond.genome.chromosomes[0]!.homologs[0]).toBe('AT');
    expect(uiSecond.genome.chromosomes.length).toBe(second.genome.chromosomes.length);

    const packed = await encodeBiocodeBytes(w, KIND);
    const decoded = await decodeBiocodeBytes(packed, { expectedKind: KIND });
    const back = decoded.payload as typeof w;
    expect(back.organisms[0]!.genome.chromosomes[0]!.homologs[0]).toBe(first.genome.chromosomes[0]!.homologs[0]);
  });
});
