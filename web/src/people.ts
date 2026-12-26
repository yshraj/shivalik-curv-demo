import {
  BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, Float32BufferAttribute, Group, IcosahedronGeometry,
  InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from './ground';
import { fx } from './fx';
import type { Obstacle } from './buildings';
import { KEYS } from './rig';
import {
  DROPOFF, OCC, RAMP, ROADS, TOWER_KEEP, type Road, type Vec2, carriagewayClearance, isSurfaced, occAt, occNear, offsetPolyline,
  polylineLength, slicePolyline, walkRuns,
} from './site/network';

/**
 * Human scale (`?fx=people`): static, low-poly figures, about 1.7 m tall, standing on the footways
 * and at the drop-off. Two poses (standing, walking) and two instanced meshes per pose, one for
 * garments and one for skin and hair, so the whole crowd costs four draw calls. Placement is
 * seeded and checked against the carriageways, buildings, the tower keep-out and the camera's low
 * path. Nothing animates and nothing casts a shadow.
 */

const WALK_Y = 0.17;     // top of the raised sidewalk slab (roads.ts)
const GROUND_Y = 0.03;   // ground under the forecourt

// Garment colours are multiplied by the per-instance colour; the ratio bakes trousers, shoes and hair.
const SHIRTS = ['#c9c2b4', '#8f9aa6', '#5b6e7c', '#e8e4da', '#a85d4a', '#6f7d5c', '#d6b85a', '#3b4a63', '#b7c6cc', '#2c2f36', '#9d6b8c', '#e0d8c4'];
const TROUSERS = ['#2f3440', '#5d5a52', '#7a7f88', '#3e3a33', '#1f2a3d', '#8c8576', '#4a4f3a', '#23262b'];
const SKINS = ['#8d5b3c', '#6b4128', '#b77c55', '#d9a57c', '#f0c7a3', '#5a3a26', '#c08a62'];
const RATIO = { shirt: 1, trousers: 1, shoes: 0.16, hair: 0.08 } as const;

/** Non-indexed copy with a flat colour ratio per vertex, so one material shades every part. */
function part(g: BufferGeometry, x: number, y: number, z: number, ratio: number, rx = 0, rz = 0, sy = 1, sz = 1): BufferGeometry {
  g.rotateX(rx).rotateZ(rz).scale(1, sy, sz).translate(x, y, z);
  g.deleteAttribute('uv');
  const n = (g.index ? g.toNonIndexed() : g);
  const cnt = n.attributes.position.count;
  const col = new Float32Array(cnt * 3);
  for (let i = 0; i < cnt; i++) { col[i * 3] = ratio; col[i * 3 + 1] = ratio; col[i * 3 + 2] = ratio; }
  n.setAttribute('color', new Float32BufferAttribute(col, 3));
  return n;
}

/** Soft radial gradient for the contact shadow under each figure: dark at the feet, clear at the rim. */
function contactTexture(): CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d')!;
  const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Limb geometry with its pivot at the origin (top end), so a rotation swings it from the joint. */
function limb(r0: number, r1: number, len: number) { return new CylinderGeometry(r0, r1, len, 6, 1, true).translate(0, -len / 2, 0); }

/**
 * One pose in three colour groups, each its own instanced mesh so colour comes from instanceColor:
 * shirt (torso, sleeves, shoulders, hair as a dark ratio), trousers (legs, pelvis, shoes as a ratio)
 * and skin (neck, head, hands).
 */
function figure(walking: boolean): { shirt: BufferGeometry; trousers: BufferGeometry; skin: BufferGeometry } {
  const shirt: BufferGeometry[] = [], trousers: BufferGeometry[] = [], skin: BufferGeometry[] = [];
  const sw = walking ? 0.36 : 0;  // swing of the leg (hip) and arm (shoulder), radians: a readable stride at distance
  for (const side of [-1, 1]) {
    // legs pivot at the hip; the walking leg swings forward/back, the other opposite
    trousers.push(part(limb(0.075, 0.065, 0.8), side * 0.09, 0.86, 0, RATIO.trousers, side * sw * 0.5, 0));
    // the foot sits at the end of the swung leg: 0.8 m below the hip, rotated by the leg's own angle
    trousers.push(part(new BoxGeometry(0.1, 0.07, 0.24), side * 0.09 + 0, 0.035, 0.04 - (walking ? 0.8 * Math.sin(side * sw * 0.5) : 0), RATIO.shoes));
    // arms pivot at the shoulder and swing opposite the legs
    shirt.push(part(limb(0.05, 0.043, 0.6), side * 0.21, 1.42, 0, RATIO.shirt, -side * sw * 0.9, -side * 0.05));
    // shoulder mass and hand
    shirt.push(part(new IcosahedronGeometry(0.075, 0), side * 0.19, 1.42, 0, RATIO.shirt));
    // the hand hangs at the end of the swung arm: 0.6 m below the shoulder, so its z follows the swing
    skin.push(part(new IcosahedronGeometry(0.048, 0), side * 0.22, 0.8, walking ? 0.6 * Math.sin(side * sw * 0.9) : 0.02, 1));
  }
  // pelvis, torso, hair cap
  trousers.push(part(new BoxGeometry(0.34, 0.16, 0.2), 0, 0.86, 0, RATIO.trousers));
  shirt.push(part(new CylinderGeometry(0.19, 0.16, 0.6, 7), 0, 1.18, 0, RATIO.shirt, 0, 0, 1, 0.62));
  shirt.push(part(new IcosahedronGeometry(0.118, 0), 0, 1.69, -0.005, RATIO.hair, 0, 0, 0.55, 1));
  // neck and head
  skin.push(part(new CylinderGeometry(0.05, 0.056, 0.1, 6, 1, true), 0, 1.52, 0, 1));
  skin.push(part(new IcosahedronGeometry(0.11, 1), 0, 1.63, 0.005, 1));
  const merge = (list: BufferGeometry[]) => { const g = mergeGeometries(list, false)!; list.forEach((x) => x.dispose()); g.computeBoundingSphere(); return g; };
  return { shirt: merge(shirt), trousers: merge(trousers), skin: merge(skin) };
}

export interface People {
  group: Group;
  /** Placed figures (for the validation suite and debugging). */
  positions: { x: number; z: number; ry: number; walking: boolean }[];
  count: number;
  /** Carriageway or building hits among the placed figures. Must be 0. */
  violations: number;
  setNight(n: number): void;
  dispose(): void;
}

interface Seg { line: Vec2[]; L: number; cum: number }

export function buildPeople(mobile: boolean, footprints: Obstacle[], parked: { x: number; z: number }[], keepOut: Obstacle[]): People | null {
  if (!fx('people')) return null;
  const R = rng(5151);
  const group = new Group();
  const inBuilding = (x: number, z: number, pad: number) => footprints.some((o) => x > o.x0 - pad && x < o.x1 + pad && z > o.z0 - pad && z < o.z1 + pad);
  const inKeep = (x: number, z: number) => keepOut.some((o) => x > o.x0 - 1 && x < o.x1 + 1 && z > o.z0 - 1 && z < o.z1 + 1);
  // the camera's low path: keep figures a few metres off it so the approach stays clear
  const curve = new CatmullRomCurve3(KEYS.map((k) => new Vector3(...k.p)), false, 'centripetal');
  const low: Vec2[] = [];
  for (let i = 0; i <= 120; i++) { const p = curve.getPoint(i / 120); if (p.y < 15) low.push([p.x, p.z]); }
  const nearLow = (x: number, z: number) => low.some(([px, pz]) => Math.hypot(px - x, pz - z) < 5);
  const nearParked = (x: number, z: number) => parked.some((c) => Math.hypot(c.x - x, c.z - z) < 2.4);
  const reach = mobile ? 330 : 520;

  // footway lines: the sidewalk band, offset to its outer half so street lamps (kerb + 0.7 m) stay clear
  const segs: Seg[] = [];
  let total = 0;
  for (const r of ROADS as Road[]) {
    if (!isSurfaced(r) || r.construction || r.sidewalk < 2.0) continue;
    const hw = r.width / 2, ws = r.sidewalk;
    for (const side of [1, -1]) {
      if ((side > 0 && !r.walkLeft) || (side < 0 && !r.walkRight)) continue;
      const off = side * (hw + Math.min(ws - 0.5, Math.max(1.4, ws * 0.6)));
      for (const run of walkRuns(r, r.pts, side * (hw + ws / 2), ws / 2 + 0.5)) {
        const line = offsetPolyline(run, off);
        const L = polylineLength(line);
        if (L < 4) continue;
        total += L;
        segs.push({ line, L, cum: total });
      }
    }
  }

  const target = mobile ? 40 : 120;
  const minGap = 2.6;
  const placed: { x: number; z: number; ry: number; walking: boolean }[] = [];
  const clear = (x: number, z: number) => placed.every((p) => Math.hypot(p.x - x, p.z - z) >= minGap);
  const ok = (x: number, z: number) =>
    Math.hypot(x, z) < reach && carriagewayClearance(x, z, 6) > 0.8 &&
    !occNear(x, z, 0.6, OCC.CARRIAGEWAY | OCC.JUNCTION | OCC.WATER | OCC.CONSTRUCTION) &&
    !inBuilding(x, z, 1.5) && !inKeep(x, z) && !nearLow(x, z) && !nearParked(x, z);

  // walkers along the footways, weighted by length
  const nearTarget = Math.round(target * 0.6);
  for (let tries = 0; placed.length < target && tries < target * 80 && total > 0; tries++) {
    // the first 60% sit close to the tower so they read at the hero and podium stops; the rest spread out
    const near = placed.length < nearTarget;
    const v = R() * total;
    const s = segs.find((g) => g.cum >= v) ?? segs[segs.length - 1];
    const t = R() * s.L;
    const [p] = slicePolyline(s.line, t, t + 0.01);
    const seg = slicePolyline(s.line, Math.max(0, t - 0.5), t + 0.5);
    if (!p || seg.length < 2) continue;
    const dx = seg[seg.length - 1][0] - seg[0][0], dz = seg[seg.length - 1][1] - seg[0][1];
    const [x, z] = [p[0], p[1]];
    if (near && Math.hypot(x, z) > 150) continue;
    if (!ok(x, z) || !clear(x, z)) continue;
    const walking = R() < 0.7;
    placed.push({ x, z, ry: Math.atan2(dx, dz) + (R() < 0.5 ? 0 : Math.PI), walking });
  }

  // a few people at the drop-off forecourt, facing the tower
  const standers = mobile ? 3 : 8;
  let stood = 0;
  for (let tries = 0; stood < standers && tries < 400; tries++) {
    const x = DROPOFF.x0 + 3.5 + R() * (DROPOFF.x1 - DROPOFF.x0 - 5);
    const z = DROPOFF.z0 + 1 + R() * (DROPOFF.z1 - DROPOFF.z0 - 2);
    if (!ok(x, z) || !clear(x, z)) continue;
    // never on the tower's own footprint or the basement ramp
    if (x > TOWER_KEEP.x0 - 1 && x < TOWER_KEEP.x1 + 1 && z > TOWER_KEEP.z0 - 1 && z < TOWER_KEEP.z1 + 1) continue;
    if (x > RAMP.x0 - 2 && x < RAMP.x1 + 2 && z > RAMP.z0 - 2 && z < RAMP.z1 + 2) continue;
    placed.push({ x, z, ry: Math.atan2(-x, -z), walking: false });
    stood++;
  }

  // one set of three instanced meshes per pose
  const fig = [figure(false), figure(true)];
  const R2 = rng(8844);   // build and tint; a separate stream so placement is untouched
  const shirtCol = new Color(), trouserCol = new Color(), skinCol = new Color(), m4 = new Matrix4(), q = new Matrix4();
  const geos: BufferGeometry[] = [];
  const mats: MeshStandardMaterial[] = [];
  const blobMatList: MeshBasicMaterial[] = [];
  const texs: CanvasTexture[] = [];
  const meshes: { mesh: InstancedMesh; full: number }[] = [];
  // one contact-shadow blob per figure, all in one draw call; `slot` maps each blob to its pose and index
  const blobTex = contactTexture();
  const blobGeo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const blobMat = new MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, color: '#000000', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const blobs = new InstancedMesh(blobGeo, blobMat, placed.length);
  const slot: { pose: number; j: number }[] = [];
  const blobMats: Matrix4[] = [];
  const garmentMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  const skinMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, metalness: 0 });
  mats.push(garmentMat, skinMat);
  for (const pose of [0, 1]) {
    const list = placed.filter((p) => p.walking === (pose === 1));
    if (!list.length) continue;
    const { shirt, trousers, skin } = fig[pose];
    geos.push(shirt, trousers, skin);
    const sm = new InstancedMesh(shirt, garmentMat, list.length);
    const tm = new InstancedMesh(trousers, garmentMat, list.length);
    const km = new InstancedMesh(skin, skinMat, list.length);
    list.forEach((p, i) => {
      // build: height and width vary a little per person, so one figure is not a copy of the next
      const h = 0.93 + R2() * 0.14, w = 0.9 + R2() * 0.22;
      q.makeRotationY(p.ry);
      const y = p.walking ? WALK_Y : (occAt(p.x, p.z) & OCC.WALK ? WALK_Y : GROUND_Y);
      m4.copy(q).scale(new Vector3(w, h, w)).setPosition(p.x, y, p.z);
      sm.setMatrixAt(i, m4); tm.setMatrixAt(i, m4); km.setMatrixAt(i, m4);
      // the blob sits flat under the feet: 0.8 x 0.7 m standing, longer along the facing direction when walking
      const bm = new Matrix4().makeScale(p.walking ? 0.65 * w : 0.8 * w, 1, p.walking ? 1.0 * w : 0.7 * w).premultiply(q).setPosition(p.x, y + 0.012, p.z);
      slot.push({ pose, j: i });
      blobMats.push(bm);
      blobs.setMatrixAt(blobMats.length - 1, bm);
      shirtCol.set(SHIRTS[Math.floor(R() * SHIRTS.length)]).multiplyScalar(0.92 + R() * 0.16);
      trouserCol.set(TROUSERS[Math.floor(R() * TROUSERS.length)]);
      skinCol.set(SKINS[Math.floor(R() * SKINS.length)]);
      sm.setColorAt(i, shirtCol); tm.setColorAt(i, trouserCol); km.setColorAt(i, skinCol);
    });
    for (const im of [sm, tm, km]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = false; im.receiveShadow = true; im.frustumCulled = false;
      group.add(im);
      meshes.push({ mesh: im, full: list.length });
    }
  }

  blobs.count = blobMats.length;
  blobs.instanceMatrix.needsUpdate = true;
  blobs.frustumCulled = false; blobs.castShadow = false; blobs.receiveShadow = false;
  blobs.renderOrder = 3;   // after the near ground layer (renderOrder 2), like the tree contact discs
  group.add(blobs);
  geos.push(blobGeo); blobMatList.push(blobMat); texs.push(blobTex);

  const poseCount = [0, 1].map((pose) => placed.filter((p) => p.walking === (pose === 1)).length);
  const zeroM = new Matrix4().makeScale(0, 0, 0);
  const violations = placed.filter((p) => carriagewayClearance(p.x, p.z, 4) < 0 || inBuilding(p.x, p.z, 0)).length;

  return {
    group,
    positions: placed,
    count: placed.length,
    violations,
    // night: the crowd thins out, deterministic by index so the same people leave first
    setNight(n: number) {
      const keep = 1 - 0.7 * Math.min(1, Math.max(0, n));
      for (const { mesh, full } of meshes) mesh.count = Math.round(full * keep);
      // the blobs follow their figures: a figure culled above loses its shadow too (zero-scale matrix)
      slot.forEach((s, k) => {
        const on = s.j < Math.round(poseCount[s.pose] * keep);
        blobs.setMatrixAt(k, on ? blobMats[k] : zeroM);
      });
      blobs.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      blobMatList.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
