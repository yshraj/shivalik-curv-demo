import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Float32BufferAttribute, Group,
  IcosahedronGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GRID, PLAZA_PANELS, rng, roadX, roadZ } from './ground';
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
  const PAINT = ['#f1f1ee', '#f1f1ee', '#f1f1ee', '#e4e5e7', '#c4c7cc', '#8e9399', '#2b2e33', '#1c1e22', '#9c2a2a', '#2e4f8f', '#cfc3a6', '#5d6b5a'];
  const cars: { x: number; z: number; ry: number; c: string; s: number }[] = [];
  const radius = mobile ? 200 : 340;
  const span = 2;
  const lanes: [number, number][] = [[-10.6, 1], [-5.4, 1], [5.4, -1], [10.6, -1]];
  for (let i = -span; i <= span + 1; i++) {
    for (const ew of [true, false]) {
      const rc = ew ? roadZ(i) : roadX(i);
      const gridStep = ew ? GRID.px : GRID.pz, gridOrg = ew ? GRID.ox : GRID.oz;
      for (const [lane, dir] of lanes) {
        let t = -radius + R() * 20;
        while (t < radius) {
          t += 13 + R() * R() * 70;
          const d = (((t - gridOrg) % gridStep) + gridStep) % gridStep;
          const near = Math.min(d, gridStep - d);
          if (near < 22) continue; // keep junction boxes clear
          const x = ew ? t : rc + lane, z = ew ? rc + lane : t;
          if (Math.hypot(x, z) > radius) continue;
          if (nearCamera(x, z, 12)) continue;
          const ry = ew ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? -Math.PI / 2 : Math.PI / 2);
          cars.push({ x, z, ry, c: PAINT[Math.floor(R() * PAINT.length)], s: 0.94 + R() * 0.16 });
        }
      }
    }
  }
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
  // plaza: benches on the south edge of the lawns facing the entrance side, bollards along the kerb
  for (const [x0, x1, z0, z1] of PLAZA_PANELS) {
    const south = z1 > 0 ? z1 + 2.2 : z0 - 2.2;
    const ry = z1 > 0 ? 0 : Math.PI;
    for (let x = x0 + 6; x < x1 - 4; x += 9) benches.push({ x, z: south, ry });
  }
  for (let z = -46; z <= 46; z += 4.6) bollards.push({ x: 23, z });
  if (!mobile) {
    // streets: a bench at the outer edge of the footpath roughly every 50 m
    for (let i = -1; i <= 2; i++) {
      for (let t = -200; t <= 200; t += 52) {
        for (const off of [-17, 17]) {
          const a = { x: roadX(i) + off, z: t + R() * 8, ry: off < 0 ? Math.PI / 2 : -Math.PI / 2 };
          const b = { x: t + R() * 8, z: roadZ(i) + off, ry: off < 0 ? 0 : Math.PI };
          for (const p of [a, b]) if (!inBuilding(p.x, p.z) && !nearCamera(p.x, p.z, 8) && Math.hypot(p.x, p.z) < 260) benches.push(p);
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
  // medians of the nearer roads: a flower patch roughly every 28 m
  if (!mobile) {
    for (let i = -1; i <= 2; i++) {
      for (let t = -190; t <= 190; t += 28) {
        const jx = roadX(i), jz = roadZ(i);
        const near = (d: number, gs: number) => { const m = (((d - 0) % gs) + gs) % gs; return Math.min(m, gs - m); };
        const cand = [{ x: jx, z: t, ry: Math.PI / 2 }, { x: t, z: jz, ry: 0 }];
        for (const c of cand) {
          if (nearCamera(c.x, c.z, 10) || inBuilding(c.x, c.z) || Math.hypot(c.x, c.z) > 220) continue;
          if (near(c.ry === 0 ? c.x - GRID.ox : c.z - GRID.oz, c.ry === 0 ? GRID.px : GRID.pz) < 30) continue;
          beds.push({ x: c.x, z: c.z, ry: c.ry, len: 9, tone: Math.floor(R() * 5) });
        }
      }
    }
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
  const TONES = [
    ['#e0509a', '#f08cbc', '#b83a7e'], ['#f2c230', '#ffdf6e', '#e0a21a'], ['#f4f0e6', '#ffffff', '#dcd6c4'],
    ['#ee7a2c', '#ffa860', '#d0581a'], ['#8a56c8', '#b08ae0', '#6a3ea8'],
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

  return {
    group,
    stats: { cars: cars.length, furniture: benches.length + bollards.length + hedges.length, flowerBlobs: blobs.length },
    setNight(lamp) { lightMat.color.setScalar(0.3 + lamp * 2.4); },
    dispose() { disposables.forEach((d) => d.dispose()); },
  };
}
