export type DslNodeKind =
  | 'signal'
  | 'constant'
  | 'math'
  | 'compare'
  | 'logic'
  | 'condition'
  | 'memory'
  | 'output';

export interface DslGraphNode {
  id: string;
  kind: DslNodeKind;
  label: string;
  position: { x: number; y: number };
  config: Record<string, string | number | boolean>;
}

export interface DslGraphEdge {
  id: string;
  source: string;
  target: string;
  targetPort?: string;
}

export interface DslRuleGraph {
  id: string;
  name: string;
  version: number;
  description: string;
  nodes: DslGraphNode[];
  edges: DslGraphEdge[];
}

export interface RuleValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface RuleEvaluationContext {
  signals: Record<string, number>;
  memory?: Record<string, number>;
}

export interface RuleEvaluationResult {
  outputs: Record<string, { target: string; mode: string; value: number }>;
  memory: Record<string, number>;
  executedNodes: number;
  truncated: boolean;
}

export const MAX_DSL_NODES = 64;
export const MAX_DSL_EDGES = 128;
export const MAX_FORMULA_LENGTH = 512;

export function validateRuleGraph(graph: DslRuleGraph): RuleValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    return { valid: false, errors: ['graph structure is invalid'], warnings };
  }
  if (graph.nodes.length === 0) errors.push('graph requires at least one node');
  if (graph.nodes.length > MAX_DSL_NODES) errors.push(`node count exceeds ${MAX_DSL_NODES}`);
  if (graph.edges.length > MAX_DSL_EDGES) errors.push(`edge count exceeds ${MAX_DSL_EDGES}`);
  const ids = new Set<string>();
  for (const node of graph.nodes) {
    if (!node.id || ids.has(node.id)) errors.push(`duplicate or empty node id ${node.id}`);
    ids.add(node.id);
    if (node.kind === 'constant' && !Number.isFinite(Number(node.config.value ?? 0))) {
      errors.push(`constant node ${node.id} has non-finite value`);
    }
    if (node.kind === 'output') {
      const target = String(node.config.target ?? '');
      if (!target) errors.push(`output node ${node.id} requires a target`);
    }
  }
  const adjacency = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) {
      errors.push(`edge ${edge.id} references missing nodes`);
      continue;
    }
    const sourceNode = graph.nodes.find((n) => n.id === edge.source);
    if (sourceNode?.kind !== 'memory') {
      adjacency.set(edge.source, [...(adjacency.get(edge.source) ?? []), edge.target]);
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string) => {
    if (visiting.has(id)) {
      errors.push(`cycle detected involving node ${id}; use a memory node for temporal feedback`);
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const next of adjacency.get(id) ?? []) visit(next);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of ids) visit(id);
  const hasOutput = graph.nodes.some((n) => n.kind === 'output');
  if (!hasOutput) warnings.push('graph has no output nodes and will not affect phenotype directly');
  return { valid: errors.length === 0, errors: [...new Set(errors)], warnings };
}

export function evaluateRuleGraph(
  graph: DslRuleGraph,
  context: RuleEvaluationContext
): RuleEvaluationResult {
  const validation = validateRuleGraph(graph);
  if (!validation.valid) throw new Error(validation.errors.join('; '));
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, string[]>();
  for (const edge of graph.edges) {
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge.source]);
  }
  const memory: Record<string, number> = { ...(context.memory ?? {}) };
  const outputs: RuleEvaluationResult['outputs'] = {};
  const cache = new Map<string, number>();
  let executedNodes = 0;
  let truncated = false;

  const resolve = (id: string, depth: number): number => {
    if (depth > 32 || executedNodes > MAX_DSL_NODES * 2) {
      truncated = true;
      return 0;
    }
    if (cache.has(id)) return cache.get(id)!;
    const node = nodeMap.get(id);
    if (!node) return 0;
    executedNodes += 1;
    const sources = incoming.get(id) ?? [];
    const inputValues = sources.map((s) => resolve(s, depth + 1));
    let value = 0;
    switch (node.kind) {
      case 'signal':
        value = Number(context.signals[String(node.config.signal ?? '')] ?? 0);
        break;
      case 'constant':
        value = Number(node.config.value ?? 0);
        break;
      case 'memory':
        value = Number(memory[id] ?? node.config.initial ?? 0);
        memory[id] = inputValues[0] ?? value;
        break;
      case 'math':
        value = applyMath(String(node.config.op ?? 'add'), inputValues);
        break;
      case 'compare':
        value = applyCompare(String(node.config.op ?? 'gt'), inputValues[0] ?? 0, inputValues[1] ?? 0) ? 1 : 0;
        break;
      case 'logic':
        value = applyLogic(String(node.config.op ?? 'and'), inputValues) ? 1 : 0;
        break;
      case 'condition':
        value = (inputValues[0] ?? 0) !== 0 ? (inputValues[1] ?? 0) : (inputValues[2] ?? 0);
        break;
      case 'output': {
        const key = String(node.config.key ?? node.id);
        outputs[key] = {
          target: String(node.config.target ?? key),
          mode: String(node.config.mode ?? 'add'),
          value: sanitizeFinite(inputValues[0] ?? 0) * Number(node.config.scale ?? 1)
        };
        value = inputValues[0] ?? 0;
        break;
      }
    }
    value = sanitizeFinite(value);
    cache.set(id, value);
    return value;
  };

  for (const node of graph.nodes) {
    resolve(node.id, 0);
  }
  return { outputs, memory, executedNodes, truncated };
}

function sanitizeFinite(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(-1e6, Math.min(1e6, n));
}

function applyMath(op: string, values: number[]): number {
  const a = values[0] ?? 0;
  const b = values[1] ?? 0;
  switch (op) {
    case 'add': return values.reduce((acc, v) => acc + v, 0);
    case 'sub': return values.slice(1).reduce((acc, v) => acc - v, a);
    case 'mul': return values.reduce((acc, v) => acc * v, 1);
    case 'div': return Math.abs(b) < 1e-9 ? 0 : a / b;
    case 'min': return values.length ? Math.min(...values) : 0;
    case 'max': return values.length ? Math.max(...values) : 0;
    case 'abs': return Math.abs(a);
    case 'sin': return Math.sin(a);
    case 'cos': return Math.cos(a);
    case 'sqrt': return Math.sqrt(Math.max(0, a));
    case 'pow': return sanitizeFinite(Math.pow(Math.abs(a), Math.max(-8, Math.min(8, b))));
    case 'clamp': return Math.max(values[1] ?? 0, Math.min(values[2] ?? 1, a));
    default: return a;
  }
}

function applyCompare(op: string, a: number, b: number): boolean {
  switch (op) {
    case 'gt': case '>': return a > b;
    case 'gte': case '>=': return a >= b;
    case 'lt': case '<': return a < b;
    case 'lte': case '<=': return a <= b;
    case 'eq': case '==': return Math.abs(a - b) < 1e-6;
    case 'neq': case '!=': return Math.abs(a - b) >= 1e-6;
    default: return false;
  }
}

function applyLogic(op: string, values: number[]): boolean {
  if (op === 'or') return values.some((v) => v !== 0);
  if (op === 'not') return !(values[0] ?? 0);
  return values.every((v) => v !== 0);
}

interface Token {
  kind: 'number' | 'ident' | 'op' | 'paren' | 'comma' | 'end';
  value: string;
}

function tokenizeFormula(input: string): Token[] {
  if (input.length > MAX_FORMULA_LENGTH) throw new Error('formula exceeds maximum length');
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i]!;
    if (ch === ' ' || ch === '\t' || ch === '\n') {
      i += 1;
      continue;
    }
    if (ch >= '0' && ch <= '9' || ch === '.') {
      let num = '';
      while (i < input.length && ((input[i]! >= '0' && input[i]! <= '9') || input[i] === '.')) {
        num += input[i];
        i += 1;
      }
      if (!/^(?:\d+\.?\d*|\.\d+)$/.test(num)) throw new Error(`invalid number ${num}`);
      tokens.push({ kind: 'number', value: num });
      continue;
    }
    if (ch >= 'a' && ch <= 'z' || ch >= 'A' && ch <= 'Z' || ch === '_') {
      let ident = '';
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i]!)) {
        ident += input[i];
        i += 1;
      }
      tokens.push({ kind: 'ident', value: ident });
      continue;
    }
    const two = input.slice(i, i + 2);
    if (['>=', '<=', '==', '!='].includes(two)) {
      tokens.push({ kind: 'op', value: two });
      i += 2;
      continue;
    }
    if (['+', '-', '*', '/', '%', '>', '<'].includes(ch)) {
      tokens.push({ kind: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ kind: 'paren', value: ch });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', value: ch });
      i += 1;
      continue;
    }
    throw new Error(`unsupported character in formula at position ${i}`);
  }
  tokens.push({ kind: 'end', value: '' });
  return tokens;
}

export function evaluateFormula(formula: string, scope: Record<string, number>): number {
  const tokens = tokenizeFormula(formula);
  let pos = 0;
  const peek = () => tokens[pos]!;
  const consume = () => tokens[pos++]!;

  const parseExpression = (depth: number): number => {
    if (depth > 32) throw new Error('formula nesting too deep');
    let value = parseAdditive(depth + 1);
    while (peek().kind === 'op' && ['>', '<', '>=', '<=', '==', '!='].includes(peek().value)) {
      const op = consume().value;
      const rhs = parseAdditive(depth + 1);
      value = applyCompare(op, value, rhs) ? 1 : 0;
    }
    return value;
  };

  const parseAdditive = (depth: number): number => {
    let value = parseMultiplicative(depth + 1);
    while (peek().kind === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const rhs = parseMultiplicative(depth + 1);
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  };

  const parseMultiplicative = (depth: number): number => {
    let value = parseUnary(depth + 1);
    while (peek().kind === 'op' && ['*', '/', '%'].includes(peek().value)) {
      const op = consume().value;
      const rhs = parseUnary(depth + 1);
      if (op === '*') value *= rhs;
      else if (op === '/') value = Math.abs(rhs) < 1e-9 ? 0 : value / rhs;
      else value = Math.abs(rhs) < 1e-9 ? 0 : value % rhs;
    }
    return sanitizeFinite(value);
  };

  const parseUnary = (depth: number): number => {
    if (peek().kind === 'op' && peek().value === '-') {
      consume();
      return -parseUnary(depth + 1);
    }
    if (peek().kind === 'op' && peek().value === '+') {
      consume();
      return parseUnary(depth + 1);
    }
    return parsePrimary(depth + 1);
  };

  const parsePrimary = (depth: number): number => {
    const token = peek();
    if (token.kind === 'number') {
      consume();
      return Number(token.value);
    }
    if (token.kind === 'paren' && token.value === '(') {
      consume();
      const value = parseExpression(depth + 1);
      if (consume().value !== ')') throw new Error('missing closing parenthesis');
      return value;
    }
    if (token.kind === 'ident') {
      consume();
      if (peek().value === '(') {
        consume();
        const args: number[] = [];
        if (peek().value !== ')') {
          args.push(parseExpression(depth + 1));
          while (peek().kind === 'comma') {
            consume();
            args.push(parseExpression(depth + 1));
          }
        }
        if (consume().value !== ')') throw new Error('missing closing parenthesis in function');
        return applyFunction(token.value, args);
      }
      if (!(token.value in scope)) throw new Error(`unknown signal ${token.value}`);
      return Number(scope[token.value] ?? 0);
    }
    throw new Error(`unexpected token ${token.value}`);
  };

  const result = parseExpression(0);
  if (peek().kind !== 'end') throw new Error('unexpected trailing tokens');
  return sanitizeFinite(result);
}

function applyFunction(name: string, args: number[]): number {
  const a = args[0] ?? 0;
  switch (name) {
    case 'min': return Math.min(...args);
    case 'max': return Math.max(...args);
    case 'clamp': return Math.max(args[1] ?? 0, Math.min(args[2] ?? 1, a));
    case 'sin': return Math.sin(a);
    case 'cos': return Math.cos(a);
    case 'abs': return Math.abs(a);
    case 'sqrt': return Math.sqrt(Math.max(0, a));
    case 'exp': return sanitizeFinite(Math.exp(Math.max(-20, Math.min(20, a))));
    case 'pow': return sanitizeFinite(Math.pow(Math.abs(a), Math.max(-8, Math.min(8, args[1] ?? 1))));
    case 'if': return a !== 0 ? (args[1] ?? 0) : (args[2] ?? 0);
    default: throw new Error(`unknown formula function ${name}`);
  }
}
