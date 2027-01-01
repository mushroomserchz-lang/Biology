import type {
  BrainSnapshot,
  GenomeExpression,
  LearningMode,
  NeuralNetworkState,
  RandomSource
} from '@biology/shared';
import { clamp, lerp, t } from './utils';

export const BRAIN_INPUT_SIZE = 16;
export const BRAIN_OUTPUT_SIZE = 8;
export const OUT_THRUST = 0;
export const OUT_TURN = 1;
export const OUT_FEED = 2;
export const OUT_MATE = 3;
export const OUT_STING = 4;
export const OUT_BIO = 5;
export const OUT_REST = 6;
export const OUT_DEPTH = 7;

export interface SpeciesCritic {
  weights: number[];
  bias: number;
  updates: number;
}

export function hiddenSizeForExpression(expression: GenomeExpression): number {
  const signal = 0.5 * t(expression, 'memoryPlasticity') + 0.5 * t(expression, 'learnRate');
  return clamp(Math.round(12 + signal * 12), 12, 24);
}

export function defaultBrainConfig(expression: GenomeExpression, mode: LearningMode, inheritedLamarck?: number): BrainSnapshot['config'] {
  return {
    mode,
    plasticityRate: clamp(0.015 + 0.07 * t(expression, 'learnRate'), 0.005, 0.2),
    hebbianRate: clamp(0.012 + 0.05 * t(expression, 'memoryPlasticity'), 0.004, 0.15),
    actorLearningRate: clamp(0.008 + 0.04 * t(expression, 'learnRate'), 0.004, 0.12),
    gamma: clamp(0.86 + 0.12 * t(expression, 'rlGamma'), 0.8, 0.98),
    lamarckianInheritanceRatio: clamp(inheritedLamarck ?? 0.4, 0, 1)
  };
}

export interface BrainCreationOptions {
  parentBrains?: BrainSnapshot[];
  lamarckianBlend?: number;
  mutationStrength?: number;
  exactClone?: boolean;
}

export function createBrain(
  expression: GenomeExpression,
  mode: LearningMode,
  rng: RandomSource,
  options: BrainCreationOptions = {}
): BrainSnapshot {
  const hiddenSize = hiddenSizeForExpression(expression);
  const parentBrains = options.parentBrains ?? [];
  const primaryParent = parentBrains[0];
  const hidden = primaryParent && parentBrains.every((p) => p.network.hiddenSize === primaryParent.network.hiddenSize)
    ? primaryParent.network.hiddenSize
    : hiddenSize;

  const config = defaultBrainConfig(expression, mode, primaryParent?.config.lamarckianInheritanceRatio);
  if (options.lamarckianBlend !== undefined) {
    config.lamarckianInheritanceRatio = clamp(options.lamarckianBlend, 0, 1);
  }

  const network: NeuralNetworkState = {
    inputSize: BRAIN_INPUT_SIZE,
    hiddenSize: hidden,
    outputSize: BRAIN_OUTPUT_SIZE,
    w1: new Array<number>(hidden * BRAIN_INPUT_SIZE),
    b1: new Array<number>(hidden),
    w2: new Array<number>(BRAIN_OUTPUT_SIZE * hidden),
    b2: new Array<number>(BRAIN_OUTPUT_SIZE),
    trace1: new Array<number>(hidden * BRAIN_INPUT_SIZE).fill(0),
    trace2: new Array<number>(BRAIN_OUTPUT_SIZE * hidden).fill(0),
    lastInputs: new Array<number>(BRAIN_INPUT_SIZE).fill(0),
    lastHidden: new Array<number>(hidden).fill(0),
    lastOutputs: [0.5, 0, 0.3, 0, 0, 0, 0, 0].slice(0, BRAIN_OUTPUT_SIZE),
    lastReward: 0,
    cumulativeReward: 0,
    firingRateHz: new Array<number>(hidden).fill(0)
  };

  for (let j = 0; j < hidden; j += 1) {
    for (let i = 0; i < BRAIN_INPUT_SIZE; i += 1) {
      network.w1[j * BRAIN_INPUT_SIZE + i] = rng.gaussian() * 0.42;
    }
    network.b1[j] = rng.gaussian() * 0.1;
  }
  for (let k = 0; k < BRAIN_OUTPUT_SIZE; k += 1) {
    for (let j = 0; j < hidden; j += 1) {
      network.w2[k * hidden + j] = rng.gaussian() * 0.5;
    }
    network.b2[k] = k === OUT_THRUST ? 0.4 : k === OUT_FEED ? 0.25 : 0;
  }

  const criticWeights = new Array<number>(BRAIN_INPUT_SIZE).fill(0);
  let criticBias = 0;
  let criticUpdates = 0;
  if (parentBrains.length > 0) {
    for (let i = 0; i < BRAIN_INPUT_SIZE; i += 1) {
      let sum = 0;
      for (const p of parentBrains) sum += p.criticWeights[i] ?? 0;
      criticWeights[i] = sum / parentBrains.length;
    }
    criticBias = parentBrains.reduce((acc, p) => acc + p.criticBias, 0) / parentBrains.length;
  }

  const brain: BrainSnapshot = {
    network,
    config,
    criticWeights,
    criticBias,
    criticUpdates
  };

  if (parentBrains.length > 0) {
    inheritLearnedBrain(brain, parentBrains, {
      ratio: options.exactClone ? 1 : clamp(options.lamarckianBlend ?? config.lamarckianInheritanceRatio, 0, 1),
      noise: options.exactClone ? 0 : 0.035,
      mutationStrength: options.exactClone ? 0 : (options.mutationStrength ?? 0.2),
      rng
    });
  }

  return brain;
}

export function inheritLearnedBrain(
  child: BrainSnapshot,
  parents: BrainSnapshot[],
  params: { ratio: number; noise: number; mutationStrength: number; rng: RandomSource }
): void {
  const { ratio, noise, mutationStrength, rng } = params;
  const net = child.network;
  const usable = parents.filter((p) => p.network.hiddenSize === net.hiddenSize);
  const donors = usable.length > 0 ? usable : parents;
  const donorHidden = donors[0]!.network.hiddenSize;
  const overlapH = Math.min(net.hiddenSize, donorHidden);

  const blendWeight = (childArr: number[], index: number, extract: (p: BrainSnapshot) => number[], scalePrior: number): number => {
    const prior = childArr[index] ?? 0;
    let parentSum = 0;
    let count = 0;
    for (const p of donors) {
      const arr = extract(p);
      if (index < arr.length) {
        parentSum += arr[index]!;
        count += 1;
      }
    }
    const inherited = count > 0 ? parentSum / count : prior * scalePrior;
    let value = prior * (1 - ratio) + inherited * ratio;
    if (noise > 0) value += rng.gaussian() * noise;
    if (mutationStrength > 0) {
      const rate = clamp(0.06 + mutationStrength * 0.45, 0.02, 0.5);
      if (rng.next() < rate) {
        value += rng.gaussian() * (0.12 + 0.35 * mutationStrength);
      }
    }
    return clamp(value, -4, 4);
  };

  for (let j = 0; j < net.hiddenSize; j += 1) {
    for (let i = 0; i < net.inputSize; i += 1) {
      const idx = j * net.inputSize + i;
      if (j < overlapH) {
        net.w1[idx] = blendWeight(net.w1, idx, (p) => p.network.w1, 0.4);
      }
    }
    net.b1[j] = blendWeight(net.b1, j, (p) => p.network.b1, 0.2);
  }
  for (let k = 0; k < net.outputSize; k += 1) {
    for (let j = 0; j < net.hiddenSize; j += 1) {
      const idx = k * net.hiddenSize + j;
      if (j < overlapH) {
        net.w2[idx] = blendWeight(net.w2, idx, (p) => p.network.w2, 0.5);
      }
    }
    net.b2[k] = blendWeight(net.b2, k, (p) => p.network.b2, 0.2);
  }

  for (let i = 0; i < child.criticWeights.length; i += 1) {
    const prior = child.criticWeights[i] ?? 0;
    const parentMean = donors.reduce((acc, p) => acc + (p.criticWeights[i] ?? 0), 0) / donors.length;
    let v = prior * (1 - ratio) + parentMean * ratio;
    if (noise > 0) v += rng.gaussian() * noise;
    child.criticWeights[i] = clamp(v, -4, 4);
  }
  child.criticBias = clamp(child.criticBias * (1 - ratio) + donors.reduce((acc, p) => acc + p.criticBias, 0) / donors.length * ratio, -4, 4);
  child.network.cumulativeReward = optionsExactCumulative(parents, ratio);
}

function optionsExactCumulative(parents: BrainSnapshot[], ratio: number): number {
  if (ratio < 0.5) return 0;
  return parents.reduce((acc, p) => acc + p.network.cumulativeReward, 0) / parents.length * ratio * 0.5;
}

export function forwardNetwork(network: NeuralNetworkState, inputs: number[]): { hidden: number[]; outputs: number[] } {
  const { inputSize, hiddenSize, outputSize, w1, b1, w2, b2 } = network;
  const hidden = new Array<number>(hiddenSize);
  for (let j = 0; j < hiddenSize; j += 1) {
    let sum = b1[j] ?? 0;
    const rowOffset = j * inputSize;
    for (let i = 0; i < inputSize; i += 1) {
      const inputVal = inputs[i] ?? 0;
      sum += (w1[rowOffset + i] ?? 0) * (inputVal > 1.5 ? 1.5 : inputVal < -1.5 ? -1.5 : inputVal);
    }
    hidden[j] = Math.tanh(sum);
  }
  const outputs = new Array<number>(outputSize);
  for (let k = 0; k < outputSize; k += 1) {
    let sum = b2[k] ?? 0;
    const rowOffset = k * hiddenSize;
    for (let j = 0; j < hiddenSize; j += 1) {
      sum += (w2[rowOffset + j] ?? 0) * hidden[j]!;
    }
    outputs[k] = Math.tanh(sum);
  }
  return { hidden, outputs };
}

export function forwardAndStore(brain: BrainSnapshot, inputs: number[]): number[] {
  const cleanInputs = new Array<number>(BRAIN_INPUT_SIZE);
  for (let i = 0; i < BRAIN_INPUT_SIZE; i += 1) {
    const v = inputs[i] ?? 0;
    cleanInputs[i] = Number.isFinite(v) ? clamp(v, -1.5, 1.5) : 0;
  }
  cleanInputs[BRAIN_INPUT_SIZE - 1] = 1;
  const { hidden, outputs } = forwardNetwork(brain.network, cleanInputs);
  brain.network.lastInputs = cleanInputs;
  brain.network.lastHidden = hidden;
  brain.network.lastOutputs = outputs;
  return outputs;
}

function criticValue(brain: BrainSnapshot, inputs: number[]): number {
  let v = brain.criticBias;
  for (let i = 0; i < Math.min(inputs.length, brain.criticWeights.length); i += 1) {
    v += brain.criticWeights[i]! * inputs[i]!;
  }
  return Number.isFinite(v) ? v : 0;
}

export function compactBrainNumbers(brain: BrainSnapshot): void {
  const round4 = (v: number) => Math.round(v * 10000) / 10000;
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const net = brain.network;
  for (let i = 0; i < net.w1.length; i += 1) {
    net.w1[i] = round4(net.w1[i]!);
    net.trace1[i] = round3(net.trace1[i]!);
  }
  for (let i = 0; i < net.w2.length; i += 1) {
    net.w2[i] = round4(net.w2[i]!);
    net.trace2[i] = round3(net.trace2[i]!);
  }
  for (let i = 0; i < net.b1.length; i += 1) net.b1[i] = round4(net.b1[i]!);
  for (let i = 0; i < net.b2.length; i += 1) net.b2[i] = round4(net.b2[i]!);
  for (let i = 0; i < net.firingRateHz.length; i += 1) net.firingRateHz[i] = round3(net.firingRateHz[i]!);
  for (let i = 0; i < brain.criticWeights.length; i += 1) brain.criticWeights[i] = round4(brain.criticWeights[i]!);
  brain.criticBias = round4(brain.criticBias);
}

export function applyBrainLearning(
  brain: BrainSnapshot,
  currentInputs: number[],
  reward: number,
  dtSeconds: number,
  speciesCritic?: SpeciesCritic,
  externalMutationMultiplier = 1
): void {
  const net = brain.network;
  const r = Number.isFinite(reward) ? clamp(reward, -4, 4) : 0;
  net.lastReward = r;
  net.cumulativeReward += r;

  const mode = brain.config.mode;
  const prevInputs = net.lastInputs.length === net.inputSize ? net.lastInputs : currentInputs;
  const prevHidden = net.lastHidden.length === net.hiddenSize ? net.lastHidden : new Array<number>(net.hiddenSize).fill(0);
  const prevOutputs = net.lastOutputs.length === net.outputSize ? net.lastOutputs : new Array<number>(net.outputSize).fill(0);

  const stepFactor = clamp(dtSeconds / 0.25, 0.2, 4);
  const safeClamp = (v: number) => clamp(Number.isFinite(v) ? v : 0, -4, 4);

  if (mode === 'hebbian' || mode === 'hybrid') {
    const lr = brain.config.hebbianRate * stepFactor;
    const mod = clamp(r, -1.5, 1.5);
    const traceDecay = Math.pow(0.86, stepFactor);
    for (let j = 0; j < net.hiddenSize; j += 1) {
      const post = prevHidden[j]!;
      for (let i = 0; i < net.inputSize; i += 1) {
        const idx = j * net.inputSize + i;
        const pre = prevInputs[i] ?? 0;
        const trace = (net.trace1[idx] ?? 0) * traceDecay + pre * post * 0.25;
        net.trace1[idx] = clamp(trace, -6, 6);
        const w = net.w1[idx] ?? 0;
        net.w1[idx] = safeClamp(w + lr * trace * mod - w * 0.0015 * stepFactor);
      }
      net.b1[j] = safeClamp((net.b1[j] ?? 0) + lr * mod * post * 0.05);
    }
    for (let k = 0; k < net.outputSize; k += 1) {
      const post = prevOutputs[k]!;
      for (let j = 0; j < net.hiddenSize; j += 1) {
        const idx = k * net.hiddenSize + j;
        const trace = (net.trace2[idx] ?? 0) * traceDecay + prevHidden[j]! * post * 0.35;
        net.trace2[idx] = clamp(trace, -6, 6);
        const w = net.w2[idx] ?? 0;
        net.w2[idx] = safeClamp(w + lr * 1.4 * trace * mod - w * 0.0015 * stepFactor);
      }
      net.b2[k] = safeClamp((net.b2[k] ?? 0) + lr * mod * (post >= 0 ? 1 : -1) * 0.04);
    }
  }

  if (mode === 'actor-critic' || mode === 'hybrid') {
    const gamma = brain.config.gamma;
    const vCur = criticValue(brain, prevInputs);
    const vNext = criticValue(brain, currentInputs);
    const delta = clamp(r + gamma * vNext - vCur, -6, 6);
    const criticLr = clamp(brain.config.actorLearningRate * 1.6, 0.004, 0.2) * stepFactor;
    const actorLr = brain.config.actorLearningRate * stepFactor;

    for (let i = 0; i < brain.criticWeights.length; i += 1) {
      const inputVal = prevInputs[i] ?? 0;
      brain.criticWeights[i] = safeClamp(brain.criticWeights[i]! + criticLr * delta * inputVal);
    }
    brain.criticBias = safeClamp(brain.criticBias + criticLr * delta);
    brain.criticUpdates += 1;

    if (speciesCritic) {
      for (let i = 0; i < speciesCritic.weights.length; i += 1) {
        speciesCritic.weights[i] = lerp(speciesCritic.weights[i] ?? 0, brain.criticWeights[i]!, 0.02);
      }
      speciesCritic.bias = lerp(speciesCritic.bias, brain.criticBias, 0.02);
      speciesCritic.updates += 1;
      for (let i = 0; i < brain.criticWeights.length; i += 1) {
        brain.criticWeights[i] = lerp(brain.criticWeights[i]!, speciesCritic.weights[i]!, 0.04);
      }
    }

    const lambdaTrace = Math.pow(0.9, stepFactor);
    for (let k = 0; k < net.outputSize; k += 1) {
      for (let j = 0; j < net.hiddenSize; j += 1) {
        const idx = k * net.hiddenSize + j;
        const trace = (net.trace2[idx] ?? 0) * lambdaTrace + prevHidden[j]! * 0.2;
        net.trace2[idx] = clamp(trace, -6, 6);
        const w = net.w2[idx] ?? 0;
        net.w2[idx] = safeClamp(w + actorLr * delta * trace - w * 0.001 * stepFactor);
      }
      net.b2[k] = safeClamp((net.b2[k] ?? 0) + actorLr * delta * 0.05);
    }
    for (let j = 0; j < net.hiddenSize; j += 1) {
      for (let i = 0; i < net.inputSize; i += 1) {
        const idx = j * net.inputSize + i;
        const trace = (net.trace1[idx] ?? 0) * lambdaTrace + (prevInputs[i] ?? 0) * prevHidden[j]! * 0.2;
        net.trace1[idx] = clamp(trace, -6, 6);
        const w = net.w1[idx] ?? 0;
        net.w1[idx] = safeClamp(w + actorLr * 0.35 * delta * trace - w * 0.001 * stepFactor);
      }
    }
  }

  if (mode === 'evolutionary' || mode === 'hybrid') {
    // Passive evaluation of reward landscape; heritable weight exploration happens at reproduction.
    const microLr = mode === 'evolutionary' ? brain.config.plasticityRate * 0.12 : 0;
    if (microLr > 0 && Math.abs(r) > 0.05) {
      for (let k = 0; k < net.outputSize; k += 1) {
        for (let j = 0; j < net.hiddenSize; j += 1) {
          const idx = k * net.hiddenSize + j;
          net.w2[idx] = safeClamp((net.w2[idx] ?? 0) + microLr * clamp(r, -1, 1) * prevHidden[j]! * 0.1);
        }
      }
    }
  }

  for (let j = 0; j < net.firingRateHz.length; j += 1) {
    net.firingRateHz[j] = clamp(lerp(net.firingRateHz[j] ?? 0, Math.abs(prevHidden[j] ?? 0) * 85, 0.12), 0, 120);
  }
  void externalMutationMultiplier;
}
