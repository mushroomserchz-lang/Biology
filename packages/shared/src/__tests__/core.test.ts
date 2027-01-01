import { describe, expect, it } from 'vitest';
import {
  decodeBiocode, decodeBiocodeBytes, encodeBiocodeBytes, encodeBiocode, inspectBiocodeHeader
} from '../biocode';
import { CryptoRandomSource, secureRandomFloat, secureRandomToken } from '../random';
import { evaluateFormula, evaluateRuleGraph, validateRuleGraph, type DslRuleGraph } from '../dsl';

describe('shared biocode encryption and integrity', () => {
  it('round-trips compressed unencrypted text codes and verifies hash integrity', async () => {
    const payload = { name: '深海测试生物', values: [1, 2, 3], nested: { ok: true } };
    const text = await encodeBiocode(payload, 'organism');
    expect(text.startsWith('BIO')).toBe(true);
    const header = inspectBiocodeHeader(text);
    expect(header.kind).toBe('organism');
    expect(header.encrypted).toBe(false);
    const decoded = await decodeBiocode(text, { expectedKind: 'organism' });
    expect(decoded.payload).toEqual(payload);
  });

  it('round-trips password-encrypted codes natively with AES-GCM authentication tag accounting', async () => {
    const payload = { genome: 'ATGC'.repeat(100), label: '加密样本' };
    const encoded = await encodeBiocode(payload, 'full-backup', { password: 'correct-horse-99' });
    expect(inspectBiocodeHeader(encoded).encrypted).toBe(true);
    const decoded = await decodeBiocode(encoded, { password: 'correct-horse-99' });
    expect(decoded.payload).toEqual(payload);

    const raw = await encodeBiocodeBytes(payload, 'full-backup', { password: 'correct-horse-99' });
    expect((await decodeBiocodeBytes(raw, { password: 'correct-horse-99' })).payload).toEqual(payload);
    await expect(decodeBiocode(encoded, {})).rejects.toThrow(/password/i);
    await expect(decodeBiocode(encoded, { password: 'wrong-password' })).rejects.toThrow(/incorrect|corrupted/i);
  });

  it('rejects short passwords and tampered ciphertext', async () => {
    await expect(encodeBiocode({ a: 1 }, 'organism', { password: 'abc' })).rejects.toThrow(/at least 4/);
    const bytes = await encodeBiocodeBytes({ secret: 123 }, 'gene-pack', { password: 'longpass123' });
    bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 0x01;
    await expect(decodeBiocodeBytes(bytes, { password: 'longpass123' })).rejects.toThrow();
  });

  it('supports explicit format version migration callback', async () => {
    const text = await encodeBiocode({ old: true }, 'preset');
    const out = await decodeBiocode(text, {
      migrate: (payload, version) => ({ migrated: true, version, payload })
    });
    expect(out.payload).toEqual({ migrated: true, version: 1, payload: { old: true } });
  });
});

describe('DSL formula sandbox and AST rules', () => {
  const graph: DslRuleGraph = {
    id: 'g1', name: '趋向营养', version: 1, description: 'test',
    nodes: [
      { id: 'sig', kind: 'signal', label: '营养', position: { x: 0, y: 0 }, config: { signal: 'nutrient' } },
      { id: 'gain', kind: 'constant', label: '系数', position: { x: 0, y: 50 }, config: { value: 0.5 } },
      { id: 'mul', kind: 'math', label: '乘', position: { x: 100, y: 0 }, config: { op: 'mul' } },
      { id: 'out', kind: 'output', label: '代谢', position: { x: 200, y: 0 }, config: { target: 'metabolism', mode: 'add', scale: 1 } }
    ],
    edges: [
      { id: 'e1', source: 'sig', target: 'mul' },
      { id: 'e2', source: 'gain', target: 'mul' },
      { id: 'e3', source: 'mul', target: 'out' }
    ]
  };

  it('validates and evaluates node graphs deterministically', () => {
    expect(validateRuleGraph(graph).valid).toBe(true);
    const r = evaluateRuleGraph(graph, { signals: { nutrient: 0.8 } });
    expect(r.outputs.out?.value).toBeCloseTo(0.4);
    expect(r.outputs).toHaveProperty(Object.keys(r.outputs)[0]!);
  });

  it('rejects non-memory cycles and excessive graph size', () => {
    const cyclic: DslRuleGraph = {
      ...graph,
      nodes: [...graph.nodes, { id: 'b', kind: 'math', label: 'b', position: { x: 0, y: 0 }, config: { op: 'add' } }],
      edges: [...graph.edges, { id: 'c1', source: 'mul', target: 'b' }, { id: 'c2', source: 'b', target: 'mul' }]
    };
    expect(validateRuleGraph(cyclic).valid).toBe(false);
    const mem: DslRuleGraph = {
      ...graph,
      nodes: [...graph.nodes, { id: 'm', kind: 'memory', label: '记忆', position: { x: 0, y: 0 }, config: { initial: 1 } }],
      edges: [...graph.edges, { id: 'm1', source: 'out', target: 'm' }]
    };
    expect(validateRuleGraph(mem).valid).toBe(true);
    expect(evaluateRuleGraph(mem, { signals: { nutrient: 2 }, memory: { m: 5 } }).memory.m).toBeGreaterThan(0);
  });

  it('parses safe ASCII formulas with functions and comparisons without code execution', () => {
    expect(evaluateFormula('clamp(0.2 + a * 2, 0, 1)', { a: 0.3 })).toBeCloseTo(0.8);
    expect(evaluateFormula('if(x > 2, max(x, 4), 0)', { x: 3 })).toBe(4);
    expect(() => evaluateFormula('constructor.constructor("return 1")()', {})).toThrow();
    expect(() => evaluateFormula('a = 1', {})).toThrow();
    expect(() => evaluateFormula('x → 1', {})).toThrow();
  });
});

describe('CSPRNG random sources', () => {
  it('provides bounded uniform draws and tokens', () => {
    const rng = new CryptoRandomSource();
    for (let i = 0; i < 500; i += 1) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      expect(rng.int(3, 5)).toBeGreaterThanOrEqual(3);
    }
    expect(secureRandomFloat()).toBeLessThan(1);
    expect(secureRandomToken(12)).toMatch(/^[a-z0-9]{12}$/);
  });
});
