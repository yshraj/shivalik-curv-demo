/**
 * Real GIFT City landmark buildings, placed at surveyed bearings and distances.
 *
 * Source: RESEARCH_v5.md section 3
 * Coordinate frame: +x east, -z north (Three.js convention)
 * Origin: Plot 37C centre
 */

import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, Group, Matrix4, Mesh,
  MeshStandardMaterial,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------------------
// Position helper
// ---------------------------------------------------------------------------

/**
 * Convert bearing (degrees, 0=north, 90=east) and distance (metres) to local coords.
 * Returns { x, z } where +x is east and -z is north.
 */
export function placeAtBearing(bearing: number, distance: number): { x: number; z: number } {
  const rad = (bearing * Math.PI) / 180;
  return {
    x: distance * Math.sin(rad),
    z: -distance * Math.cos(rad),
  };
}

// ---------------------------------------------------------------------------
// Landmark data from RESEARCH_v5.md section 3
// ---------------------------------------------------------------------------

export interface LandmarkSpec {
  name: string;
  bearing: number;       // degrees from north
  distance: number;      // metres from plot centre
  height: number;        // metres (VERIFIED or ESTIMATED as noted)
  form: 'twin_tower' | 'slab_tower' | 'campus' | 'office_tower' | 'podium_towers';
  heightTag: 'VERIFIED' | 'ESTIMATED';
  floors?: number;
  width?: number;        // approximate footprint width
  depth?: number;        // approximate footprint depth
}

/**
 * Landmark buildings from the research report.
 * Heights tagged per RESEARCH_v5.md confidence levels.
 */
export const LANDMARKS: LandmarkSpec[] = [
  // GIFT One and Two - twin glass towers with crown, ~1km NW
  // Height: 122-123m VERIFIED (CTBUH, Wikipedia)
  {
    name: 'GIFT One',
    bearing: 303,
    distance: 1119,
    height: 122,      // VERIFIED (Wikipedia, CTBUH)
    floors: 29,
    form: 'twin_tower',
    heightTag: 'VERIFIED',
    width: 42,
    depth: 42,
  },
  {
    name: 'GIFT Two',
    bearing: 305,
    distance: 1046,
    height: 122,      // VERIFIED (CTBUH estimate 123m)
    floors: 28,
    form: 'twin_tower',
    heightTag: 'VERIFIED',
    width: 42,
    depth: 42,
  },

  // WTC GIFT City - curved podium with towers, ~500m NNW
  // Tower B: 29 levels, ~110-122m ESTIMATED
  {
    name: 'WTC GIFT City B',
    bearing: 345,
    distance: 520,
    height: 115,      // ESTIMATED from 29 levels
    floors: 29,
    form: 'podium_towers',
    heightTag: 'ESTIMATED',
    width: 38,
    depth: 32,
  },
  {
    name: 'WTC GIFT City C',
    bearing: 350,
    distance: 490,
    height: 72,       // ESTIMATED from 18 levels
    floors: 18,
    form: 'podium_towers',
    heightTag: 'ESTIMATED',
    width: 34,
    depth: 28,
  },

  // Sobha Dream Heights - twin slab residential towers
  // Height: 105-110m, 33 floors VERIFIED (listings)
  {
    name: 'Sobha Dream Heights A',
    bearing: 66,
    distance: 595,
    height: 107,      // ESTIMATED from 33 floors
    floors: 33,
    form: 'slab_tower',
    heightTag: 'ESTIMATED',
    width: 55,
    depth: 22,
  },
  {
    name: 'Sobha Dream Heights B',
    bearing: 69,
    distance: 640,
    height: 107,      // ESTIMATED from 33 floors
    floors: 33,
    form: 'slab_tower',
    heightTag: 'ESTIMATED',
    width: 55,
    depth: 22,
  },

  // JNS School - low wide campus block
  // Height: ~16-20m, 4 floors ESTIMATED
  {
    name: 'JNS School',
    bearing: 22,
    distance: 165,
    height: 18,       // ESTIMATED from 4 floors
    floors: 4,
    form: 'campus',
    heightTag: 'ESTIMATED',
    width: 107,
    depth: 34,
  },

  // Pragya Phase 1 - office glass tower
  // Height: 24 floors, ~85m ESTIMATED (OSM height=50 seems wrong)
  {
    name: 'Pragya Phase 1',
    bearing: 294,
    distance: 771,
    height: 85,       // ESTIMATED from 24 floors
    floors: 24,
    form: 'office_tower',
    heightTag: 'ESTIMATED',
    width: 36,
    depth: 30,
  },

  // Brigade International Financial Centre
  // Height: B+G+14 floors VERIFIED
  {
    name: 'Brigade IFSC',
    bearing: 296,
    distance: 935,
    height: 62,       // ESTIMATED from 14+2 floors
    floors: 16,
    form: 'office_tower',
    heightTag: 'ESTIMATED',
    width: 40,
    depth: 32,
  },
];

// ---------------------------------------------------------------------------
// Geometry builders - parametric TypeScript models
// ---------------------------------------------------------------------------

/**
 * Create GIFT One/Two style twin tower geometry.
 * Tall glass tower with distinctive crown/screen at top.
 */
function createGiftTowerGeo(height: number, width: number, depth: number): BufferGeometry {
  const parts: BufferGeometry[] = [];

  // Main shaft - tapers slightly at top
  const shaftH = height * 0.88;
  const shaft = new BoxGeometry(width, shaftH, depth);
  shaft.translate(0, shaftH / 2, 0);
  parts.push(shaft);

  // Crown / screen element at top - distinctive stepped profile
  const crownH = height * 0.12;
  const crown = new BoxGeometry(width * 0.9, crownH, depth * 0.9);
  crown.translate(0, shaftH + crownH / 2, 0);
  parts.push(crown);

  // Setback accent
  const accent = new BoxGeometry(width * 0.6, crownH * 0.4, depth * 0.6);
  accent.translate(0, height + crownH * 0.2, 0);
  parts.push(accent);

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged!;
}

/**
 * Create slab residential tower geometry (Sobha style).
 * Wide, flat tower with punched windows characteristic.
 */
function createSlabTowerGeo(height: number, width: number, depth: number): BufferGeometry {
  const parts: BufferGeometry[] = [];

  // Main slab
  const main = new BoxGeometry(width, height, depth);
  main.translate(0, height / 2, 0);
  parts.push(main);

  // Balcony projections on long faces
  const balconyD = 2.5;
  const balconyW = width * 0.85;
  for (let i = 0; i < 3; i++) {
    const y = height * (0.3 + i * 0.25);
    const h = height * 0.15;
    for (const side of [-1, 1]) {
      const balc = new BoxGeometry(balconyW, h, balconyD);
      balc.translate(0, y, side * (depth / 2 + balconyD / 2));
      parts.push(balc);
    }
  }

  // Roof plant room
  const plant = new BoxGeometry(width * 0.4, 4, depth * 0.5);
  plant.translate(0, height + 2, 0);
  parts.push(plant);

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged!;
}

/**
 * Create low campus-style building geometry (JNS School).
 * Wide, low building with courtyards.
 */
function createCampusGeo(height: number, width: number, depth: number): BufferGeometry {
  const parts: BufferGeometry[] = [];

  // Main block - L-shaped with courtyard
  const wing1 = new BoxGeometry(width, height, depth * 0.4);
  wing1.translate(0, height / 2, -depth * 0.3);
  parts.push(wing1);

  const wing2 = new BoxGeometry(width * 0.35, height, depth);
  wing2.translate(-width * 0.325, height / 2, 0);
  parts.push(wing2);

  // Covered walkway/colonnade
  const walkway = new BoxGeometry(width * 0.5, height * 0.3, 3);
  walkway.translate(width * 0.1, height * 0.15, depth * 0.3);
  parts.push(walkway);

  // Roof canopy accent
  const canopy = new BoxGeometry(width * 0.3, 1, depth * 0.6);
  canopy.translate(0, height + 0.5, 0);
  parts.push(canopy);

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged!;
}

/**
 * Create office tower geometry (Pragya, Brigade style).
 * Glass curtain wall office tower.
 */
function createOfficeTowerGeo(height: number, width: number, depth: number): BufferGeometry {
  const parts: BufferGeometry[] = [];

  // Podium
  const podiumH = Math.min(12, height * 0.15);
  const podium = new BoxGeometry(width * 1.2, podiumH, depth * 1.2);
  podium.translate(0, podiumH / 2, 0);
  parts.push(podium);

  // Main tower shaft
  const shaftH = height - podiumH;
  const shaft = new BoxGeometry(width, shaftH, depth);
  shaft.translate(0, podiumH + shaftH / 2, 0);
  parts.push(shaft);

  // Roof plant
  const plant = new BoxGeometry(width * 0.5, 3.5, depth * 0.5);
  plant.translate(0, height + 1.75, 0);
  parts.push(plant);

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged!;
}

/**
 * Create WTC-style podium with towers geometry.
 * Curved podium base with tower rising from it.
 */
function createPodiumTowersGeo(height: number, width: number, depth: number): BufferGeometry {
  const parts: BufferGeometry[] = [];

  // Curved podium (approximated with cylinder segment)
  const podiumH = 14;
  const podiumR = Math.max(width, depth) * 0.8;
  const podium = new CylinderGeometry(podiumR, podiumR, podiumH, 16, 1, false, 0, Math.PI);
  podium.rotateY(Math.PI / 2);
  podium.translate(0, podiumH / 2, -podiumR * 0.3);
  parts.push(podium);

  // Tower shaft
  const shaftH = height - podiumH;
  const shaft = new BoxGeometry(width, shaftH, depth);
  shaft.translate(0, podiumH + shaftH / 2, 0);
  parts.push(shaft);

  // Roof plant
  const plant = new BoxGeometry(width * 0.4, 4, depth * 0.4);
  plant.translate(0, height + 2, 0);
  parts.push(plant);

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged!;
}

// ---------------------------------------------------------------------------
// Landmark set builder
// ---------------------------------------------------------------------------

export interface LandmarkSet {
  group: Group;
  dispose(): void;
  triangleCount: number;
}

/**
 * Material palette for landmarks.
 * Based on RESEARCH_v5.md facade descriptions.
 */
const MATERIALS = {
  glass: () => new MeshStandardMaterial({ color: new Color('#7d8e9f'), roughness: 0.15, metalness: 0.6 }),
  concrete: () => new MeshStandardMaterial({ color: new Color('#b5b0a5'), roughness: 0.85, metalness: 0 }),
  residential: () => new MeshStandardMaterial({ color: new Color('#c4bdb0'), roughness: 0.75, metalness: 0 }),
  school: () => new MeshStandardMaterial({ color: new Color('#a8a090'), roughness: 0.8, metalness: 0 }),
};

/**
 * Build all landmark buildings as a Group.
 * Uses merged geometry per material type for efficiency.
 */
export function buildLandmarks(): LandmarkSet {
  const group = new Group();
  group.name = 'GIFT_City_landmarks';

  const disposables: { dispose(): void }[] = [];
  let totalTris = 0;

  // Group geometries by material type
  const glassGeos: BufferGeometry[] = [];
  const concreteGeos: BufferGeometry[] = [];
  const residentialGeos: BufferGeometry[] = [];
  const schoolGeos: BufferGeometry[] = [];

  const m4 = new Matrix4();

  for (const lm of LANDMARKS) {
    const pos = placeAtBearing(lm.bearing, lm.distance);
    const w = lm.width ?? 40;
    const d = lm.depth ?? 30;

    let geo: BufferGeometry;
    let geoList: BufferGeometry[];

    switch (lm.form) {
      case 'twin_tower':
        geo = createGiftTowerGeo(lm.height, w, d);
        geoList = glassGeos;
        break;
      case 'slab_tower':
        geo = createSlabTowerGeo(lm.height, w, d);
        geoList = residentialGeos;
        break;
      case 'campus':
        geo = createCampusGeo(lm.height, w, d);
        geoList = schoolGeos;
        break;
      case 'office_tower':
        geo = createOfficeTowerGeo(lm.height, w, d);
        geoList = glassGeos;
        break;
      case 'podium_towers':
        geo = createPodiumTowersGeo(lm.height, w, d);
        geoList = concreteGeos;
        break;
      default:
        geo = new BoxGeometry(w, lm.height, d);
        geo.translate(0, lm.height / 2, 0);
        geoList = concreteGeos;
    }

    // Position the geometry
    m4.makeTranslation(pos.x, 0, pos.z);
    geo.applyMatrix4(m4);
    geoList.push(geo);

    // Count triangles
    const indexCount = geo.index ? geo.index.count : (geo.attributes.position?.count ?? 0);
    totalTris += Math.floor(indexCount / 3);
  }

  // Merge and create meshes
  const createMergedMesh = (geos: BufferGeometry[], mat: MeshStandardMaterial): Mesh | null => {
    if (geos.length === 0) return null;
    const merged = mergeGeometries(geos, false);
    if (!merged) return null;
    const mesh = new Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    disposables.push(merged, mat);
    return mesh;
  };

  const glassMesh = createMergedMesh(glassGeos, MATERIALS.glass());
  const concreteMesh = createMergedMesh(concreteGeos, MATERIALS.concrete());
  const residentialMesh = createMergedMesh(residentialGeos, MATERIALS.residential());
  const schoolMesh = createMergedMesh(schoolGeos, MATERIALS.school());

  if (glassMesh) group.add(glassMesh);
  if (concreteMesh) group.add(concreteMesh);
  if (residentialMesh) group.add(residentialMesh);
  if (schoolMesh) group.add(schoolMesh);

  // Clean up source geometries
  [...glassGeos, ...concreteGeos, ...residentialGeos, ...schoolGeos].forEach((g) => g.dispose());

  return {
    group,
    triangleCount: totalTris,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
