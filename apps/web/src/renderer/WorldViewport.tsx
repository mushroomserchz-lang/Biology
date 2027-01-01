import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { BackgroundPool, RenderOrganism, WorldRenderSnapshot } from '@biology/shared';
import type { WorldViewportProps } from '../contracts';
import { useWorkbenchStore } from '../store/workbench';
import { ViewportOverlay } from './ViewportOverlay';

const MAX_DETAILED_ORGANISMS = 260;
const MAX_BACKGROUND_POOL_MOTES = 10000;
const MAX_OVERFLOW_MOTES = 3000;

const SCENE_SPAN_X = 220;
const SCENE_SPAN_Y = 130;
const SCENE_SPAN_Z = 90;

function normalizeHue(hue: number): number {
  if (!Number.isFinite(hue)) return 0.5;
  const unit = hue > 1.5 ? hue / 360 : hue;
  return ((unit % 1) + 1) % 1;
}

function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface OrganismVisual {
  id: string;
  group: THREE.Group;
  bodyHolder: THREE.Group;
  membraneMaterial: THREE.MeshPhysicalMaterial;
  nucleusMaterial: THREE.MeshBasicMaterial;
  nucleus: THREE.Mesh;
  lobes: THREE.Mesh[];
  tentacleHolder: THREE.Group;
  tentacles: THREE.Mesh[];
  targetPosition: THREE.Vector3;
  basePosition: THREE.Vector3;
  targetHeading: number;
  currentHeading: number;
  targetScale: number;
  phase: number;
  lobeSignature: string;
  hue: number;
  flagellaTarget: number;
  lastSeenAt: number;
}

interface SceneHandles {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  renderer: THREE.WebGLRenderer;
  detailMap: Map<string, OrganismVisual>;
  backgroundMesh: THREE.InstancedMesh;
  overflowMesh: THREE.InstancedMesh;
  selectionRing: THREE.Mesh;
  selectionLight: THREE.PointLight;
  beams: THREE.Mesh[];
  snowPoints: THREE.Points;
  glowPoints: THREE.Points;
  unitSphere: THREE.SphereGeometry;
  nucleusGeo: THREE.SphereGeometry;
  moteGeo: THREE.IcosahedronGeometry;
  tentacleGeos: THREE.TubeGeometry[];
  tentacleMaterial: THREE.Material;
  sharedMaterials: Set<THREE.Material>;
}

interface TweenState {
  startTime: number;
  duration: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
}

function scenePositionFor(x: number, y: number, depthLayer: number, worldWidth: number, worldHeight: number, out: THREE.Vector3): THREE.Vector3 {
  const w = worldWidth > 0 ? worldWidth : 1200;
  const h = worldHeight > 0 ? worldHeight : 1200;
  return out.set(
    (x / w - 0.5) * SCENE_SPAN_X,
    (0.5 - y / h) * SCENE_SPAN_Y,
    ((depthLayer ?? 0.2) - 0.2) * SCENE_SPAN_Z
  );
}

function computeSceneScale(r: RenderOrganism): number {
  const cbrtCells = Math.cbrt(Math.max(1, r.cellCount));
  const sizeFromRadius = r.radius * 0.42 * (0.7 + cbrtCells * 0.3);
  const s = Math.max(0.85, Math.min(10, sizeFromRadius));
  return s;
}

function createTentacleGeometries(): THREE.TubeGeometry[] {
  const geos: THREE.TubeGeometry[] = [];
  for (let variant = 0; variant < 3; variant += 1) {
    const phase = variant * 1.7;
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 7; i += 1) {
      const t = i / 7;
      points.push(
        new THREE.Vector3(
          -t * 3.2,
          Math.sin(t * Math.PI * 2 + phase) * 0.28 * t,
          Math.cos(t * Math.PI * 1.6 + phase) * 0.3 * t
        )
      );
    }
    const curve = new THREE.CatmullRomCurve3(points);
    geos.push(new THREE.TubeGeometry(curve, 18, 0.055, 5, false));
  }
  return geos;
}

function createOrganismVisual(handles: SceneHandles, org: RenderOrganism, hue: number): OrganismVisual {
  const group = new THREE.Group();
  group.userData.organismId = org.id;

  const bodyHolder = new THREE.Group();
  group.add(bodyHolder);

  const color = new THREE.Color().setHSL(hue, 0.72, 0.52);
  const emissive = new THREE.Color().setHSL(hue, 0.85, 0.28);
  const membraneMaterial = new THREE.MeshPhysicalMaterial({
    color,
    emissive,
    emissiveIntensity: 0.25 + org.bioluminescence * 0.8,
    transparent: true,
    opacity: 0.78,
    roughness: 0.3,
    metalness: 0.04,
    clearcoat: 0.65,
    clearcoatRoughness: 0.25,
    depthWrite: false,
    side: THREE.FrontSide
  });

  const nucleusMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setHSL(hue, 0.45, 0.82)
  });
  const nucleus = new THREE.Mesh(handles.nucleusGeo, nucleusMaterial);
  nucleus.scale.setScalar(0.42);
  nucleus.renderOrder = 1;
  bodyHolder.add(nucleus);

  // Pre-allocate up to 7 organic lobes per organism (toggle visibility by morphology size).
  const lobes: THREE.Mesh[] = [];
  for (let i = 0; i < 7; i += 1) {
    const mesh = new THREE.Mesh(handles.unitSphere, membraneMaterial);
    mesh.renderOrder = 2;
    mesh.userData.organismId = org.id;
    mesh.visible = i === 0;
    bodyHolder.add(mesh);
    lobes.push(mesh);
  }

  const tentacleHolder = new THREE.Group();
  const tentacles: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i += 1) {
    const geo = handles.tentacleGeos[i % handles.tentacleGeos.length]!;
    const m = new THREE.Mesh(geo, handles.tentacleMaterial);
    m.visible = false;
    m.userData.organismId = org.id;
    m.renderOrder = 3;
    tentacleHolder.add(m);
    tentacles.push(m);
  }
  group.add(tentacleHolder);

  handles.scene.add(group);

  return {
    id: org.id,
    group,
    bodyHolder,
    membraneMaterial,
    nucleusMaterial,
    nucleus,
    lobes,
    tentacleHolder,
    tentacles,
    targetPosition: new THREE.Vector3(),
    basePosition: new THREE.Vector3(),
    targetHeading: -org.heading,
    currentHeading: -org.heading,
    targetScale: computeSceneScale(org),
    phase: (hashString(org.id) % 1000) / 100,
    lobeSignature: '',
    hue,
    flagellaTarget: org.flagellaCount,
    lastSeenAt: performance.now()
  };
}

function updateVisualAppearance(visual: OrganismVisual, org: RenderOrganism, hue: number): void {
  visual.flagellaTarget = org.flagellaCount;
  visual.targetScale = computeSceneScale(org) * (0.75 + org.health * 0.25) * (org.alive ? 1 : 0.75);

  if (Math.abs(visual.hue - hue) > 0.002) {
    visual.hue = hue;
    visual.membraneMaterial.color.setHSL(hue, 0.72, 0.5);
    visual.membraneMaterial.emissive.setHSL(hue, 0.85, 0.26);
    visual.nucleusMaterial.color.setHSL(hue, 0.45, 0.8);
  }
  visual.membraneMaterial.emissiveIntensity = 0.22 + Math.min(1, org.bioluminescence * 1.5) * 0.9;

  const sig = `${Math.min(7, org.cellCount)}:${Math.min(6, Math.ceil(org.flagellaCount / 2))}`;
  if (sig !== visual.lobeSignature) {
    visual.lobeSignature = sig;
    const lobeCount = Math.max(1, Math.min(7, org.cellCount <= 1 ? 1 : Math.ceil(Math.cbrt(org.cellCount) * 2.1)));
    const seedRand = mulberry32(hashString(org.id));
    for (let i = 0; i < visual.lobes.length; i += 1) {
      const lobe = visual.lobes[i]!;
      const visible = i < lobeCount;
      lobe.visible = visible;
      if (!visible) continue;
      if (i === 0) {
        lobe.position.set(0, 0, 0);
        lobe.scale.set(1.05, 0.88, 0.94);
      } else {
        const spread = 0.72 + seedRand() * 0.35;
        const xOff = (i - (lobeCount - 1) * 0.42) * 0.58;
        const yOff = (seedRand() - 0.5) * spread;
        const zOff = (seedRand() - 0.5) * spread;
        const r = Math.max(0.42, 0.86 - i * 0.075);
        lobe.position.set(xOff, yOff, zOff);
        lobe.scale.set(r * 1.1, r, r);
      }
    }

    const tentacleCount = Math.min(6, Math.max(0, org.flagellaCount > 0 ? Math.ceil(org.flagellaCount / 2) : 0));
    for (let i = 0; i < visual.tentacles.length; i += 1) {
      const t = visual.tentacles[i]!;
      t.visible = i < tentacleCount;
      if (t.visible) {
        const offset = (i - (tentacleCount - 1) / 2) * 0.28;
        t.position.set(-0.65, offset * 1.2, offset);
        t.rotation.set(offset * 0.4, 0, offset * 0.25);
      }
    }
    visual.tentacleHolder.scale.setScalar(0.85);
  }
}

function disposeSceneHandles(handles: SceneHandles): void {
  handles.controls.dispose();
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  handles.scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => materials.add(m));
    else if (mat) materials.add(mat);
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
  for (const m of handles.sharedMaterials) m.dispose();
  handles.renderer.dispose();
  try {
    handles.renderer.forceContextLoss();
  } catch {
    // Ignore context loss errors during teardown.
  }
}

function buildEnvironment(scene: THREE.Scene): {
  beams: THREE.Mesh[];
  snowPoints: THREE.Points;
  glowPoints: THREE.Points;
} {
  scene.background = new THREE.Color('#030b16');
  scene.fog = new THREE.FogExp2('#030b16', 0.0072);

  const ambient = new THREE.AmbientLight('#2a6c8c', 1.5);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight('#7ce6ff', 2.2);
  keyLight.position.set(-30, 110, 60);
  scene.add(keyLight);

  const rimLight = new THREE.PointLight('#1e8fb8', 120, 320, 1.4);
  rimLight.position.set(50, -25, -60);
  scene.add(rimLight);

  // Soft volumetric light beams drifting down from the sunlit surface.
  const beams: THREE.Mesh[] = [];
  const beamPositions: Array<[number, number, number, number]> = [
    [-55, 35, -35, 0.2],
    [-18, 40, -50, -0.15],
    [18, 38, -30, 0.28],
    [58, 32, -55, -0.22],
    [0, 45, 20, 0.12]
  ];
  const beamGeo = new THREE.ConeGeometry(24, 150, 28, 1, true);
  for (let i = 0; i < beamPositions.length; i += 1) {
    const [bx, by, bz, tilt] = beamPositions[i]!;
    const mat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? '#2bb6e8' : '#25e0c8',
      transparent: true,
      opacity: 0.032,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const cone = new THREE.Mesh(beamGeo, mat);
    cone.position.set(bx, by, bz);
    cone.rotation.z = tilt;
    cone.userData.baseX = bx;
    cone.userData.phase = i * 1.3;
    cone.renderOrder = 0;
    scene.add(cone);
    beams.push(cone);
  }

  // Subtle contour grid floor plus nested contour rings for depth perception.
  const grid = new THREE.GridHelper(340, 34, '#1b5c78', '#0d3045');
  grid.position.y = -68;
  const gridMat = grid.material as THREE.Material;
  gridMat.transparent = true;
  gridMat.opacity = 0.32;
  scene.add(grid);

  for (let ringIdx = 1; ringIdx <= 5; ringIdx += 1) {
    const radius = ringIdx * 26;
    const curve = new THREE.EllipseCurve(0, 0, radius, radius * 0.72, 0, Math.PI * 2, false, 0);
    const pts = curve.getPoints(96).map((p) => new THREE.Vector3(p.x, -67.5 + ringIdx * 0.18, p.y));
    const loopGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const loopMat = new THREE.LineBasicMaterial({ color: '#2a86a8', transparent: true, opacity: 0.16 });
    const loop = new THREE.LineLoop(loopGeo, loopMat);
    scene.add(loop);
  }

  // Bioluminescent marine snow / nutrient particle field.
  const snowCount = 1600;
  const snowPositions = new Float32Array(snowCount * 3);
  const rng = mulberry32(90210);
  for (let i = 0; i < snowCount; i += 1) {
    snowPositions[i * 3] = (rng() - 0.5) * 340;
    snowPositions[i * 3 + 1] = (rng() - 0.5) * 170;
    snowPositions[i * 3 + 2] = (rng() - 0.5) * 240;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  const snowMat = new THREE.PointsMaterial({
    color: '#6cd9ff',
    size: 0.52,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  scene.add(snowPoints);

  const glowCount = 420;
  const glowPositions = new Float32Array(glowCount * 3);
  for (let i = 0; i < glowCount; i += 1) {
    glowPositions[i * 3] = (rng() - 0.5) * 300;
    glowPositions[i * 3 + 1] = (rng() - 0.5) * 140;
    glowPositions[i * 3 + 2] = (rng() - 0.5) * 200;
  }
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPositions, 3));
  const glowMat = new THREE.PointsMaterial({
    color: '#5dffc8',
    size: 1.05,
    transparent: true,
    opacity: 0.38,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const glowPoints = new THREE.Points(glowGeo, glowMat);
  scene.add(glowPoints);

  return { beams, snowPoints, glowPoints };
}

function updateBackgroundPools(
  mesh: THREE.InstancedMesh,
  pools: BackgroundPool[],
  fallbackTotal: number,
  worldWidth: number,
  worldHeight: number,
  speciesHue: (speciesId: string) => number
): void {
  const tempPos = new THREE.Vector3();
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let written = 0;

  if (pools.length > 0) {
    const totalCount = pools.reduce((acc, p) => acc + Math.max(1, p.count), 0) || 1;
    for (const pool of pools) {
      if (written >= MAX_BACKGROUND_POOL_MOTES) break;
      const share = Math.max(1, Math.round((Math.max(1, pool.count) / totalCount) * Math.min(MAX_BACKGROUND_POOL_MOTES, 6500)));
      const countForPool = Math.min(share, MAX_BACKGROUND_POOL_MOTES - written);
      const rnd = mulberry32(hashString(pool.id || pool.speciesId));
      const spreadSceneX = Math.max(2, ((pool.spread || 60) / Math.max(1, worldWidth)) * SCENE_SPAN_X);
      const spreadSceneY = Math.max(2, ((pool.spread || 60) / Math.max(1, worldHeight)) * SCENE_SPAN_Y);
      const hue = normalizeHue(speciesHue(pool.speciesId));
      color.setHSL(hue, 0.8, 0.62);

      for (let i = 0; i < countForPool; i += 1) {
        // Gaussian-like cluster around the simulated pool centroid.
        const gx = (rnd() + rnd() - 1) * spreadSceneX;
        const gy = (rnd() + rnd() - 1) * spreadSceneY;
        const gz = (rnd() - 0.5) * 24;
        scenePositionFor(pool.centroidX, pool.centroidY, 0.2, worldWidth, worldHeight, tempPos);
        dummy.position.set(tempPos.x + gx, tempPos.y + gy, tempPos.z + gz);
        const s = 0.24 + rnd() * 0.42;
        dummy.scale.setScalar(s);
        dummy.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
        dummy.updateMatrix();
        mesh.setMatrixAt(written, dummy.matrix);
        mesh.setColorAt(written, color);
        written += 1;
      }
    }
  } else if (fallbackTotal > 0) {
    const count = Math.min(2500, Math.max(40, fallbackTotal));
    const rnd = mulberry32(777);
    for (let i = 0; i < count; i += 1) {
      dummy.position.set((rnd() - 0.5) * SCENE_SPAN_X, (rnd() - 0.5) * SCENE_SPAN_Y, (rnd() - 0.5) * 50);
      dummy.scale.setScalar(0.3 + rnd() * 0.3);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.48 + rnd() * 0.14, 0.75, 0.6);
      mesh.setColorAt(i, color);
      written += 1;
    }
  }

  mesh.count = written;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

export function WorldViewport({ className }: WorldViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handlesRef = useRef<SceneHandles | null>(null);
  const tweenRef = useRef<TweenState | null>(null);
  const poolsRef = useRef<BackgroundPool[]>([]);
  const speciesColorRef = useRef<(speciesId: string) => number>(() => 190);
  const dimsRef = useRef<{ width: number; height: number }>({ width: 1200, height: 1200 });
  const snapshotRef = useRef<WorldRenderSnapshot | null>(null);
  const selectedIdRef = useRef<string | null>(useWorkbenchStore.getState().selectedOrganismId);
  const reducedMotionRef = useRef<boolean>(useWorkbenchStore.getState().reducedMotion);
  const poolsDirtyRef = useRef(true);
  const snapshotDirtyRef = useRef(true);

  const [webglError, setWebglError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const running = useWorkbenchStore((s) => s.running);
  const hasWorld = useWorkbenchStore((s) => Boolean(s.world));
  const initializing = useWorkbenchStore((s) => s.initializing);
  const selectedOrganismId = useWorkbenchStore((s) => s.selectedOrganismId);
  const branchTreeVisible = useWorkbenchStore((s) => s.branchTreeVisible);

  useEffect(() => {
    selectedIdRef.current = selectedOrganismId;
    snapshotDirtyRef.current = true;
  }, [selectedOrganismId]);

  useEffect(() => {
    reducedMotionRef.current = useWorkbenchStore.getState().reducedMotion;
    return useWorkbenchStore.subscribe((state) => {
      reducedMotionRef.current = state.reducedMotion;
      selectedIdRef.current = state.selectedOrganismId;
      snapshotRef.current = state.renderSnapshot;
      snapshotDirtyRef.current = true;
      const pools = state.world?.backgroundPools ?? [];
      if (pools !== poolsRef.current) {
        poolsRef.current = pools;
        poolsDirtyRef.current = true;
      }
      if (state.world) {
        const w = state.world.settings.worldWidth || 1200;
        const h = state.world.settings.worldHeight || 1200;
        if (w !== dimsRef.current.width || h !== dimsRef.current.height) {
          dimsRef.current = { width: w, height: h };
          poolsDirtyRef.current = true;
          snapshotDirtyRef.current = true;
        }
      }
      const species = state.world?.species;
      speciesColorRef.current = (speciesId: string) => species?.[speciesId]?.colorHue ?? 195;
    });
  }, []);

  const startTween = useCallback((toTarget: THREE.Vector3, toPos: THREE.Vector3, duration = 650) => {
    const handles = handlesRef.current;
    if (!handles) return;
    tweenRef.current = {
      startTime: performance.now(),
      duration,
      fromPos: handles.camera.position.clone(),
      toPos,
      fromTarget: handles.controls.target.clone(),
      toTarget
    };
  }, []);

  const focusOnOrganism = useCallback((id: string | null) => {
    if (!id) return;
    const handles = handlesRef.current;
    if (!handles) return;
    const visual = handles.detailMap.get(id);
    const target = new THREE.Vector3();
    let radiusScale = 2;
    if (visual) {
      target.copy(visual.group.position);
      radiusScale = visual.targetScale;
    } else {
      const snapOrg = snapshotRef.current?.organisms.find((o) => o.id === id);
      if (!snapOrg) return;
      scenePositionFor(snapOrg.x, snapOrg.y, 0.2, dimsRef.current.width, dimsRef.current.height, target);
      radiusScale = computeSceneScale(snapOrg);
    }
    const direction = handles.camera.position.clone().sub(handles.controls.target);
    if (direction.lengthSq() < 0.001) direction.set(0, 0.2, 1);
    direction.normalize();
    const dist = Math.max(12, Math.min(95, radiusScale * 9));
    const toPos = target.clone().add(direction.multiplyScalar(dist));
    startTween(target, toPos, 650);
  }, [startTween]);

  const resetView = useCallback(() => {
    startTween(new THREE.Vector3(0, -4, 0), new THREE.Vector3(0, 16, 96), 750);
  }, [startTween]);

  const zoomBy = useCallback((factor: number) => {
    const handles = handlesRef.current;
    if (!handles) return;
    const { camera, controls } = handles;
    const offset = camera.position.clone().sub(controls.target);
    const nextLength = Math.max(controls.minDistance, Math.min(controls.maxDistance, offset.length() * factor));
    offset.setLength(nextLength);
    startTween(controls.target.clone(), controls.target.clone().add(offset), 260);
  }, [startTween]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance'
      });
    } catch (err) {
      setWebglError(`WebGL 初始化失败：${err instanceof Error ? err.message : String(err)}`);
      return;
    }

    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor('#030b16', 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.2, 2500);
    camera.position.set(0, 16, 96);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.minDistance = 4;
    controls.maxDistance = 600;
    controls.target.set(0, -4, 0);
    controls.update();

    const { beams, snowPoints, glowPoints } = buildEnvironment(scene);

    const unitSphere = new THREE.SphereGeometry(1, 24, 18);
    const nucleusGeo = new THREE.SphereGeometry(1, 16, 12);
    const moteGeo = new THREE.IcosahedronGeometry(1, 0);
    const tentacleGeos = createTentacleGeometries();
    const tentacleMaterial = new THREE.MeshBasicMaterial({
      color: '#72e8ff',
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const sharedMaterials = new Set<THREE.Material>([tentacleMaterial]);

    const moteMaterial = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const backgroundMesh = new THREE.InstancedMesh(moteGeo, moteMaterial, MAX_BACKGROUND_POOL_MOTES);
    backgroundMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    backgroundMesh.count = 0;
    backgroundMesh.frustumCulled = false;
    scene.add(backgroundMesh);

    const overflowMaterial = new THREE.MeshBasicMaterial({
      color: '#86f6ff',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const overflowMesh = new THREE.InstancedMesh(moteGeo, overflowMaterial, MAX_OVERFLOW_MOTES);
    overflowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    overflowMesh.count = 0;
    overflowMesh.frustumCulled = false;
    scene.add(overflowMesh);

    const ringGeo = new THREE.TorusGeometry(1, 0.035, 12, 64);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#5df7ff',
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const selectionRing = new THREE.Mesh(ringGeo, ringMat);
    selectionRing.visible = false;
    selectionRing.renderOrder = 10;
    scene.add(selectionRing);

    const selectionLight = new THREE.PointLight('#4ff3ff', 26, 52, 1.5);
    selectionLight.visible = false;
    scene.add(selectionLight);

    const handles: SceneHandles = {
      scene,
      camera,
      controls,
      renderer,
      detailMap: new Map(),
      backgroundMesh,
      overflowMesh,
      selectionRing,
      selectionLight,
      beams,
      snowPoints,
      glowPoints,
      unitSphere,
      nucleusGeo,
      moteGeo,
      tentacleGeos,
      tentacleMaterial,
      sharedMaterials
    };
    handlesRef.current = handles;

    const setSize = () => {
      const w = Math.max(1, container.clientWidth || 640);
      const h = Math.max(1, container.clientHeight || 480);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    setSize();

    const resizeObserver = new ResizeObserver(() => setSize());
    resizeObserver.observe(container);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglError('WebGL 图形上下文已丢失，请刷新页面恢复 3D 视图（本地存档不受影响）。');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    // Click vs drag raycasting (movement threshold > 5px means orbit drag, not select).
    let pointerDownPos: { x: number; y: number; time: number } | null = null;
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

    const pickOrganismAt = (clientX: number, clientY: number): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointerNdc, camera);
      const candidates: THREE.Object3D[] = [];
      for (const visual of handles.detailMap.values()) candidates.push(visual.group);
      const hits = raycaster.intersectObjects(candidates, true);
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          if (typeof obj.userData?.organismId === 'string') return obj.userData.organismId as string;
          obj = obj.parent;
        }
      }
      return null;
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY, time: performance.now() };
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (!pointerDownPos || ev.button !== 0) {
        pointerDownPos = null;
        return;
      }
      const dist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      const elapsed = performance.now() - pointerDownPos.time;
      pointerDownPos = null;
      if (dist > 5 || elapsed > 700) return;
      const id = pickOrganismAt(ev.clientX, ev.clientY);
      const store = useWorkbenchStore.getState();
      if (id) {
        void store.selectOrganism(id);
        store.openPanel('organisms');
      }
    };
    const onDoubleClick = (ev: MouseEvent) => {
      const id = pickOrganismAt(ev.clientX, ev.clientY) ?? selectedIdRef.current;
      if (id) {
        if (id !== useWorkbenchStore.getState().selectedOrganismId) void useWorkbenchStore.getState().selectOrganism(id);
        focusOnOrganism(id);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);

    const cancelTweenOnUserStart = () => {
      tweenRef.current = null;
    };
    controls.addEventListener('start', cancelTweenOnUserStart);

    const dummy = new THREE.Object3D();
    let rafId = 0;
    let disposed = false;
    let lastFrameTime = performance.now();
    let lastReconcileAt = 0;
    let lastPoolsApplied: BackgroundPool[] | null = null;
    let lastOverflowUpdateAt = 0;
    const tmpPos = new THREE.Vector3();
    const tmpColor = new THREE.Color();

    const reconcileOrganisms = (now: number) => {
      const snap = snapshotRef.current;
      if (!snap) return;
      const { width, height } = dimsRef.current;
      const speciesColor = speciesColorRef.current;

      const aliveList = snap.organisms.filter((o) => o.alive);
      const sorted = [...aliveList].sort((a, b) => {
        if (a.id === selectedIdRef.current) return -1;
        if (b.id === selectedIdRef.current) return 1;
        return b.cellCount * 2 + b.complexity - (a.cellCount * 2 + a.complexity);
      });
      const detailed = sorted.slice(0, MAX_DETAILED_ORGANISMS);
      const wantedIds = new Set(detailed.map((o) => o.id));

      for (const [id, visual] of handles.detailMap) {
        if (!wantedIds.has(id)) {
          scene.remove(visual.group);
          visual.membraneMaterial.dispose();
          visual.nucleusMaterial.dispose();
          handles.detailMap.delete(id);
        }
      }

      for (const org of detailed) {
        let visual = handles.detailMap.get(org.id);
        if (!visual) {
          const hue = normalizeHue(org.colorHue || speciesColor(org.speciesId));
          visual = createOrganismVisual(handles, org, hue);
          scenePositionFor(org.x, org.y, 0.2, width, height, visual.basePosition);
          visual.group.position.copy(visual.basePosition);
          handles.detailMap.set(org.id, visual);
        }
        const hue = normalizeHue(org.colorHue || speciesColor(org.speciesId));
        scenePositionFor(org.x, org.y, 0.2, width, height, visual.targetPosition);
        // Interpolate depth from world Y micro-motion into subtle Z spacing for 3D layering.
        visual.targetPosition.z += Math.sin(org.heading + visual.phase) * 2.2;
        visual.basePosition.copy(visual.targetPosition);
        visual.targetHeading = -org.heading;
        updateVisualAppearance(visual, org, hue);
        visual.lastSeenAt = now;
      }

      // Overflow organisms beyond detailed cap rendered via instanced motes at 5 Hz.
      if (now - lastOverflowUpdateAt >= 180) {
        lastOverflowUpdateAt = now;
        const overflow = sorted.slice(MAX_DETAILED_ORGANISMS, MAX_DETAILED_ORGANISMS + MAX_OVERFLOW_MOTES);
        overflowMesh.count = overflow.length;
        for (let i = 0; i < overflow.length; i += 1) {
          const o = overflow[i]!;
          scenePositionFor(o.x, o.y, 0.2, width, height, tmpPos);
          dummy.position.copy(tmpPos);
          dummy.scale.setScalar(Math.max(0.35, Math.min(1.4, computeSceneScale(o) * 0.35)));
          dummy.rotation.set(0, 0, o.heading);
          dummy.updateMatrix();
          overflowMesh.setMatrixAt(i, dummy.matrix);
          tmpColor.setHSL(normalizeHue(o.colorHue || speciesColor(o.speciesId)), 0.8, 0.6);
          overflowMesh.setColorAt(i, tmpColor);
        }
        overflowMesh.instanceMatrix.needsUpdate = true;
        if (overflowMesh.instanceColor) overflowMesh.instanceColor.needsUpdate = true;
      }
    };

    const animate = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.1, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;
      const reduced = reducedMotionRef.current;
      const t = now / 1000;

      // Camera tween easing.
      const tween = tweenRef.current;
      if (tween) {
        const raw = Math.min(1, (now - tween.startTime) / Math.max(1, tween.duration));
        const k = 1 - Math.pow(1 - raw, 3);
        camera.position.lerpVectors(tween.fromPos, tween.toPos, k);
        controls.target.lerpVectors(tween.fromTarget, tween.toTarget, k);
        if (raw >= 1) tweenRef.current = null;
      }

      if (now - lastReconcileAt >= 90 || snapshotDirtyRef.current) {
        reconcileOrganisms(now);
        lastReconcileAt = now;
        snapshotDirtyRef.current = false;
      }

      if (poolsDirtyRef.current || (poolsRef.current.length > 0 && poolsRef.current !== lastPoolsApplied)) {
        const { width, height } = dimsRef.current;
        const snap = snapshotRef.current;
        updateBackgroundPools(
          backgroundMesh,
          poolsRef.current,
          snap?.backgroundTotalCount ?? 0,
          width,
          height,
          speciesColorRef.current
        );
        poolsDirtyRef.current = false;
        lastPoolsApplied = poolsRef.current;
      }

      // Smooth organism motion & idle organic animation.
      const posAlpha = 1 - Math.exp(-dt * 7.5);
      for (const visual of handles.detailMap.values()) {
        visual.group.position.lerp(visual.basePosition, posAlpha);
        if (!reduced) {
          visual.group.position.y += Math.sin(t * 1.4 + visual.phase) * 0.45;
          visual.group.position.x += Math.cos(t * 0.8 + visual.phase) * 0.25;
        }

        let deltaHeading = visual.targetHeading - visual.currentHeading;
        while (deltaHeading > Math.PI) deltaHeading -= Math.PI * 2;
        while (deltaHeading < -Math.PI) deltaHeading += Math.PI * 2;
        visual.currentHeading += deltaHeading * Math.min(1, dt * 6);
        visual.group.rotation.z = visual.currentHeading;
        visual.bodyHolder.rotation.y = Math.sin(t * 0.5 + visual.phase) * 0.22;

        const pulse = reduced ? 1 : 1 + Math.sin(t * 2.6 + visual.phase) * 0.035;
        const targetScale = visual.targetScale;
        const nextScale = THREE.MathUtils.lerp(visual.bodyHolder.scale.x || targetScale, targetScale, Math.min(1, dt * 6));
        visual.bodyHolder.scale.set(nextScale * 1.12 * pulse, nextScale * pulse, nextScale * pulse);

        if (!reduced && visual.tentacleHolder.visible) {
          visual.tentacleHolder.rotation.z = Math.sin(t * 5.5 + visual.phase) * 0.18;
          visual.tentacleHolder.rotation.y = Math.cos(t * 4.2 + visual.phase) * 0.12;
        }
      }

      // Selection ring & highlight light follow selected organism.
      const selId = selectedIdRef.current;
      const selVisual = selId ? handles.detailMap.get(selId) : undefined;
      if (selVisual && selId) {
        const scale = selVisual.targetScale * 1.85;
        selectionRing.visible = true;
        selectionRing.position.copy(selVisual.group.position);
        selectionRing.quaternion.copy(camera.quaternion);
        selectionRing.scale.setScalar(scale);
        if (!reduced) selectionRing.material && ((selectionRing.material as THREE.MeshBasicMaterial).opacity = 0.75 + Math.sin(t * 3.4) * 0.2);
        selectionLight.visible = true;
        selectionLight.position.set(selVisual.group.position.x, selVisual.group.position.y + 2, selVisual.group.position.z + 3);
      } else {
        selectionRing.visible = false;
        selectionLight.visible = false;
      }

      if (!reduced) {
        for (const beam of handles.beams) {
          beam.position.x = (beam.userData.baseX as number) + Math.sin(t * 0.14 + (beam.userData.phase as number)) * 9;
          (beam.material as THREE.MeshBasicMaterial).opacity = 0.026 + (Math.sin(t * 0.35 + (beam.userData.phase as number)) + 1) * 0.009;
        }
        handles.snowPoints.rotation.y = t * 0.012;
        handles.snowPoints.position.y = Math.sin(t * 0.18) * 3;
        handles.glowPoints.rotation.y = -t * 0.018;
        handles.glowPoints.position.x = Math.cos(t * 0.12) * 4;
        backgroundMesh.rotation.y = Math.sin(t * 0.05) * 0.015;
      }

      controls.update();
      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);
    setReady(true);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      controls.removeEventListener('start', cancelTweenOnUserStart);
      disposeSceneHandles(handles);
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
      handlesRef.current = null;
      setReady(false);
    };
  }, [focusOnOrganism]);

  const handleTogglePause = useCallback(() => {
    const store = useWorkbenchStore.getState();
    void store.setPaused(!store.running);
  }, []);

  const handleToggleBranchTree = useCallback(() => {
    const store = useWorkbenchStore.getState();
    store.setBranchTreeVisible(!store.branchTreeVisible);
  }, []);

  const wrapperStyle: CSSProperties = {
    position: 'relative',
    width: '100%',
    height: '100%',
    minHeight: 320,
    overflow: 'hidden',
    background: 'radial-gradient(circle at 50% 20%, #0b2940 0%, #061524 45%, #030b16 100%)',
    ...{}
  };

  return (
    <div className={className} style={wrapperStyle} data-testid="world-viewport">
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} data-testid="world-viewport-canvas-host" />

      {(!ready || webglError) && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 14,
            color: '#9ceaff',
            textAlign: 'center',
            padding: 24,
            pointerEvents: 'none'
          }}
        >
          <div
            style={{
              width: 54,
              height: 54,
              borderRadius: '50%',
              border: '2px solid rgba(110, 235, 255, 0.5)',
              boxShadow: '0 0 32px rgba(70, 220, 255, 0.35), inset 0 0 18px rgba(70, 220, 255, 0.4)',
              background: 'radial-gradient(circle, rgba(95,245,255,0.35) 0%, rgba(15,60,90,0.2) 70%)'
            }}
          />
          <div style={{ fontSize: 14, letterSpacing: 0.5, maxWidth: 420 }}>
            {webglError ?? (initializing || !hasWorld ? '深海生态缸正在孕育第一批生命…' : '正在连接三维渲染管线…')}
          </div>
          {webglError && (
            <div style={{ fontSize: 12, color: '#6eaac0' }}>
              您仍可正常使用左侧数据面板、基因编辑与本地存档功能。
            </div>
          )}
        </div>
      )}

      {ready && !webglError && !hasWorld && !initializing && (
        <div
          style={{
            position: 'absolute',
            left: 16,
            bottom: 14,
            fontSize: 12,
            color: 'rgba(150, 230, 255, 0.65)',
            pointerEvents: 'none',
            background: 'rgba(3, 14, 26, 0.45)',
            padding: '6px 10px',
            borderRadius: 8
          }}
        >
          深海微光粒子场待命 · 创建或导入世界后此处将呈现三维生命群落
        </div>
      )}

      <ViewportOverlay
        paused={!running}
        branchTreeVisible={branchTreeVisible}
        hasSelection={Boolean(selectedOrganismId)}
        onFocusSelected={() => focusOnOrganism(useWorkbenchStore.getState().selectedOrganismId)}
        onResetView={resetView}
        onZoomIn={() => zoomBy(0.8)}
        onZoomOut={() => zoomBy(1.25)}
        onToggleBranchTree={handleToggleBranchTree}
        onTogglePause={handleTogglePause}
      />
    </div>
  );
}

export default WorldViewport;
