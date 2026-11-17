/**
 * Build-out Archetypes - procedural variety for neighbouring buildings.
 *
 * H2 implementation: Replace repetitive generic boxes with ~8 distinct archetypes.
 * Uses BatchedMesh for efficiency (1-2 draw calls for all procedural buildings).
 *
 * Archetypes based on GIFT City DTA block character:
 * - Stepped slab
 * - Cylinder
 * - L-plan
 * - Podium and twin tower
 * - Punched-window residential
 * - Fin office
 * - Low campus
 * - Parking structure
 */

import {
  BatchedMesh, BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Matrix4,
  MeshStandardMaterial,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from '../ground';

// ---------------------------------------------------------------------------
// Archetype geometry builders
// ---------------------------------------------------------------------------

export type ArchetypeKind =
  | 'stepped_slab'
  | 'cylinder'
  | 'l_plan'
  | 'podium_twin'
  | 'punched_residential'
  | 'fin_office'
  | 'low_campus'
  | 'parking';

interface ArchetypeParams {
  height: number;
  width: number;
  depth: number;
  seed: number;
}

/**
 * Stepped slab - office building with setbacks at upper floors.
 */
function createSteppedSlab(p: ArchetypeParams): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const R = rng(p.seed);

  // Base podium
  const podiumH = Math.min(8, p.height * 0.12);
  const podium = new BoxGeometry(p.width * 1.15, podiumH, p.depth * 1.15);
  podium.translate(0, podiumH / 2, 0);
  parts.push(podium);

  // Main shaft
  const step1H = (p.height - podiumH) * (0.5 + R() * 0.2);
  const shaft1 = new BoxGeometry(p.width, step1H, p.depth);
  shaft1.translate(0, podiumH + step1H / 2, 0);
  parts.push(shaft1);

  // Setback upper portion
  const step2H = p.height - podiumH - step1H;
  const setbackX = (R() < 0.5 ? -1 : 1) * p.width * 0.15;
  const shaft2 = new BoxGeometry(p.width * 0.75, step2H, p.depth * 0.8);
  shaft2.translate(setbackX, podiumH + step1H + step2H / 2, 0);
  parts.push(shaft2);

  // Roof plant
  const plant = new BoxGeometry(p.width * 0.3, 3, p.depth * 0.3);
  plant.translate(setbackX, p.height + 1.5, 0);
  parts.push(plant);

  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged!;
}

/**
 * Cylinder tower - circular floor plate, common in GIFT City.
 */
function createCylinder(p: ArchetypeParams): BufferGeometry {
  const parts: BufferGeometry[] = [];

  const radius = Math.min(p.width, p.depth) / 2;

  // Podium - square
  const podiumH = 10;
  const podium = new BoxGeometry(radius * 2.4, podiumH, radius * 2.4);
  podium.translate(0, podiumH / 2, 0);
  parts.push(podium);

  // Cylindrical tower
  const towerH = p.height - podiumH;
  const tower = new CylinderGeometry(radius, radius, towerH, 24);
  tower.translate(0, podiumH + towerH / 2, 0);
  parts.push(tower);

  // Crown ring
  const crown = new CylinderGeometry(radius * 1.05, radius * 1.05, 2, 24);
  crown.translate(0, p.height + 1, 0);
  parts.push(crown);

  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged!;
}

/**
 * L-plan building - common office layout.
 */
function createLPlan(p: ArchetypeParams): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const R = rng(p.seed);

  // Main wing
  const wing1 = new BoxGeometry(p.width, p.height, p.depth * 0.45);
  wing1.translate(0, p.height / 2, -p.depth * 0.275);
  parts.push(wing1);

  // Perpendicular wing
  const wing2H = p.height * (0.7 + R() * 0.2);
  const wing2 = new BoxGeometry(p.width * 0.4, wing2H, p.depth);
  const side = R() < 0.5 ? -1 : 1;
  wing2.translate(side * (p.width * 0.3), wing2H / 2, 0);
  parts.push(wing2);

  // Roof plant on taller wing
  const plant = new BoxGeometry(p.width * 0.25, 3.5, p.depth * 0.2);
  plant.translate(0, p.height + 1.75, -p.depth * 0.2);
  parts.push(plant);

  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged!;
}

/**
 * Podium with twin towers.
 */
function createPodiumTwin(p: ArchetypeParams): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const R = rng(p.seed);

  // Shared podium
  const podiumH = 12;
  const podium = new BoxGeometry(p.width * 1.3, podiumH, p.depth * 1.3);
  podium.translate(0, podiumH / 2, 0);
  parts.push(podium);

  // Twin towers
  const towerW = p.width * 0.42;
  const towerD = p.depth * 0.5;
  const gap = p.width * 0.08;
  const towerH = p.height - podiumH;
  const h1 = towerH * (0.85 + R() * 0.15);
  const h2 = towerH * (0.9 + R() * 0.1);

  const tower1 = new BoxGeometry(towerW, h1, towerD);
  tower1.translate(-towerW / 2 - gap / 2, podiumH + h1 / 2, 0);
  parts.push(tower1);

  const tower2 = new BoxGeometry(towerW, h2, towerD);
  tower2.translate(towerW / 2 + gap / 2, podiumH + h2 / 2, 0);
  parts.push(tower2);

  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged!;
}

/**
 * Punched-window residential tower.
 */
function createPunchedResidential(p: ArchetypeParams): BufferGeometry {
  const parts: BufferGeometry[] = [];

  // Main slab with characteristic depth
  const main = new BoxGeometry(p.width, p.height, p.depth);
  main.translate(0, p.height / 2, 0);
  parts.push(main);

  // Balcony bands (horizontal projections)
  const balconyCount = Math.floor(p.height / 12);
  for (let i = 0; i < balconyCount; i++) {
    const y = 6 + i * 12;
    if (y > p.height - 3) continue;
    const balc = new BoxGeometry(p.width * 0.95, 0.3, p.depth + 3);
    balc.translate(0, y, 0);
    parts.push(balc);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged!;
}

/**
 * Fin office building - vertical shading fins.
 */
function createFinOffice(p: ArchetypeParams): BufferGeometry {
  const parts: BufferGeometry[] = [];

  // Core mass
  const core = new BoxGeometry(p.width, p.height, p.depth);
  core.translate(0, p.height / 2, 0);
  parts.push(core);

  // Vertical fin projections (facade detail)
  const finCount = Math.floor(p.width / 4);
  const finDepth = 1.2;
  for (let i = 0; i < finCount; i++) {
    const x = -p.width / 2 + 2 + i * 4;
    for (const side of [-1, 1]) {
      const fin = new BoxGeometry(0.3, p.height * 0.9, finDepth);
      fin.translate(x, p.height * 0.45, side * (p.depth / 2 + finDepth / 2));
      parts.push(fin);
    }
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged!;
}

/**
 * Low campus building - spread out, courtyard style.
 */
function createLowCampus(p: ArchetypeParams): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const R = rng(p.seed);

  // Main block
  const mainH = Math.min(p.height, 18);
  const main = new BoxGeometry(p.width, mainH, p.depth * 0.5);
  main.translate(0, mainH / 2, -p.depth * 0.25);
  parts.push(main);

  // Secondary wing
  const wingH = mainH * (0.6 + R() * 0.3);
  const wing = new BoxGeometry(p.width * 0.5, wingH, p.depth * 0.4);
  wing.translate(p.width * 0.25, wingH / 2, p.depth * 0.2);
  parts.push(wing);

  // Connector
  const connH = Math.min(wingH, mainH) * 0.5;
  const conn = new BoxGeometry(p.width * 0.15, connH, p.depth * 0.3);
  conn.translate(p.width * 0.1, connH / 2, 0);
  parts.push(conn);

  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged!;
}

/**
 * Parking structure - utilitarian multi-level.
 */
function createParking(p: ArchetypeParams): BufferGeometry {
  const parts: BufferGeometry[] = [];

  const floorH = 3.2;
  const floors = Math.floor(p.height / floorH);
  const actualH = floors * floorH;

  // Solid perimeter walls
  const wallThick = 0.8;

  // Front/back walls
  const fb = new BoxGeometry(p.width, actualH, wallThick);
  fb.translate(0, actualH / 2, -p.depth / 2 + wallThick / 2);
  parts.push(fb.clone());
  fb.translate(0, 0, p.depth - wallThick);
  parts.push(fb);

  // Side walls
  const side = new BoxGeometry(wallThick, actualH, p.depth);
  side.translate(-p.width / 2 + wallThick / 2, actualH / 2, 0);
  parts.push(side.clone());
  side.translate(p.width - wallThick, 0, 0);
  parts.push(side);

  // Floor slabs
  for (let i = 0; i <= floors; i++) {
    const slab = new BoxGeometry(p.width - wallThick * 2, 0.25, p.depth - wallThick * 2);
    slab.translate(0, i * floorH, 0);
    parts.push(slab);
  }

  // Ramp tower
  const ramp = new BoxGeometry(p.width * 0.2, actualH, p.depth * 0.25);
  ramp.translate(p.width * 0.35, actualH / 2, p.depth * 0.3);
  parts.push(ramp);

  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged!;
}

// ---------------------------------------------------------------------------
// Archetype selector
// ---------------------------------------------------------------------------

const ARCHETYPE_BUILDERS: Record<ArchetypeKind, (p: ArchetypeParams) => BufferGeometry> = {
  stepped_slab: createSteppedSlab,
  cylinder: createCylinder,
  l_plan: createLPlan,
  podium_twin: createPodiumTwin,
  punched_residential: createPunchedResidential,
  fin_office: createFinOffice,
  low_campus: createLowCampus,
  parking: createParking,
};

/**
 * Select an archetype based on building parameters and a random seed.
 */
export function selectArchetype(height: number, isLow: boolean, seed: number): ArchetypeKind {
  const R = rng(seed);
  const r = R();

  if (isLow) {
    // Low-rise blocks: campus, parking, or low residential
    if (r < 0.4) return 'low_campus';
    if (r < 0.7) return 'parking';
    return 'punched_residential';
  }

  // Mid to high-rise selection
  if (height > 90) {
    // Tall towers: stepped slab, cylinder, podium twin
    if (r < 0.35) return 'stepped_slab';
    if (r < 0.6) return 'cylinder';
    if (r < 0.85) return 'podium_twin';
    return 'fin_office';
  }

  // Medium height: more variety
  if (r < 0.2) return 'stepped_slab';
  if (r < 0.35) return 'cylinder';
  if (r < 0.5) return 'l_plan';
  if (r < 0.65) return 'podium_twin';
  if (r < 0.8) return 'punched_residential';
  if (r < 0.9) return 'fin_office';
  return 'parking';
}

/**
 * Create archetype geometry.
 */
export function createArchetypeGeo(
  kind: ArchetypeKind,
  height: number,
  width: number,
  depth: number,
  seed: number
): BufferGeometry {
  return ARCHETYPE_BUILDERS[kind]({ height, width, depth, seed });
}

// ---------------------------------------------------------------------------
// BatchedMesh builder for procedural buildings
// ---------------------------------------------------------------------------

export interface ArchetypeBatch {
  mesh: BatchedMesh;
  triangleCount: number;
  dispose(): void;
}

interface BuildingInstance {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  archetype: ArchetypeKind;
  seed: number;
  tint: Color;
}

/**
 * Build a BatchedMesh containing all procedural building instances.
 * Uses ~1-2 draw calls for the entire set.
 */
export function buildArchetypeBatch(instances: BuildingInstance[]): ArchetypeBatch {
  if (instances.length === 0) {
    const emptyMat = new MeshStandardMaterial();
    const emptyMesh = new BatchedMesh(0, 0, 0, emptyMat);
    return {
      mesh: emptyMesh,
      triangleCount: 0,
      dispose: () => { emptyMat.dispose(); emptyMesh.dispose(); },
    };
  }

  // Estimate geometry sizes
  // Average ~400 vertices and ~200 triangles per building (archetypes vary)
  const maxVertices = instances.length * 600;
  const maxIndices = instances.length * 1200;

  const mat = new MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0,
    vertexColors: true,
  });

  const batch = new BatchedMesh(instances.length, maxVertices, maxIndices, mat);
  batch.sortObjects = false;

  const m4 = new Matrix4();
  let totalTris = 0;

  // Create and add each geometry
  const geoIds: number[] = [];
  for (const inst of instances) {
    const geo = createArchetypeGeo(inst.archetype, inst.height, inst.width, inst.depth, inst.seed);

    // Add vertex colors based on tint
    const posCount = geo.attributes.position.count;
    const colors = new Float32Array(posCount * 3);
    for (let i = 0; i < posCount; i++) {
      colors[i * 3] = inst.tint.r;
      colors[i * 3 + 1] = inst.tint.g;
      colors[i * 3 + 2] = inst.tint.b;
    }
    geo.setAttribute('color', new Float32BufferAttribute(colors, 3));

    const geoId = batch.addGeometry(geo);
    geoIds.push(geoId);

    const indexCount = geo.index ? geo.index.count : (geo.attributes.position?.count ?? 0);
    totalTris += Math.floor(indexCount / 3);

    geo.dispose();
  }

  // Add instances and position them
  for (let i = 0; i < instances.length; i++) {
    const inst = instances[i];
    const instanceId = batch.addInstance(geoIds[i]);
    m4.makeTranslation(inst.x, 0, inst.z);
    batch.setMatrixAt(instanceId, m4);
  }

  batch.castShadow = true;
  batch.receiveShadow = true;
  batch.frustumCulled = false;

  return {
    mesh: batch,
    triangleCount: totalTris,
    dispose() {
      mat.dispose();
      batch.dispose();
    },
  };
}
