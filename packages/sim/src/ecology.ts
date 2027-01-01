import type {
  BiomeZone,
  EcologyCell,
  EnvironmentSettings,
  RandomSource,
  WorldState
} from '@biology/shared';
import type { WorldTemplateInfo } from './types';

export interface ActiveDisaster {
  kind: string;
  remainingTicks: number;
  totalTicks: number;
  intensity: number;
}

export function listWorldTemplates(): WorldTemplateInfo[] {
  return [
    {
      id: 'hydrothermal-vent',
      name: '热液喷口',
      description: '深海黑烟囱喷口周边，高热、富硫化物与化学能、极度缺氧且几乎无光，适合化能合成与极端耐热生命。',
      environment: {
        temperatureBase: 76,
        lightLevel: 0.04,
        oxygenLevel: 0.16,
        nutrientRichness: 0.95,
        toxinBackground: 0.1,
        uvIntensity: 0.0,
        radiationLevel: 0.08,
        flowStrength: 0.55,
        mutationMultiplier: 1.2,
        divisionEnergyCost: 55,
        carryingCapacityScale: 1.1,
        dayLengthSeconds: 120,
        disasterFrequency: 0.35
      }
    },
    {
      id: 'sunlit-reef',
      name: '透光浅海',
      description: '阳光充沛的温暖浅海礁盘，光能、氧气与养分充足，利于光合自养、捕食与复杂视觉神经系统演化。',
      environment: {
        temperatureBase: 26,
        lightLevel: 0.94,
        oxygenLevel: 0.88,
        nutrientRichness: 0.68,
        toxinBackground: 0.015,
        uvIntensity: 0.24,
        radiationLevel: 0.02,
        flowStrength: 0.3,
        mutationMultiplier: 1,
        divisionEnergyCost: 50,
        carryingCapacityScale: 1.35,
        dayLengthSeconds: 90,
        disasterFrequency: 0.2
      }
    },
    {
      id: 'hypersaline-pool',
      name: '极端盐湖',
      description: '高盐、强蒸发、温度波动剧烈的封闭盐湖盆地，筛选渗透压调节、耐盐与抗逆膜结构。',
      environment: {
        temperatureBase: 35,
        lightLevel: 0.78,
        oxygenLevel: 0.42,
        nutrientRichness: 0.5,
        toxinBackground: 0.2,
        uvIntensity: 0.42,
        radiationLevel: 0.03,
        flowStrength: 0.12,
        mutationMultiplier: 1.45,
        divisionEnergyCost: 62,
        carryingCapacityScale: 0.8,
        dayLengthSeconds: 110,
        disasterFrequency: 0.4
      }
    },
    {
      id: 'primordial-soup',
      name: '原始热汤',
      description: '缺氧、温热、富有机分子的太古宙原始海洋，紫外强烈、突变活跃，是生命起源与快速分化的熔炉。',
      environment: {
        temperatureBase: 45,
        lightLevel: 0.36,
        oxygenLevel: 0.06,
        nutrientRichness: 0.92,
        toxinBackground: 0.05,
        uvIntensity: 0.5,
        radiationLevel: 0.12,
        flowStrength: 0.4,
        mutationMultiplier: 1.85,
        divisionEnergyCost: 42,
        carryingCapacityScale: 1.4,
        dayLengthSeconds: 75,
        disasterFrequency: 0.35
      }
    },
    {
      id: 'open-ocean',
      name: '开阔大洋',
      description: '广阔而相对稳定的大洋水体，营养盐浓度呈斑块分布，存在上升流与远洋寡营养区，驱动迁徙与感官演化。',
      environment: {
        temperatureBase: 19,
        lightLevel: 0.65,
        oxygenLevel: 0.8,
        nutrientRichness: 0.44,
        toxinBackground: 0.01,
        uvIntensity: 0.28,
        radiationLevel: 0.02,
        flowStrength: 0.62,
        mutationMultiplier: 1,
        divisionEnergyCost: 52,
        carryingCapacityScale: 1.2,
        dayLengthSeconds: 100,
        disasterFrequency: 0.25
      }
    }
  ];
}

export function createEnvironmentFromTemplate(templateId: string): EnvironmentSettings {
  const template = listWorldTemplates().find((t) => t.id === templateId) ?? listWorldTemplates()[3]!;
  return {
    worldTemplateId: template.id,
    worldTemplateName: template.name,
    temperatureBase: template.environment.temperatureBase ?? 28,
    lightLevel: template.environment.lightLevel ?? 0.6,
    oxygenLevel: template.environment.oxygenLevel ?? 0.5,
    nutrientRichness: template.environment.nutrientRichness ?? 0.7,
    toxinBackground: template.environment.toxinBackground ?? 0.03,
    uvIntensity: template.environment.uvIntensity ?? 0.2,
    radiationLevel: template.environment.radiationLevel ?? 0.02,
    flowStrength: template.environment.flowStrength ?? 0.3,
    mutationMultiplier: template.environment.mutationMultiplier ?? 1,
    divisionEnergyCost: template.environment.divisionEnergyCost ?? 50,
    carryingCapacityScale: template.environment.carryingCapacityScale ?? 1,
    lamarckianRatio: 0.35,
    learningMode: 'hebbian',
    dayLengthSeconds: template.environment.dayLengthSeconds ?? 100,
    disasterFrequency: template.environment.disasterFrequency ?? 0.2,
    catastrophesEnabled: true
  };
}

export function createBiomesForTemplate(
  templateId: string,
  worldWidth: number,
  worldHeight: number
): BiomeZone[] {
  const specs: Array<{
    name: string;
    fx: number;
    fy: number;
    radiusFrac: number;
    temperatureDelta: number;
    lightMultiplier: number;
    oxygenMultiplier: number;
    nutrientMultiplier: number;
    toxinLevel: number;
  }> =
    templateId === 'hydrothermal-vent'
      ? [
          { name: '黑烟囱主喷口', fx: 0.28, fy: 0.55, radiusFrac: 0.22, temperatureDelta: 26, lightMultiplier: 0.5, oxygenMultiplier: 0.4, nutrientMultiplier: 2.2, toxinLevel: 0.22 },
          { name: '热液羽流区', fx: 0.42, fy: 0.4, radiusFrac: 0.25, temperatureDelta: 14, lightMultiplier: 0.8, oxygenMultiplier: 0.7, nutrientMultiplier: 1.8, toxinLevel: 0.12 },
          { name: '冷泉渗漏带', fx: 0.7, fy: 0.68, radiusFrac: 0.22, temperatureDelta: -8, lightMultiplier: 1, oxygenMultiplier: 0.9, nutrientMultiplier: 1.5, toxinLevel: 0.04 },
          { name: '深海背景区', fx: 0.78, fy: 0.2, radiusFrac: 0.24, temperatureDelta: -22, lightMultiplier: 1, oxygenMultiplier: 1.3, nutrientMultiplier: 0.6, toxinLevel: 0.01 }
        ]
      : templateId === 'hypersaline-pool'
        ? [
            { name: '高盐结晶池', fx: 0.3, fy: 0.6, radiusFrac: 0.24, temperatureDelta: 7, lightMultiplier: 1.05, oxygenMultiplier: 0.6, nutrientMultiplier: 0.7, toxinLevel: 0.32 },
            { name: '盐度梯度带', fx: 0.55, fy: 0.45, radiusFrac: 0.28, temperatureDelta: 2, lightMultiplier: 1, oxygenMultiplier: 0.95, nutrientMultiplier: 1.3, toxinLevel: 0.16 },
            { name: '淡水微入流口', fx: 0.82, fy: 0.25, radiusFrac: 0.22, temperatureDelta: -5, lightMultiplier: 1.05, oxygenMultiplier: 1.3, nutrientMultiplier: 1.8, toxinLevel: 0.03 }
          ]
        : [
            { name: '富营养上升流', fx: 0.24, fy: 0.62, radiusFrac: 0.25, temperatureDelta: -3, lightMultiplier: 0.95, oxygenMultiplier: 0.9, nutrientMultiplier: 2.0, toxinLevel: 0.01 },
            { name: '暖流透光礁区', fx: 0.55, fy: 0.35, radiusFrac: 0.28, temperatureDelta: 4, lightMultiplier: 1.2, oxygenMultiplier: 1.15, nutrientMultiplier: 1.2, toxinLevel: 0.0 },
            { name: '深水静流槽', fx: 0.82, fy: 0.72, radiusFrac: 0.24, temperatureDelta: -6, lightMultiplier: 0.55, oxygenMultiplier: 0.85, nutrientMultiplier: 1.35, toxinLevel: 0.03 },
            { name: '开阔寡营养带', fx: 0.78, fy: 0.16, radiusFrac: 0.2, temperatureDelta: 1, lightMultiplier: 1.1, oxygenMultiplier: 1.05, nutrientMultiplier: 0.65, toxinLevel: 0.0 }
          ];

  return specs.map((s, i) => ({
    id: `biome_${i + 1}`,
    name: s.name,
    x: s.fx * worldWidth,
    y: s.fy * worldHeight,
    radius: s.radiusFrac * Math.min(worldWidth, worldHeight) * 1.35,
    temperatureDelta: s.temperatureDelta,
    lightMultiplier: s.lightMultiplier,
    oxygenMultiplier: s.oxygenMultiplier,
    nutrientMultiplier: s.nutrientMultiplier,
    toxinLevel: s.toxinLevel
  }));
}

function biomeWeightAt(biomes: BiomeZone[], x: number, y: number): number {
  let weight = 0;
  for (let i = 0; i < biomes.length; i += 1) {
    const b = biomes[i]!;
    const dx = x - b.x;
    const dy = y - b.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < b.radius) {
      const w = 1 - d / b.radius;
      weight += w * w;
    }
  }
  return weight;
}

export function createEcologyGrid(
  worldWidth: number,
  worldHeight: number,
  cols: number,
  rows: number,
  env: EnvironmentSettings,
  biomes: BiomeZone[]
): EcologyCell[][] {
  const grid: EcologyCell[][] = [];
  const cellW = worldWidth / cols;
  const cellH = worldHeight / rows;
  for (let r = 0; r < rows; r += 1) {
    const row: EcologyCell[] = [];
    for (let c = 0; c < cols; c += 1) {
      const x = (c + 0.5) * cellW;
      const y = (r + 0.5) * cellH;
      let tempDelta = 0;
      let lightMul = 1;
      let oxyMul = 1;
      let nutMul = 1;
      let toxAdd = 0;
      const wSum = biomeWeightAt(biomes, x, y);
      if (wSum > 0) {
        for (const b of biomes) {
          const dx = x - b.x;
          const dy = y - b.y;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d >= b.radius) continue;
          const local = 1 - d / b.radius;
          const w = local * local;
          tempDelta += b.temperatureDelta * w;
          lightMul += (b.lightMultiplier - 1) * w;
          oxyMul += (b.oxygenMultiplier - 1) * w;
          nutMul += (b.nutrientMultiplier - 1) * w;
          toxAdd += b.toxinLevel * w;
        }
      }
      // Light is brighter near the surface (top of world, smaller y) and attenuates with depth.
      const depthAtten = 0.35 + 0.65 * (1 - 0.65 * (y / worldHeight));
      const light = clamp01(env.lightLevel * lightMul * depthAtten);
      const temp = env.temperatureBase + tempDelta + 2.5 * Math.sin((x / worldWidth) * Math.PI * 2);
      const nutrients = clamp01(env.nutrientRichness * nutMul * (0.8 + 0.2 * Math.cos((y / worldHeight) * Math.PI * 4)));
      row.push({
        nutrients,
        oxygen: clamp01(env.oxygenLevel * oxyMul),
        carbonDioxide: clamp01(0.3 + 0.2 * (1 - env.oxygenLevel)),
        organicMatter: clamp01(nutrients * 0.35),
        toxin: clamp01(env.toxinBackground + toxAdd),
        temperature: temp,
        light,
        uv: clamp01(env.uvIntensity * lightMul * (0.4 + 0.6 * (1 - y / worldHeight)))
      });
    }
    grid.push(row);
  }
  return grid;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function gridCoords(world: WorldState, x: number, y: number): { row: number; col: number } {
  const rows = world.ecology.length;
  const cols = rows > 0 ? world.ecology[0]!.length : 1;
  const col = Math.max(0, Math.min(cols - 1, Math.floor((x / world.settings.worldWidth) * cols)));
  const row = Math.max(0, Math.min(rows - 1, Math.floor((y / world.settings.worldHeight) * rows)));
  return { row, col };
}

export function sampleEcology(world: WorldState, x: number, y: number): EcologyCell {
  const { row, col } = gridCoords(world, x, y);
  return world.ecology[row]![col]!;
}

let nutScratch: Float32Array = new Float32Array(0);
let oxyScratch: Float32Array = new Float32Array(0);
let toxScratch: Float32Array = new Float32Array(0);

export function stepEcology(world: WorldState, dtSeconds: number, disasters: ActiveDisaster[]): void {
  const env = world.settings.environment;
  const grid = world.ecology;
  const rows = grid.length;
  if (rows === 0) return;
  const cols = grid[0]!.length;
  const total = rows * cols;
  if (nutScratch.length !== total) {
    nutScratch = new Float32Array(total);
    oxyScratch = new Float32Array(total);
    toxScratch = new Float32Array(total);
  }

  const phase = (world.simTimeSeconds / Math.max(10, env.dayLengthSeconds)) * Math.PI * 2;
  const daylight = 0.55 + 0.45 * Math.sin(phase);

  let uvBoost = 0;
  let tempShift = 0;
  let toxinBoost = 0;
  let nutrientBoost = 0;
  let oxygenMul = 1;
  for (const d of disasters) {
    const strength = d.remainingTicks / Math.max(1, d.totalTicks);
    switch (d.kind) {
      case 'uv-surge': uvBoost += 0.75 * strength; break;
      case 'thermal-shock': tempShift += 14 * strength; break;
      case 'ice-age': tempShift -= 14 * strength; break;
      case 'toxin-bloom': toxinBoost += 0.45 * strength; break;
      case 'nutrient-boom': nutrientBoost += 0.5 * strength; break;
      case 'ocean-anoxia': oxygenMul *= 1 - 0.78 * strength; break;
      default: break;
    }
  }

  const diffusion = Math.min(0.2, 0.045 + env.flowStrength * 0.08);
  const lightBase = env.lightLevel * daylight;

  for (let r = 0; r < rows; r += 1) {
    const row = grid[r]!;
    for (let c = 0; c < cols; c += 1) {
      const cell = row[c]!;
      let sumN = 0;
      let sumO = 0;
      let sumT = 0;
      let count = 0;
      for (let dr = -1; dr <= 1; dr += 1) {
        const rr = r + dr;
        if (rr < 0 || rr >= rows) continue;
        const neighborRow = grid[rr]!;
        for (let dc = -1; dc <= 1; dc += 1) {
          const cc = c + dc;
          if (cc < 0 || cc >= cols) continue;
          const n = neighborRow[cc]!;
          sumN += n.nutrients;
          sumO += n.oxygen;
          sumT += n.toxin;
          count += 1;
        }
      }
      const idx = r * cols + c;
      const avgN = sumN / count;
      const avgO = sumO / count;
      const avgT = sumT / count;

      const yNorm = r / Math.max(1, rows - 1);
      const lightTarget = clamp01(lightBase * (0.42 + 0.58 * (1 - yNorm * 0.7)));
      cell.light += (lightTarget - cell.light) * Math.min(1, dtSeconds * 2.5);
      cell.uv = clamp01(env.uvIntensity * (0.45 + 0.55 * (1 - yNorm)) * (lightBase / Math.max(0.05, env.lightLevel)) + uvBoost);

      nutScratch[idx] = cell.nutrients + (avgN - cell.nutrients) * diffusion;
      oxyScratch[idx] = cell.oxygen + (avgO - cell.oxygen) * diffusion;
      toxScratch[idx] = cell.toxin + (avgT - cell.toxin) * diffusion;
    }
  }

  const nutrientTargetBase = clamp01(env.nutrientRichness + nutrientBoost);
  const oxygenTargetBase = clamp01(env.oxygenLevel * oxygenMul);
  for (let r = 0; r < rows; r += 1) {
    const row = grid[r]!;
    for (let c = 0; c < cols; c += 1) {
      const cell = row[c]!;
      const idx = r * cols + c;
      const targetN = nutrientTargetBase * (0.85 + 0.15 * Math.sin(c * 0.45 + r * 0.3));
      cell.nutrients = clamp01(nutScratch[idx]! + (targetN - cell.nutrients) * Math.min(0.2, dtSeconds * 0.09));
      cell.oxygen = clamp01(oxyScratch[idx]! + (oxygenTargetBase - cell.oxygen) * Math.min(0.3, dtSeconds * 0.25));
      cell.toxin = clamp01(toxScratch[idx]! + (clamp01(env.toxinBackground + toxinBoost) - cell.toxin) * Math.min(0.2, dtSeconds * 0.08));
      // Remineralization of organic detritus back into dissolved nutrients.
      const remin = Math.min(cell.organicMatter, cell.organicMatter * dtSeconds * 0.08);
      cell.organicMatter = clamp01(cell.organicMatter - remin + dtSeconds * 0.004);
      cell.nutrients = clamp01(cell.nutrients + remin * 0.8);
      cell.carbonDioxide = clamp01(cell.carbonDioxide + (0.35 - cell.carbonDioxide) * dtSeconds * 0.1);
      const targetTemp = env.temperatureBase + tempShift + 3 * Math.sin((c / cols) * Math.PI * 2) - (r / rows) * 4;
      cell.temperature += (targetTemp - cell.temperature) * Math.min(1, dtSeconds * 0.35);
    }
  }
}

export function patchEnvironment(env: EnvironmentSettings, patch: Partial<EnvironmentSettings>): EnvironmentSettings {
  const next = { ...env };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (typeof value === 'number' && !Number.isFinite(value)) continue;
    (next as unknown as Record<string, unknown>)[key] = value;
  }
  return next;
}

export function seedDisaster(
  kind: string,
  env: EnvironmentSettings,
  grid: EcologyCell[][],
  world: WorldState,
  rng: RandomSource
): ActiveDisaster {
  const durationTicks = kind === 'ice-age' ? 260 : kind === 'uv-surge' ? 140 : 110;
  // Immediate impulse on ecology grid for visible rapid effect.
  for (let r = 0; r < grid.length; r += 1) {
    for (let c = 0; c < grid[r]!.length; c += 1) {
      const cell = grid[r]![c]!;
      switch (kind) {
        case 'uv-surge': cell.uv = clamp01(cell.uv + 0.6); break;
        case 'thermal-shock': cell.temperature += 12 * (rng.next() > 0.3 ? 1 : -1); break;
        case 'ice-age': cell.temperature -= 10; break;
        case 'toxin-bloom': cell.toxin = clamp01(cell.toxin + 0.42); break;
        case 'nutrient-boom': cell.nutrients = clamp01(cell.nutrients + 0.55); cell.organicMatter = clamp01(cell.organicMatter + 0.4); break;
        case 'ocean-anoxia': cell.oxygen = clamp01(cell.oxygen * 0.2); break;
        default: break;
      }
    }
  }
  void env;
  void world;
  return { kind, remainingTicks: durationTicks, totalTicks: durationTicks, intensity: 1 };
}
