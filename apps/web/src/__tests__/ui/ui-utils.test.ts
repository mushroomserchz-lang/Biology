import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { PhylogenyNode } from '@biology/shared';
import { zh } from '../../i18n/zh';
import { en } from '../../i18n/en';
import { PANEL_META, TOOL_GROUPS } from '../../i18n/panelMeta';
import type { DockPanelId } from '../../contracts';
import type { BranchNode } from '../../storage/localDb';
import {
  buildCodonWindow,
  cellLineageColor,
  findMotifPosition,
  formatBytes,
  formatGeologicalYears,
  groupCodons,
  layoutBranchTree,
  layoutPhylogeny
} from '../../components/uiHelpers';

const ALL_PANEL_IDS: DockPanelId[] = [
  'viewport', 'organisms', 'lineage', 'geneSummary', 'baseEditor', 'macroEditor',
  'epigenetics', 'brain', 'bodyBlueprint', 'incubator', 'gacha', 'cards',
  'geneWorkshop', 'phylogeny', 'codex', 'timeline', 'market', 'leaderboard',
  'environment', 'presets', 'cloud', 'biocode', 'disasters', 'help'
];

function makePhylo(id: string, parentSpeciesId: string | null, children: string[], extinct = false): PhylogenyNode {
  return {
    speciesId: id,
    parentSpeciesId,
    children,
    branchStartTick: 0,
    branchEndTick: extinct ? 100 : null,
    extinct,
    notableMutations: []
  };
}

function makeBranch(id: string, parentId: string | null, children: string[], tick: number, isCurrentHead = false): BranchNode {
  return {
    id,
    snapshotId: `snap_${id}`,
    parentId,
    children,
    label: id,
    createdAt: `2027-01-01T00:00:${String(tick % 60).padStart(2, '0')}.000Z`,
    tick,
    generationIndex: tick,
    isCurrentHead
  };
}

describe('codon and DNA sequence helpers', () => {
  it('groups codons with exact absolute positions including mid-codon offsets', () => {
    const seq = 'ATGGCTTAA';
    const all = groupCodons(seq, 0);
    expect(all).toHaveLength(3);
    expect(all[0]).toMatchObject({ absStart: 0, text: 'ATG', kind: 'start', positions: [0, 1, 2] });
    expect(all[1]).toMatchObject({ absStart: 3, text: 'GCT', kind: 'normal' });
    expect(all[2]).toMatchObject({ absStart: 6, text: 'TAA', kind: 'stop' });

    const mid = groupCodons(seq, 1, 5);
    expect(mid[0]!.positions).toEqual([1, 2]);
    expect(mid[0]!.text).toBe('TG');
    for (const c of mid) {
      expect(c.text).toBe(c.positions.map((p) => seq[p]).join(''));
    }
  });

  it('classifies start and stop codons and preserves window cursor mapping', () => {
    const seq = `GGG${'ATG'}CCCTAGTGA` + 'ATGCCGTACGTTAA'.repeat(40);
    for (const cursor of [0, 3, 12, 77, seq.length - 1]) {
      const win = buildCodonWindow(seq, cursor, 90);
      expect(win.startPos).toBeGreaterThanOrEqual(0);
      expect(win.endPos).toBeLessThanOrEqual(seq.length);
      expect(win.sequence.length).toBeLessThanOrEqual(180);
      expect(cursor).toBeGreaterThanOrEqual(win.startPos);
      expect(cursor).toBeLessThan(win.endPos);
      expect(win.codons.map((c) => c.text).join('')).toBe(win.sequence);
      for (const codon of win.codons) {
        const fullCodon = seq.slice(codon.absStart, codon.absStart + 3);
        if (fullCodon === 'ATG') expect(codon.kind).toBe('start');
        else if (fullCodon === 'TAA' || fullCodon === 'TAG' || fullCodon === 'TGA') expect(codon.kind).toBe('stop');
        expect(codon.text).toBe(codon.positions.map((p) => seq[p]).join(''));
      }
    }
  });

  it('finds motifs with wrap-around and handles edge cases', () => {
    const seq = 'CCCTATAAATATAGGG';
    expect(findMotifPosition(seq, 'TATA', 0)).toBe(3);
    expect(findMotifPosition(seq, 'TATA', 4)).toBe(9);
    expect(findMotifPosition(seq, 'TATA', 12)).toBe(3);
    expect(findMotifPosition(seq, 'GGGG')).toBe(-1);
    expect(buildCodonWindow('', 0).codons).toEqual([]);
    expect(cellLineageColor('neural')).toMatch(/^#/);
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatGeologicalYears(2_500_000)).toBe('2.500 Ma');
  });
});

describe('layout helpers for phylogeny and branch timelines', () => {
  it('lays out phylogeny trees with parent depth less than child depth and connected bezier paths', () => {
    const nodes = [
      makePhylo('root', null, ['a', 'b']),
      makePhylo('a', 'root', ['a1', 'a2']),
      makePhylo('b', 'root', []),
      makePhylo('a1', 'a', [], true),
      makePhylo('a2', 'a', [])
    ];
    const out = layoutPhylogeny(nodes, { colGap: 120, rowGap: 40 });
    expect(out.items).toHaveLength(5);
    const byId = new Map(out.items.map((i) => [i.node.speciesId, i]));
    for (const item of out.items) {
      if (item.node.parentSpeciesId) {
        expect(item.depth).toBeGreaterThan(byId.get(item.node.parentSpeciesId)!.depth);
      }
    }
    // Leaf lanes must not overlap vertically.
    const leafYs = ['b', 'a1', 'a2'].map((id) => byId.get(id)!.y);
    expect(new Set(leafYs).size).toBe(3);
    expect(out.edges.length).toBe(4);
    for (const e of out.edges) {
      expect(e.d.startsWith('M ')).toBe(true);
      expect(e.d.includes('C ')).toBe(true);
      expect(byId.has(e.fromId)).toBe(true);
      expect(byId.has(e.toId)).toBe(true);
    }
    expect(out.width).toBeGreaterThan(300);
    expect(out.height).toBeGreaterThan(150);
  });

  it('handles orphan phylogeny nodes and empty input without crashing', () => {
    expect(layoutPhylogeny([]).items).toHaveLength(0);
    const orphan = layoutPhylogeny([makePhylo('o1', 'missing-parent', [])]);
    expect(orphan.items).toHaveLength(1);
  });

  it('lays out branch nodes with active lineage chain and parent-child bezier connectors', () => {
    const nodes = [
      makeBranch('b0', null, ['b1', 'b2'], 0, false),
      makeBranch('b1', 'b0', ['b3'], 10, false),
      makeBranch('b2', 'b0', [], 12, false),
      makeBranch('b3', 'b1', [], 25, true)
    ];
    const out = layoutBranchTree(nodes, 'b3');
    expect(out.items).toHaveLength(4);
    const xs = out.items.map((i) => i.x);
    expect(new Set(xs).size).toBe(4);
    const head = out.items.find((i) => i.node.id === 'b3')!;
    expect(head.isHead).toBe(true);
    expect(head.isActive).toBe(true);
    expect(out.edges.length).toBe(3);
    const activeEdges = out.edges.filter((e) => e.active);
    expect(activeEdges.length).toBe(2);
    for (const item of out.items) {
      expect(item.y).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(item.x)).toBe(true);
    }
  });
});

describe('i18n dictionaries and panel metadata', () => {
  it('keeps exact key parity between zh and en and non-empty translations', () => {
    const zhKeys = Object.keys(zh).sort();
    const enKeys = Object.keys(en).sort();
    expect(zhKeys).toEqual(enKeys);
    for (const k of zhKeys) {
      expect(zh[k as keyof typeof zh].trim().length).toBeGreaterThan(0);
      expect(en[k as keyof typeof en].trim().length).toBeGreaterThan(0);
    }
  });

  it('defines metadata for all 24 DockPanelIds and covers all in tool groups', () => {
    expect(ALL_PANEL_IDS).toHaveLength(24);
    expect(Object.keys(PANEL_META).sort()).toEqual([...ALL_PANEL_IDS].sort());
    const grouped = new Set(TOOL_GROUPS.flatMap((g) => g.panels));
    for (const id of ALL_PANEL_IDS) {
      expect(grouped.has(id)).toBe(true);
      expect(PANEL_META[id].titleZh.trim().length).toBeGreaterThan(0);
      expect(PANEL_META[id].titleEn.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('zero forbidden unicode symbols in UI source and strings', () => {
  const forbiddenRules: Array<{ name: string; re: RegExp }> = [
    { name: 'Extended_Pictographic emoji', re: /\p{Extended_Pictographic}/u },
    { name: 'emoji modifier or keycap or variation selector', re: /[\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u{FE00}-\u{FE0F}\u{20E3}]/u },
    { name: 'unicode arrows', re: /[\u2190-\u21FF\u27F0-\u27FF\u2900-\u297F\u2B00-\u2BFF]/u },
    { name: 'dingbats and checkmarks', re: /[\u2700-\u27BF]/u },
    { name: 'geometric shapes stars triangles', re: /[\u25A0-\u25FF]/u },
    { name: 'misc symbols technical box drawing', re: /[\u2300-\u23FF\u2500-\u257F\u2600-\u26FF]/u },
    { name: 'greek symbols', re: /[\u0370-\u03FF]/u },
    { name: 'non-ASCII math operators', re: /[\u2200-\u22FF]/u },
    { name: 'bullets middle dots ellipses dashes', re: /[\u2022\u00B7\u2026\u2013\u2014]/u }
  ];

  function collectFiles(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) collectFiles(full, out);
      else if (/\.(ts|tsx|css)$/.test(entry)) out.push(full);
    }
    return out;
  }

  it('scans components, views, i18n, icons, styles and root UI entry files with zero violations', () => {
    const srcRoot = fileURLToPath(new URL('../..', import.meta.url));
    const dirs = ['components', 'views', 'i18n', 'icons', 'styles'].map((d) => join(srcRoot, d));
    const files = dirs.flatMap((d) => collectFiles(d));
    files.push(join(srcRoot, 'App.tsx'), join(srcRoot, 'main.tsx'));

    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      for (const rule of forbiddenRules) {
        const m = content.match(rule.re);
        if (m) {
          violations.push(`${relative(srcRoot, file)} -> ${rule.name}: ${JSON.stringify(m[0])} (U+${m[0]!.codePointAt(0)!.toString(16).toUpperCase()})`);
        }
      }
    }
    expect(files.length).toBeGreaterThan(25);
    expect(violations).toEqual([]);
  });

  it('checks localized UI strings and panel metadata for forbidden symbols', () => {
    const texts = [
      ...Object.values(zh),
      ...Object.values(en),
      ...Object.values(PANEL_META).flatMap((m) => [m.titleZh, m.titleEn, m.descZh, m.descEn, m.shortZh, m.shortEn])
    ];
    for (const text of texts) {
      for (const rule of forbiddenRules) {
        expect(rule.re.test(text), `Forbidden ${rule.name} in "${text}"`).toBe(false);
      }
    }
  });
});
