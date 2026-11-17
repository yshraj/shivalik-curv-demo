import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute,
  Group, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry,
  Quaternion, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { polylineToLocal } from './site/geo';
import { SITE_LOOP, roadX, roadZ, rng } from './ground';
import osmData from './site/osm_roads.json';
import type { Obstacle } from './buildings';

/**
 * H5: Moving traffic along road polylines.
 *
 * Cars travel along real road geometry from OSM data and the tower loop road.
 * Speed 30-50 km/h, slower at curves. Lane offsets by direction.
 * Density follows time of day (sparse at night, busy during day/golden).
 * Night mode: head and tail lights with short additive trail quads.
 *
 * Total ~100-200 cars desktop, ~50-100 mobile.
 */

// --- Geometry builders (reused from props.ts style) ---

const nonIdx = (g: BufferGeometry) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };
function paint(g: BufferGeometry, fn: (nx: number, ny: number, nz: number, y: number) => [number, number, number]) {
  const g2 = nonIdx(g);
  g2.computeVertexNormals();
  const p = g2.attributes.position, n = g2.attributes.normal;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const c = fn(n.getX(i), n.getY(i), n.getZ(i), p.getY(i));
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
  }
  g2.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g2;
}
const lin = (hex: string) => { const c = new Color(hex); return [c.r, c.g, c.b] as [number, number, number]; };

function carGeometry() {
  const body = new BoxGeometry(4.4, 0.62, 1.82, 1, 1, 1).translate(0, 0.62, 0);
  const bp = body.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i), y = bp.getY(i);
    if (y > 0.7) bp.setX(i, x * 0.92);
  }
  const cab = new BoxGeometry(2.35, 0.56, 1.62).translate(-0.18, 1.2, 0);
  const cp = cab.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    if (cp.getY(i) > 1.3) { cp.setX(i, cp.getX(i) * 0.7 + 0.06); cp.setZ(i, cp.getZ(i) * 0.84); }
  }
  const glass = lin('#101820'), white: [number, number, number] = [1, 1, 1];
  const parts: BufferGeometry[] = [
    paint(body, () => white),
    paint(cab, (_nx, ny) => (ny > 0.6 ? white : glass)),
  ];
  const wheel = lin('#15161a');
  for (const [x, z] of [[1.38, 0.86], [1.38, -0.86], [-1.36, 0.86], [-1.36, -0.86]]) {
    const w = new CylinderGeometry(0.34, 0.34, 0.24, 10).rotateX(Math.PI / 2).translate(x, 0.34, z);
    parts.push(paint(w, () => wheel));
  }
  const m = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return m;
}

function lightsGeometry() {
  const parts: BufferGeometry[] = [];
  const head = lin('#fff2d8'), tail = lin('#ff2a16');
  for (const z of [0.62, -0.62]) {
    parts.push(paint(new BoxGeometry(0.1, 0.13, 0.34).translate(2.18, 0.72, z), () => head));
    parts.push(paint(new BoxGeometry(0.1, 0.13, 0.34).translate(-2.18, 0.76, z), () => tail));
  }
  const m = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return m;
}

/** Light trail geometry - short quad extending behind the car */
function trailGeometry() {
  // Wider and longer trail for headlights (front), shorter for taillights (back)
  const head = new PlaneGeometry(3.5, 0.3).rotateX(-Math.PI / 2).translate(4.2, 0.7, 0);
  const tail = new PlaneGeometry(2.5, 0.25).rotateX(-Math.PI / 2).translate(-4.0, 0.7, 0);
  const m = mergeGeometries([head, tail], false)!;
  head.dispose(); tail.dispose();
  return m;
}

// --- Road path system ---

interface RoadPath {
  name: string;
  points: Vector3[];       // Polyline points in local metres
  length: number;          // Total path length
  cumLengths: number[];    // Cumulative lengths at each point
  directions: number[];    // Forward direction (ry) at each segment
  curvatures: number[];    // Curvature at each segment (for speed reduction)
}

function buildRoadPath(coords: [number, number][], name: string): RoadPath {
  const points = coords.map(([x, z]) => new Vector3(x, 0, z));
  const cumLengths: number[] = [0];
  const directions: number[] = [];
  const curvatures: number[] = [];
  
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x;
    const dz = points[i + 1].z - points[i].z;
    const segLen = Math.hypot(dx, dz);
    cumLengths.push(cumLengths[i] + segLen);
    
    // Direction: angle from +x axis, adjusted so car faces forward
    directions.push(Math.atan2(-dz, dx));
    
    // Curvature: angular change from previous segment
    if (i > 0) {
      const angleDiff = Math.abs(directions[i] - directions[i - 1]);
      const normalized = Math.min(angleDiff, 2 * Math.PI - angleDiff);
      curvatures.push(normalized / segLen);
    } else {
      curvatures.push(0);
    }
  }
  // Duplicate last direction and curvature
  directions.push(directions[directions.length - 1] || 0);
  curvatures.push(0);
  
  return {
    name,
    points,
    length: cumLengths[cumLengths.length - 1],
    cumLengths,
    directions,
    curvatures,
  };
}

/** Sample position and rotation on a path at distance t (wraps around for loops) */
function samplePath(path: RoadPath, t: number, loop: boolean): { pos: Vector3; ry: number; curvature: number } {
  const len = path.length;
  if (len < 0.1) return { pos: path.points[0]?.clone() || new Vector3(), ry: 0, curvature: 0 };
  
  // Wrap or clamp
  let d = loop ? ((t % len) + len) % len : Math.max(0, Math.min(len, t));
  
  // Find segment
  let seg = 0;
  for (let i = 1; i < path.cumLengths.length; i++) {
    if (path.cumLengths[i] >= d) { seg = i - 1; break; }
  }
  
  const segStart = path.cumLengths[seg];
  const segEnd = path.cumLengths[seg + 1] || segStart;
  const segLen = segEnd - segStart;
  const f = segLen > 0.01 ? (d - segStart) / segLen : 0;
  
  const p0 = path.points[seg];
  const p1 = path.points[seg + 1] || p0;
  const pos = new Vector3().lerpVectors(p0, p1, f);
  
  return {
    pos,
    ry: path.directions[seg] || 0,
    curvature: path.curvatures[seg] || 0,
  };
}

// --- Build paths from OSM data and procedural grid ---

function buildAllPaths(): RoadPath[] {
  const paths: RoadPath[] = [];
  
  // OSM roads converted to local coordinates
  const osmRoads = osmData.roads as Record<string, { coords: number[][]; width_m: number; name: string }>;
  
  for (const [key, road] of Object.entries(osmRoads)) {
    const localCoords = polylineToLocal(road.coords as [number, number][]);
    if (localCoords.length >= 2) {
      paths.push(buildRoadPath(localCoords, key));
      // Also add reverse path for bidirectional traffic
      paths.push(buildRoadPath([...localCoords].reverse(), key + '_rev'));
    }
  }
  
  // Tower loop road (SITE_LOOP) - semicircle west + straight east
  const loopPoints: [number, number][] = [];
  // West semicircle, from south to north
  for (let a = -Math.PI / 2; a <= Math.PI / 2; a += 0.15) {
    loopPoints.push([
      Math.cos(a) * -SITE_LOOP.r,  // west-facing semicircle
      Math.sin(a) * SITE_LOOP.r,
    ]);
  }
  // East straight edge
  loopPoints.push([SITE_LOOP.xe, SITE_LOOP.r]);
  loopPoints.push([SITE_LOOP.xe, -SITE_LOOP.r]);
  // Close the loop
  loopPoints.push([Math.cos(-Math.PI / 2) * -SITE_LOOP.r, Math.sin(-Math.PI / 2) * SITE_LOOP.r]);
  paths.push(buildRoadPath(loopPoints, 'tower_loop'));
  paths.push(buildRoadPath([...loopPoints].reverse(), 'tower_loop_rev'));
  
  // Procedural grid roads (legacy fallback / additional coverage)
  const span = 2;
  for (let i = -span; i <= span + 1; i++) {
    const rx = roadX(i), rz = roadZ(i);
    // E-W roads
    paths.push(buildRoadPath([[-340, rz], [340, rz]], `grid_ew_${i}`));
    paths.push(buildRoadPath([[340, rz], [-340, rz]], `grid_ew_${i}_rev`));
    // N-S roads
    paths.push(buildRoadPath([[rx, -340], [rx, 340]], `grid_ns_${i}`));
    paths.push(buildRoadPath([[rx, 340], [rx, -340]], `grid_ns_${i}_rev`));
  }
  
  return paths;
}

// --- Traffic car state ---

interface Car {
  pathIdx: number;
  distance: number;      // Distance along path
  speed: number;         // Current speed (m/s)
  baseSpeed: number;     // Normal cruising speed
  laneOffset: number;    // Perpendicular offset from path centre
  scale: number;         // Size variation
  colorIdx: number;      // Paint color index
}

const PAINT_COLORS = [
  '#f1f1ee', '#f1f1ee', '#f1f1ee', '#e4e5e7', '#c4c7cc', '#8e9399',
  '#2b2e33', '#1c1e22', '#9c2a2a', '#2e4f8f', '#cfc3a6', '#5d6b5a',
];

// Speed range: 30-50 km/h = 8.3-13.9 m/s
const SPEED_MIN = 8.3;
const SPEED_MAX = 13.9;

export interface Traffic {
  group: Group;
  tick(dt: number, timeOfDay: number, reducedMotion: boolean): void;
  setNight(lamp: number): void;
  stats: { cars: number };
  dispose(): void;
}

export function buildTraffic(mobile: boolean, obstacles: Obstacle[]): Traffic {
  const R = rng(7823);
  const group = new Group();
  const disposables: { dispose(): void }[] = [];
  
  const paths = buildAllPaths();
  const carCount = mobile ? 75 : 160;
  
  // Initialize cars
  const cars: Car[] = [];
  for (let i = 0; i < carCount; i++) {
    const pathIdx = Math.floor(R() * paths.length);
    const path = paths[pathIdx];
    cars.push({
      pathIdx,
      distance: R() * path.length,
      speed: SPEED_MIN + R() * (SPEED_MAX - SPEED_MIN),
      baseSpeed: SPEED_MIN + R() * (SPEED_MAX - SPEED_MIN),
      laneOffset: (R() < 0.5 ? -1 : 1) * (2.5 + R() * 1.5), // Lane offset 2.5-4m
      scale: 0.94 + R() * 0.16,
      colorIdx: Math.floor(R() * PAINT_COLORS.length),
    });
  }
  
  // Build car mesh
  const carGeo = carGeometry();
  const carMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.34,
    metalness: 0.55,
    envMapIntensity: 1.2,
  });
  const carMesh = new InstancedMesh(carGeo, carMat, carCount);
  
  // Build lights mesh
  const lightGeo = lightsGeometry();
  const lightMat = new MeshBasicMaterial({ vertexColors: true });
  const lightMesh = new InstancedMesh(lightGeo, lightMat, carCount);
  
  // Build trail mesh for night
  const trailGeo = trailGeometry();
  const trailMat = new MeshBasicMaterial({
    color: '#ffcc88',
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const trailMesh = new InstancedMesh(trailGeo, trailMat, carCount);
  
  // Set initial colors
  const col = new Color();
  cars.forEach((c, i) => {
    carMesh.setColorAt(i, col.set(PAINT_COLORS[c.colorIdx]));
  });
  if (carMesh.instanceColor) carMesh.instanceColor.needsUpdate = true;
  
  // Add to scene
  group.add(carMesh, lightMesh, trailMesh);
  carMesh.castShadow = true;
  carMesh.receiveShadow = true;
  carMesh.frustumCulled = false;
  lightMesh.frustumCulled = false;
  trailMesh.frustumCulled = false;
  trailMesh.renderOrder = 5;
  
  disposables.push(carGeo, carMat, lightGeo, lightMat, trailGeo, trailMat);
  
  // Reusable matrix/quaternion
  const m4 = new Matrix4();
  const qq = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const pos = new Vector3();
  const scale = new Vector3();
  const perpDir = new Vector3();
  
  // Check if position is inside a building
  const inBuilding = (x: number, z: number) =>
    obstacles.some((o) => x > o.x0 - 2 && x < o.x1 + 2 && z > o.z0 - 2 && z < o.z1 + 2);
  
  function updateMatrices() {
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      const path = paths[car.pathIdx];
      const { pos: pathPos, ry } = samplePath(path, car.distance, true);
      
      // Calculate perpendicular offset for lane
      perpDir.set(Math.sin(ry), 0, Math.cos(ry));
      pos.copy(pathPos).addScaledVector(perpDir, car.laneOffset);
      pos.y = 0.02;
      
      // Skip if inside building
      if (inBuilding(pos.x, pos.z)) continue;
      
      qq.setFromAxisAngle(up, ry);
      scale.set(car.scale, car.scale, car.scale);
      m4.compose(pos, qq, scale);
      
      carMesh.setMatrixAt(i, m4);
      lightMesh.setMatrixAt(i, m4);
      trailMesh.setMatrixAt(i, m4);
    }
    
    carMesh.instanceMatrix.needsUpdate = true;
    lightMesh.instanceMatrix.needsUpdate = true;
    trailMesh.instanceMatrix.needsUpdate = true;
  }
  
  // Initial positions
  updateMatrices();
  
  return {
    group,
    stats: { cars: carCount },
    
    tick(dt: number, timeOfDay: number, reducedMotion: boolean) {
      if (reducedMotion) return;
      
      // Time-of-day density factor: busy during day (0), golden (1), less at blue (2), sparse at night (3)
      // We interpret timeOfDay as 0-3 keyframe index
      const nightFactor = timeOfDay > 2.5 ? 0.3 : timeOfDay > 1.5 ? 0.6 : 1.0;
      
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        const path = paths[car.pathIdx];
        
        // Sample current position to get curvature
        const { curvature } = samplePath(path, car.distance, true);
        
        // Slow down at curves and junctions
        const curveFactor = 1 - Math.min(0.5, curvature * 8);
        const targetSpeed = car.baseSpeed * curveFactor * nightFactor;
        
        // Smooth speed change
        car.speed += (targetSpeed - car.speed) * Math.min(1, dt * 3);
        
        // Move along path
        car.distance += car.speed * dt;
        
        // Wrap around on path
        if (car.distance > path.length) {
          car.distance -= path.length;
        }
      }
      
      updateMatrices();
    },
    
    setNight(lamp: number) {
      // Lights brightness
      lightMat.color.setScalar(0.3 + lamp * 2.4);
      // Trail opacity
      trailMat.opacity = lamp * 0.25;
    },
    
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
