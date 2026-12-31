import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Float32BufferAttribute, Group,
  IcosahedronGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from './ground';
import {
  AREAS, DROPOFF, OCC, PLOT, RAMP, ROADS, isSurfaced, occNear, offsetPolyline, orientedRect, pointInPolygon,
  polylineLength, polylineNormals, slicePolyline,
} from './site/network';

/** Lawn panels on the east forecourt of the plot, between the drop-off and the plot edge [x0, x1, z0, z1]. */
export const PLAZA_PANELS: [number, number, number, number][] = [[27, 38, 20, 52], [27, 38, -52, -22]];
import { KEYS } from './rig';
import type { Obstacle } from './buildings';

/**
 * Vehicles, street furniture, hedges and flower beds. All instanced, all low-poly:
 * at the distances the scroll path sees them from, what sells a car is the stance
 * (wheel arches, a glasshouse narrower than the body, a dark window line) and the
 * paint colour mix, not the triangle count.
 */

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
  // slight nose and tail rake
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
    // glasshouse: paint colour on the roof, dark glass on every side face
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

function benchGeometry() {
  const wood = lin('#7a5a3c'), steel = lin('#3a3d42');
  const parts = [
    paint(new BoxGeometry(1.9, 0.06, 0.46).translate(0, 0.46, 0), () => wood),
    paint(new BoxGeometry(1.9, 0.34, 0.05).translate(0, 0.72, -0.22), () => wood),
    paint(new BoxGeometry(0.06, 0.46, 0.5).translate(-0.82, 0.23, 0), () => steel),
    paint(new BoxGeometry(0.06, 0.46, 0.5).translate(0.82, 0.23, 0), () => steel),
  ];
  const m = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return m;
}

export interface Props {
  group: Group;
  stats: { cars: number; furniture: number; flowerBlobs: number };
  parked: { x: number; z: number; ry: number }[];
  setNight(lamp: number): void;
  dispose(): void;
}

export function buildProps(mobile: boolean, obstacles: Obstacle[]): Props {
  const R = rng(9137);
  const group = new Group();
  const disposables: { dispose(): void }[] = [];

  // Camera path samples at low altitude: nothing is placed where the lens would sit inside it.
  const curve = new CatmullRomCurve3(KEYS.map((k) => new Vector3(...k.p)), false, 'centripetal');
  const lowPath: Vector3[] = [];
  for (let i = 0; i <= 120; i++) { const p = curve.getPoint(i / 120); if (p.y < 15) lowPath.push(p); }
  const nearCamera = (x: number, z: number, pad: number) => lowPath.some((p) => Math.hypot(p.x - x, p.z - z) < pad);
  const inBuilding = (x: number, z: number) => obstacles.some((o) => x > o.x0 - 1 && x < o.x1 + 1 && z > o.z0 - 1 && z < o.z1 + 1);

  const m4 = new Matrix4(), qq = new Quaternion(), up = new Vector3(0, 1, 0), one = new Vector3(1, 1, 1), pos = new Vector3();

  // ---------- vehicles ----------
  const PAINT = ['#f1f1ee', '#f1f1ee', '#f1f1ee', '#e4e5e7', '#c4c7cc', '#8e9399', '#2b2e33', '#1c1e22', '#7d1f22', '#2e4f8f', '#cfc3a6', '#5d6b5a'];
  // Parked cars only where OSM maps parking, plus a few waiting in the CURV drop-off lay-by.
  const cars: { x: number; z: number; ry: number; c: string; s: number }[] = [];
  for (const a of AREAS) {
    if (a.kind !== 'parking' || Math.hypot(a.pts[0][0], a.pts[0][1]) > (mobile ? 400 : 1200)) continue;
    const r = orientedRect(a.pts);
    const c = Math.cos(-r.ry), sn = Math.sin(-r.ry);
    // bays 2.5 x 5 m in double rows with a 6 m aisle, along the lot's long axis
    const longX = r.w >= r.d;
    const L = longX ? r.w : r.d, W = longX ? r.d : r.w;
    for (let row = -W / 2 + 2.8; row < W / 2 - 2.5; row += 16) {
      for (const side of [0, 5.4]) {
        for (let t = -L / 2 + 2; t < L / 2 - 2; t += 2.6) {
          if (R() < 0.3) continue;
          const lu = longX ? t : row + side, lv = longX ? row + side : t;
          const x = r.cx + lu * c - lv * sn, z = r.cz + lu * sn + lv * c;
          if (!pointInPolygon(x, z, a.pts) || occNear(x, z, 2, OCC.CARRIAGEWAY | OCC.BUILDING)) continue;
          cars.push({ x, z, ry: r.ry + (longX ? Math.PI / 2 : 0) + (side ? Math.PI : 0), c: PAINT[Math.floor(R() * PAINT.length)], s: 0.94 + R() * 0.12 });
        }
      }
    }
  }
  for (const z of [-9, 1.5]) cars.push({ x: (DROPOFF.x0 + DROPOFF.x1) / 2 + 3, z, ry: Math.PI / 2, c: PAINT[Math.floor(R() * PAINT.length)], s: 1 });
  const carGeo = carGeometry(), lightGeo = lightsGeometry();
  const carMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.55, envMapIntensity: 1.2 });
  const lightMat = new MeshBasicMaterial({ vertexColors: true });
  const carMesh = new InstancedMesh(carGeo, carMat, cars.length);
  const lightMesh = new InstancedMesh(lightGeo, lightMat, cars.length);
  const col = new Color();
  cars.forEach((c, i) => {
    qq.setFromAxisAngle(up, c.ry);
    m4.compose(pos.set(c.x, 0.02, c.z), qq, new Vector3(c.s, c.s, c.s));
    carMesh.setMatrixAt(i, m4); lightMesh.setMatrixAt(i, m4);
    carMesh.setColorAt(i, col.set(c.c));
  });
  for (const m of [carMesh, lightMesh]) { m.instanceMatrix.needsUpdate = true; m.frustumCulled = false; }
  if (carMesh.instanceColor) carMesh.instanceColor.needsUpdate = true;
  carMesh.castShadow = true; carMesh.receiveShadow = true;
  group.add(carMesh, lightMesh);
  disposables.push(carGeo, lightGeo, carMat, lightMat);

  // ---------- street furniture ----------
  const benchGeo = benchGeometry();
  const benchMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const benches: { x: number; z: number; ry: number }[] = [];
  const bollards: { x: number; z: number }[] = [];
  // plaza: benches facing the lawns, bollards along the plot edge with gaps for the driveways
  for (const [x0, x1, z0, z1] of PLAZA_PANELS) {
    for (let z = z0 + 4; z < z1 - 3; z += 8) benches.push({ x: x0 - 1.6, z, ry: Math.PI / 2 });
    void x1;
  }
  for (let z = PLOT.northZ + 4; z <= PLOT.southZ - 4; z += 4.6) {
    if (z > DROPOFF.z0 - 4 && z < DROPOFF.z1 + 4) continue;
    if (z < RAMP.z1 + 2 && z > RAMP.z0) continue;
    bollards.push({ x: PLOT.eastX - 0.6, z });
  }
  if (!mobile) {
    // streets: a bench at the back of the sidewalk roughly every 60 m on the main roads near the plot
    for (const r of ROADS) {
      if (!isSurfaced(r) || r.sidewalk < 2.5 || r.construction) continue;
      const L = polylineLength(r.pts), nr = polylineNormals(r.pts);
      for (const side of [1, -1]) {
        if ((side > 0 && !r.walkLeft) || (side < 0 && !r.walkRight)) continue;
        const line = offsetPolyline(r.pts, side * (r.width / 2 + r.sidewalk - 0.5), nr);
        for (let t = 20 + R() * 20; t < L - 20; t += 60) {
          const seg = slicePolyline(line, t, t + 1);
          if (seg.length < 2) continue;
          const [p, q2] = [seg[0], seg[seg.length - 1]];
          if (Math.hypot(p[0], p[1]) > 280 || nearCamera(p[0], p[1], 8) || inBuilding(p[0], p[1]) || occNear(p[0], p[1], 6, OCC.JUNCTION) || occNear(p[0], p[1], 1, OCC.CARRIAGEWAY)) continue;
          // seat faces the road: bench local -z (backrest) points away from the carriageway
          const h = Math.atan2(q2[1] - p[1], q2[0] - p[0]);
          benches.push({ x: p[0], z: p[1], ry: -h + (side > 0 ? Math.PI : 0) });
        }
      }
    }
  }
  const benchMesh = new InstancedMesh(benchGeo, benchMat, benches.length);
  benches.forEach((b, i) => { qq.setFromAxisAngle(up, b.ry); m4.compose(pos.set(b.x, 0.01, b.z), qq, one); benchMesh.setMatrixAt(i, m4); });
  benchMesh.instanceMatrix.needsUpdate = true; benchMesh.frustumCulled = false; benchMesh.castShadow = true;
  const bolGeo = new CylinderGeometry(0.1, 0.1, 0.85, 8).translate(0, 0.425, 0);
  const bolMat = new MeshStandardMaterial({ color: '#8a8d92', roughness: 0.4, metalness: 0.6 });
  const bolMesh = new InstancedMesh(bolGeo, bolMat, bollards.length);
  bollards.forEach((b, i) => { m4.makeTranslation(b.x, 0, b.z); bolMesh.setMatrixAt(i, m4); });
  bolMesh.instanceMatrix.needsUpdate = true; bolMesh.frustumCulled = false; bolMesh.castShadow = true;
  group.add(benchMesh, bolMesh);
  disposables.push(benchGeo, benchMat, bolGeo, bolMat);

  // ---------- hedges ----------
  const hedgeGeo = new BoxGeometry(1, 1, 1, 6, 2, 2);
  {
    const p = hedgeGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = Math.sin(x * 23.1 + z * 9.7) * Math.cos(x * 11.3 - z * 17.9);
      const top = y > 0.4 ? 1 : 0;
      p.setY(i, y + top * n * 0.12);
      const edge = Math.min(1, Math.abs(y) * 2);
      p.setX(i, x * (1 - 0.1 * (1 - edge) * top)); // softly rounded shoulders
    }
    hedgeGeo.computeVertexNormals();
  }
  const hedgeMat = new MeshStandardMaterial({ color: '#4a6a32', roughness: 0.96 });
  const hedges: { x: number; z: number; len: number; ry: number }[] = [];
  const beds: { x: number; z: number; ry: number; len: number; tone: number }[] = [];
  for (const [x0, x1, z0, z1] of PLAZA_PANELS) {
    const ix0 = x0 + 0.9, ix1 = x1 - 0.9, iz0 = z0 + 0.9, iz1 = z1 - 0.9;
    hedges.push({ x: (ix0 + ix1) / 2, z: iz0, len: ix1 - ix0, ry: 0 }, { x: (ix0 + ix1) / 2, z: iz1, len: ix1 - ix0, ry: 0 });
    hedges.push({ x: ix0, z: (iz0 + iz1) / 2, len: iz1 - iz0, ry: Math.PI / 2 }, { x: ix1, z: (iz0 + iz1) / 2, len: iz1 - iz0, ry: Math.PI / 2 });
    // flower ribbon just inside the hedge on each long side, two tones per panel
    const tone = Math.floor(R() * 5);
    beds.push({ x: (ix0 + ix1) / 2, z: iz1 - 1.8, ry: 0, len: ix1 - ix0 - 3, tone });
    beds.push({ x: (ix0 + ix1) / 2, z: iz0 + 1.8, ry: 0, len: ix1 - ix0 - 3, tone: (tone + 2) % 5 });
  }
  const hedgeMesh = new InstancedMesh(hedgeGeo, hedgeMat, hedges.length);
  hedges.forEach((h, i) => {
    qq.setFromAxisAngle(up, h.ry);
    m4.compose(pos.set(h.x, 0.38, h.z), qq, new Vector3(h.len, 0.78, 0.95));
    hedgeMesh.setMatrixAt(i, m4);
    hedgeMesh.setColorAt(i, col.setRGB(0.9 + R() * 0.2, 1, 0.9 + R() * 0.15));
  });
  hedgeMesh.instanceMatrix.needsUpdate = true; hedgeMesh.frustumCulled = false; hedgeMesh.castShadow = true; hedgeMesh.receiveShadow = true;
  group.add(hedgeMesh);
  disposables.push(hedgeGeo, hedgeMat);

  // ---------- flower beds ----------
  // Bed planting as it reads at 30-150 m: mostly foliage with muted flower colour, not candy.
  const TONES = [
    ['#a8577a', '#7a8a4a', '#5f7a3c'], ['#c9a441', '#6f8848', '#58733a'], ['#d9d4c6', '#6d8646', '#5a7238'],
    ['#b86a3e', '#6c8545', '#56703a'], ['#80628f', '#6b8444', '#55703a'],
  ];
  const blobGeo = new IcosahedronGeometry(1, 0);
  const blobMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 });
  const blobs: { x: number; z: number; r: number; h: number; c: string }[] = [];
  for (const b of beds) {
    const dx = Math.cos(b.ry), dz = -Math.sin(b.ry);
    const pal = TONES[b.tone];
    for (let t = -b.len / 2; t <= b.len / 2; t += 0.8) {
      for (const row of [-0.45, 0.45]) {
        const x = b.x + dx * t + dz * row * -1 + (R() - 0.5) * 0.3, z = b.z + dz * t + dx * row + (R() - 0.5) * 0.3;
        const green = R() < 0.18;
        blobs.push({ x, z, r: 0.34 + R() * 0.2, h: 0.28 + R() * 0.2, c: green ? '#4d7a38' : pal[Math.floor(R() * 3)] });
      }
    }
  }
  const blobMesh = new InstancedMesh(blobGeo, blobMat, blobs.length);
  blobs.forEach((b, i) => {
    m4.compose(pos.set(b.x, b.h * 0.7, b.z), qq.setFromAxisAngle(up, R() * 6), new Vector3(b.r, b.h, b.r));
    blobMesh.setMatrixAt(i, m4); blobMesh.setColorAt(i, col.set(b.c));
  });
  blobMesh.instanceMatrix.needsUpdate = true; blobMesh.frustumCulled = false; blobMesh.receiveShadow = true; blobMesh.castShadow = false;
  if (blobMesh.instanceColor) blobMesh.instanceColor.needsUpdate = true;
  group.add(blobMesh);
  disposables.push(blobGeo, blobMat);

  // ---------- kerbs, planters, ramp railing, entrance doors ----------
  // All unit boxes in two instanced draws. Sizes and positions are estimates for scale, not surveyed.
  type Box = [x: number, y: number, z: number, sx: number, sy: number, sz: number];
  const stone: Box[] = [], metal: Box[] = [], shrubs: [number, number, number][] = [];
  const kerb = (x0: number, z0: number, x1: number, z1: number) =>
    stone.push([(x0 + x1) / 2, 0.08, (z0 + z1) / 2, Math.abs(x1 - x0) + 0.3, 0.16, Math.abs(z1 - z0) + 0.3]);
  // plot edge along the service road, open at the driveways; the drop-off loop and the ramp slot
  for (const [a, b] of [[PLOT.northZ + 4, RAMP.z0 - 1], [RAMP.z1 + 3, DROPOFF.z0 - 3], [DROPOFF.z1 + 3, PLOT.southZ - 4]]) if (b > a) kerb(PLOT.eastX, a, PLOT.eastX, b);
  kerb(DROPOFF.x0, DROPOFF.z0, DROPOFF.x0, DROPOFF.z1);
  kerb(DROPOFF.x0, DROPOFF.z0, DROPOFF.x1, DROPOFF.z0);
  kerb(DROPOFF.x0, DROPOFF.z1, DROPOFF.x1, DROPOFF.z1);
  // raised planters either side of the entrance walk
  for (const z of [-13, -7.5, 7.5, 13]) {
    stone.push([20.5, 0.28, z, 1.5, 0.56, 4]);
    for (let t = -1.5; t <= 1.5; t += 0.75) shrubs.push([20.5 + (R() - 0.5) * 0.3, 0.72, z + t]);
  }
  // railing round the basement ramp: posts and two rails
  for (const x of [RAMP.x0 - 0.3, RAMP.x1 + 0.3]) {
    const len = RAMP.z1 - RAMP.z0, mid = (RAMP.z0 + RAMP.z1) / 2;
    for (const y of [0.6, 1.05]) metal.push([x, y, mid, 0.05, 0.05, len]);
    for (let z = RAMP.z0; z <= RAMP.z1; z += 1.85) metal.push([x, 0.525, z, 0.06, 1.05, 0.06]);
  }
  // entrance doors on the lobby glass (its east face is at x = 15.4 in the model)
  for (const z of [-3.6, -2.4, -1.2, 0, 1.2, 2.4, 3.6]) metal.push([15.55, 1.4, z, 0.14, 2.8, 0.09]);
  metal.push([15.55, 2.85, 0, 0.2, 0.18, 7.4]);
  for (const z of [-0.14, 0.14]) metal.push([15.65, 1.1, z, 0.04, 0.6, 0.04]);
  const unit = new BoxGeometry(1, 1, 1);
  const stoneMat = new MeshStandardMaterial({ color: '#b9b4aa', roughness: 0.85 });
  const metalMat = new MeshStandardMaterial({ color: '#3d4046', roughness: 0.35, metalness: 0.8 });
  for (const [list, mat] of [[stone, stoneMat], [metal, metalMat]] as const) {
    const mesh = new InstancedMesh(unit, mat, list.length);
    list.forEach(([x, y, z, sx, sy, sz], i) => { m4.compose(pos.set(x, y, z), qq.identity(), new Vector3(sx, sy, sz)); mesh.setMatrixAt(i, m4); });
    mesh.instanceMatrix.needsUpdate = true; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = mat === stoneMat;
    group.add(mesh);
  }
  const shrubMesh = new InstancedMesh(blobGeo, blobMat, shrubs.length);
  shrubs.forEach(([x, y, z], i) => {
    m4.compose(pos.set(x, y, z), qq.setFromAxisAngle(up, R() * 6), new Vector3(0.55, 0.38, 0.55));
    shrubMesh.setMatrixAt(i, m4); shrubMesh.setColorAt(i, col.set(R() < 0.5 ? '#3f6a30' : '#557d3a'));
  });
  shrubMesh.instanceMatrix.needsUpdate = true; shrubMesh.frustumCulled = false; shrubMesh.receiveShadow = true;
  group.add(shrubMesh);
  disposables.push(unit, stoneMat, metalMat);

  return {
    group,
    parked: cars.map((c) => ({ x: c.x, z: c.z, ry: c.ry })),
    stats: { cars: cars.length, furniture: benches.length + bollards.length + hedges.length, flowerBlobs: blobs.length },
    setNight(lamp) { lightMat.color.setScalar(0.3 + lamp * 2.4); },
    dispose() { disposables.forEach((d) => d.dispose()); },
  };
}
