/**
 * Three.js objects for one floor, built from layout.ts. Every object is generated in code; the only
 * "texture" is canvas noise. Furniture and finishes are ESTIMATED / illustrative, not from the project.
 * Draw-call plan: shell about 14, fit-out about 14, rest 1-2 each. Everything repeated is instanced.
 */
import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute,
  Group, IcosahedronGeometry, InstancedMesh, Matrix3, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  MeshStandardMaterialParameters, MeshBasicMaterialParameters, PlaneGeometry, Path, PointLight, Quaternion, Shape, ShapeGeometry, ShaderMaterial, SRGBColorSpace, Vector2, Vector3,
  type CubeTexture, type Texture, type Object3D, type BufferAttribute,
} from 'three';
import type { Layout, Box } from './layout';
import type { InteriorLib } from './lib';
import type { Pt } from './walk';

/** Every GPU object the room owns, so exit can dispose all of them. */
export interface Owned { geos: BufferGeometry[]; mats: (MeshStandardMaterial | MeshBasicMaterial | ShaderMaterial)[]; texs: Texture[] }
export interface RoomBuild {
  group: Group;
  owned: Owned;
  lights: PointLight[];
  ceilingMat: MeshBasicMaterial;
  doorPivots: Group[];
  glassMat: ShaderMaterial;
  glassSet(env: CubeTexture, center: Vector3): void;
}

const WOOD = '#b08256', CARPET = '#7b818b', FABRIC = '#33393f', SOFA = '#6d7b86';
const FRAME = '#2a2d33', WHITE = '#e9e9e5', PLASTER = '#e7e3dc';
const MULLION_DEPTH = 0.14, MULLION_W = 0.08;

/** A canvas texture made once per room; the sizes are small so the cost stays low. */
function canvasTex(owned: Owned, size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat: number, srgb = true): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  draw(g, size);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = 1000; // RepeatWrapping
  t.repeat.set(repeat, repeat);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  owned.texs.push(t);
  return t;
}
function seeded(seed: number) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
function carpetDraw(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = CARPET; g.fillRect(0, 0, s, s);
  const r = seeded(3);
  for (let i = 0; i < s * 4; i++) { const v = 0.85 + r() * 0.3; g.fillStyle = `rgba(${v * 120},${v * 124},${v * 130},0.35)`; g.fillRect(r() * s, r() * s, 1 + r() * 2, 1 + r() * 2); }
}
function woodDraw(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = WOOD; g.fillRect(0, 0, s, s);
  const r = seeded(7);
  for (let i = 0; i < 90; i++) { g.strokeStyle = `rgba(90,55,28,${0.05 + r() * 0.12})`; g.lineWidth = 0.6 + r() * 1.6; const y = r() * s; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(s * 0.3, y + r() * 6 - 3, s * 0.6, y + r() * 6 - 3, s, y); g.stroke(); }
}
function fabricDraw(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = SOFA; g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(0,0,0,0.06)';
  for (let x = 0; x < s; x += 3) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
}
function contactDraw(g: CanvasRenderingContext2D, s: number) {
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
}
function foliageDraw(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = '#3f6b3a'; g.fillRect(0, 0, s, s);
  const r = seeded(19);
  for (let i = 0; i < 260; i++) { const v = r(); g.fillStyle = v > 0.5 ? '#5b8c4f' : '#2d5530'; g.beginPath(); g.arc(r() * s, r() * s, 3 + r() * 9, 0, 6.283); g.fill(); }
}

/** Quad strip along a closed or open polyline, from y0 to y1, as a non-indexed mesh. Winding is irrelevant (DoubleSide). */
function strip(pts: Pt[], y0: number, y1: number, closed: boolean): BufferGeometry {
  const pos: number[] = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    pos.push(a.x, y0, a.z, b.x, y0, b.z, b.x, y1, b.z, a.x, y0, a.z, b.x, y1, b.z, a.x, y1, a.z);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
/** Merge several non-indexed geometries, each translated and rotated by a matrix. */
function merge(parts: { g: BufferGeometry; m: Matrix4 }[]): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [];
  const v = new Vector3(), nv = new Vector3();
  for (const { g, m } of parts) {
    const gg = g.index ? g.toNonIndexed() : g;
    const p = gg.getAttribute('position') as BufferAttribute;
    const n = gg.getAttribute('normal') as BufferAttribute;
    const nmat = new Matrix3().getNormalMatrix(m);
    const uv = gg.getAttribute('uv') as BufferAttribute | undefined;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
      nv.fromBufferAttribute(n, i).applyMatrix3(nmat).normalize(); nor.push(nv.x, nv.y, nv.z);
      if (uv) uvs.push(uv.getX(i), uv.getY(i));
    }
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  if (uvs.length) out.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  return out;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number): { g: BufferGeometry; m: Matrix4 } =>
  ({ g: new BoxGeometry(w, h, d), m: new Matrix4().makeTranslation(x, y, z) });

export function buildRoom(L: Layout, env: CubeTexture, centre: Vector3, lowQuality: boolean, lib: InteriorLib): RoomBuild {
  const owned: Owned = { geos: [], mats: [], texs: [] };
  const group = new Group();
  const fy = lib.floorY(L.level), cy = lib.ceilingY(L.level), ch = lib.CLEAR_HEIGHT;
  const FLOOR_TO_FLOOR = lib.FLOOR_TO_FLOOR;
  const std = (o: MeshStandardMaterialParameters) => { const m = new MeshStandardMaterial(o); owned.mats.push(m); return m; };
  const basic = (o: MeshBasicMaterialParameters) => { const m = new MeshBasicMaterial(o); owned.mats.push(m); return m; };
  const geo = <T extends BufferGeometry>(g: T): T => { owned.geos.push(g); return g; };
  const add = <T extends Object3D>(m: T, parent: Object3D = group): T => { parent.add(m); return m; };

  // ---- floor and ceiling (one shape with the atrium as a hole) ----
  // shape coordinates are (x, -z): the floor is rotated by -90 degrees about X
  const shapeWithHole = new Shape(L.outline.map((p) => new Vector2(p.x, -p.z)));
  if (L.atrium) shapeWithHole.holes.push(new Path(L.atrium.map((p) => new Vector2(p.x, -p.z))));
  const carpet = canvasTex(owned, 512, carpetDraw, 1 / 2.4);
  const floor = add(new Mesh(geo(new ShapeGeometry(shapeWithHole)), std({ map: carpet, roughness: 0.96, side: DoubleSide })));
  floor.rotation.x = -Math.PI / 2; floor.position.y = fy + 0.005;
  // ceiling: shape coordinates (x, z), rotated +90 degrees about X so its front face looks down
  const ceilShape = new Shape(L.outline.map((p) => new Vector2(p.x, p.z)));
  if (L.atrium) ceilShape.holes.push(new Path(L.atrium.map((p) => new Vector2(p.x, p.z))));
  // the ceiling faces down, so the sky (from above) cannot light it: a small emissive term stands in for bounce light
  const ceil = add(new Mesh(geo(new ShapeGeometry(ceilShape)), std({ color: WHITE, roughness: 0.9, emissive: '#8f887c', emissiveIntensity: 0.55 })));
  ceil.rotation.x = Math.PI / 2; ceil.position.y = cy;

  // ceiling light panels, one instanced draw
  const lightMat = basic({ color: new Color('#fff1d6') });
  const panels = add(new InstancedMesh(geo(new BoxGeometry(0.6, 0.03, 1.2)), lightMat, L.lights.length));
  const m4 = new Matrix4(), q = new Quaternion(), s1 = new Vector3(1, 1, 1);
  L.lights.forEach((p, i) => { m4.compose(new Vector3(p.x, cy - 0.02, p.z), q, s1); panels.setMatrixAt(i, m4); });
  panels.instanceMatrix.needsUpdate = true;

  // ---- core (solid, floor to ceiling) and the atrium balustrade ----
  const plaster = std({ color: PLASTER, roughness: 0.92, side: DoubleSide });
  for (const tri of L.core) add(new Mesh(geo(strip(tri, fy, cy, true)), plaster));

  // ---- curtain wall: window view from the cube capture, mullions at the real spacing ----
  const glassMat = new ShaderMaterial({
    uniforms: { uEnv: { value: env }, uCenter: { value: centre.clone() }, uTint: { value: new Color('#f4f7fa') } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform samplerCube uEnv; uniform vec3 uCenter; uniform vec3 uTint; varying vec3 vW;
      void main(){ vec3 d = normalize(vW - uCenter); vec3 c = textureCube(uEnv, d).rgb; gl_FragColor = vec4(c * uTint, 1.0); }`,
    side: DoubleSide,
  });
  owned.mats.push(glassMat);
  add(new Mesh(geo(strip(L.outline, fy, cy, true)), glassMat));
  // balustrade around the atrium void: low glass
  if (L.atrium) add(new Mesh(geo(strip(L.atrium, fy, fy + 1.1, true)), basic({ color: '#cfe0ea', transparent: true, opacity: 0.18, depthWrite: false })));

  // mullions along the outline at the real spacing (floor to ceiling), one instanced draw
  const sp = lib.mullionSpacing;
  const cen = centroid(L.outline);
  const mull: Matrix4[] = [];
  let acc = 0;
  for (let i = 0; i < L.outline.length; i++) {
    const a = L.outline[i], b = L.outline[(i + 1) % L.outline.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const tx = (b.x - a.x) / len, tz = (b.z - a.z) / len;
    let t = sp - acc;
    while (t <= len) {
      const x = a.x + tx * t, z = a.z + tz * t;
      let nx = -tz, nz = tx; // normal, flipped to point at the room centre
      if ((cen.x - x) * nx + (cen.z - z) * nz < 0) { nx = -nx; nz = -nz; }
      const yaw = Math.atan2(-tz, tx);
      q.setFromAxisAngle(new Vector3(0, 1, 0), yaw);
      mull.push(new Matrix4().compose(new Vector3(x + nx * 0.06, fy + ch / 2, z + nz * 0.06), q, s1));
      t += sp;
    }
    acc = (acc + len) % sp;
  }
  const mullMesh = add(new InstancedMesh(geo(new BoxGeometry(MULLION_W, ch, MULLION_DEPTH)), std({ color: FRAME, roughness: 0.5, metalness: 0.6 }), mull.length));
  mull.forEach((mm, i) => mullMesh.setMatrixAt(i, mm));
  mullMesh.instanceMatrix.needsUpdate = true;

  // exoskeleton columns just outside the glass (ESTIMATED from member sizes and count in curv_params)
  const cols = 22, colMats: Matrix4[] = [];
  const perim = perimeter(L.outline);
  for (let i = 0; i < cols; i++) {
    const p = pointAt(L.outline, (i + 0.5) * (perim / cols));
    const d = Math.hypot(p.x - cen.x, p.z - cen.z) || 1;
    const ox = p.x + ((p.x - cen.x) / d) * (0.58 + 0.5), oz = p.z + ((p.z - cen.z) / d) * (0.58 + 0.5);
    colMats.push(new Matrix4().compose(new Vector3(ox, fy + FLOOR_TO_FLOOR / 2, oz), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(p.x - cen.x, p.z - cen.z)), s1));
  }
  const colMesh = add(new InstancedMesh(geo(new BoxGeometry(1.0, FLOOR_TO_FLOOR, 1.05)), std({ color: WHITE, roughness: 0.45 }), cols));
  colMats.forEach((mm, i) => colMesh.setMatrixAt(i, mm));
  colMesh.instanceMatrix.needsUpdate = true;

  // ---- meeting rooms: glass partitions and hinged doors ----
  const partMat = basic({ color: '#bcd0dc', transparent: true, opacity: 0.22, depthWrite: false });
  const doorPivots: Group[] = [];
  for (const r of L.rooms) {
    const { cx, cz, hx, hz } = r.box;
    const zS = cz - hz;
    // partition with the door gap left open: two south pieces, then the east, north and west walls
    const gapL = r.door.hingeX, gapR = r.door.hingeX + r.door.width;
    add(new Mesh(geo(strip([{ x: cx - hx, z: zS }, { x: gapL, z: zS }], fy, cy, false)), partMat));
    add(new Mesh(geo(strip([{ x: gapR, z: zS }, { x: cx + hx, z: zS }], fy, cy, false)), partMat));
    add(new Mesh(geo(strip([{ x: cx + hx, z: zS }, { x: cx + hx, z: cz + hz }, { x: cx - hx, z: cz + hz }, { x: cx - hx, z: zS }], fy, cy, false)), partMat));
    const pivot = new Group();
    pivot.position.set(r.door.hingeX, fy, r.door.hingeZ);
    const leaf = new Mesh(geo(new BoxGeometry(r.door.width, ch, 0.04)), basic({ color: '#dfeaf0', transparent: true, opacity: 0.3, depthWrite: false }));
    leaf.position.set(r.door.width / 2, ch / 2, 0);
    pivot.add(leaf);
    group.add(pivot);
    doorPivots.push(pivot);
    // room table and chairs
    if (r === L.rooms[0] && L.table) {
      const t = L.table;
      add(new Mesh(geo(new BoxGeometry(2.4, 0.04, 1.1)), std({ map: canvasTex(owned, 256, woodDraw, 1), roughness: 0.55 })), group).position.set(t.cx, fy + 0.74, t.cz);
      const legG = merge([box(0.06, 0.72, 0.06, -1.05, 0.36, -0.4), box(0.06, 0.72, 0.06, 1.05, 0.36, -0.4), box(0.06, 0.72, 0.06, -1.05, 0.36, 0.4), box(0.06, 0.72, 0.06, 1.05, 0.36, 0.4)]);
      add(new Mesh(geo(legG), std({ color: '#3a3f46', roughness: 0.4, metalness: 0.7 })), group).position.set(t.cx, fy, t.cz);
    }
  }
  // ---- fit-out ----
  const deskTop = std({ map: canvasTex(owned, 256, woodDraw, 1), roughness: 0.5 });
  const metal = std({ color: '#3a3f46', roughness: 0.4, metalness: 0.7 });
  const chairMat = std({ color: FABRIC, roughness: 0.8 });
  const sofaMat = std({ map: canvasTex(owned, 256, fabricDraw, 2), roughness: 0.9 });
  const leafMat = std({ map: canvasTex(owned, 256, foliageDraw, 1), roughness: 0.8 });
  const potMat = std({ color: '#d9d4cb', roughness: 0.85 });
  const screenMat = std({ color: '#1b2026', roughness: 0.3, metalness: 0.2 });
  const counterMat = std({ color: '#ece9e3', roughness: 0.7 });

  const desks = L.deskClusters;
  const deskTopG = merge([box(1.6, 0.03, 0.8, 0, 0.74, 0)]);
  const legs = merge([box(0.05, 0.72, 0.7, -0.75, 0.36, 0), box(0.05, 0.72, 0.7, 0.75, 0.36, 0)]);
  const chairG = merge([box(0.5, 0.07, 0.5, 0, 0.46, 0.72), box(0.5, 0.5, 0.05, 0, 0.75, 0.94), box(0.06, 0.42, 0.06, 0, 0.23, 0.72)]);
  const monG = merge([box(0.6, 0.36, 0.02, 0, 0.98, -0.22), box(0.08, 0.14, 0.08, 0, 0.82, -0.22)]);
  const chairCount = desks.length + 6;
  const tops = add(new InstancedMesh(geo(deskTopG), deskTop, desks.length));
  const legI = add(new InstancedMesh(geo(legs), metal, desks.length));
  const mons = add(new InstancedMesh(geo(monG), screenMat, desks.length));
  const chairs = add(new InstancedMesh(geo(chairG), chairMat, chairCount));
  const pos = (b: Box, lx: number, ly: number, lz: number) => {
    const c = Math.cos(b.yaw ? Math.PI / 2 : 0), s = Math.sin(b.yaw ? Math.PI / 2 : 0);
    return new Vector3(b.cx + lx * c + lz * s, fy + ly, b.cz - lx * s + lz * c);
  };
  const yawQ = (b: Box) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), b.yaw ? Math.PI / 2 : 0);
  let ci = 0;
  desks.forEach((b, i) => {
    m4.compose(pos(b, 0, 0, -0.2), yawQ(b), s1); tops.setMatrixAt(i, m4);
    m4.compose(pos(b, 0, 0, -0.2), yawQ(b), s1); legI.setMatrixAt(i, m4);
    m4.compose(pos(b, 0, 0, -0.2), yawQ(b), s1); mons.setMatrixAt(i, m4);
    m4.compose(pos(b, 0, 0, 0), yawQ(b), s1); chairs.setMatrixAt(ci++, m4);
  });
  // room chairs (six around the table in the first room, zero-based)
  if (L.table) {
    for (let k = 0; k < 6; k++) {
      const side = k < 3 ? -1 : 1, x = -0.8 + (k % 3) * 0.8;
      const yaw = side < 0 ? Math.PI : 0; // chair backs face away from the table
      m4.compose(new Vector3(L.table.cx + x, fy, L.table.cz + side * 0.6), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw), s1);
      chairs.setMatrixAt(ci++, m4);
    }
  }
  tops.instanceMatrix.needsUpdate = legI.instanceMatrix.needsUpdate = mons.instanceMatrix.needsUpdate = chairs.instanceMatrix.needsUpdate = true;

  // sofas and planters
  const sofaG = merge([box(1.9, 0.4, 0.85, 0, 0.2, 0), box(1.9, 0.45, 0.2, 0, 0.62, -0.33), box(0.2, 0.6, 0.85, -0.85, 0.4, 0), box(0.2, 0.6, 0.85, 0.85, 0.4, 0)]);
  const sofas = add(new InstancedMesh(geo(sofaG), sofaMat, L.sofas.length));
  L.sofas.forEach((b, i) => { m4.compose(new Vector3(b.cx, fy, b.cz), yawQ(b), s1); sofas.setMatrixAt(i, m4); });
  sofas.instanceMatrix.needsUpdate = true;
  const pl = L.planters;
  const pots = add(new InstancedMesh(geo(new CylinderGeometry(0.28, 0.22, 0.5, 14)), potMat, pl.length));
  const leaves = add(new InstancedMesh(geo(new IcosahedronGeometry(0.4, 1)), leafMat, pl.length));
  pl.forEach((b, i) => { m4.compose(new Vector3(b.cx, fy + 0.25, b.cz), q.identity(), s1); pots.setMatrixAt(i, m4); m4.compose(new Vector3(b.cx, fy + 0.85, b.cz), q.identity(), s1); leaves.setMatrixAt(i, m4); });
  pots.instanceMatrix.needsUpdate = leaves.instanceMatrix.needsUpdate = true;

  // reception counter near the core, with a wood top
  if (L.counter) {
    const c = L.counter;
    add(new Mesh(geo(new BoxGeometry(c.hx * 2, 1.05, c.hz * 2)), counterMat)).position.set(c.cx, fy + 0.525, c.cz);
    add(new Mesh(geo(new BoxGeometry(c.hx * 2 + 0.06, 0.04, c.hz * 2 + 0.06)), deskTop)).position.set(c.cx, fy + 1.07, c.cz);
  }

  // contact shadows under furniture: one instanced draw of soft radial planes
  const shadowTex = canvasTex(owned, 128, contactDraw, 1, false);
  const shadowMat = new MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, color: '#000000', opacity: 0.9 });
  owned.mats.push(shadowMat);
  const footprints: Box[] = [...desks, ...L.sofas, ...L.planters, ...(L.counter ? [L.counter] : [])];
  const shadows = add(new InstancedMesh(geo(new PlaneGeometry(1, 1)), shadowMat, footprints.length));
  footprints.forEach((b, i) => {
    const w = b.hx * 2 * 1.25, d = b.hz * 2 * 1.25; // half sizes are already in world axes
    m4.compose(new Vector3(b.cx, fy + 0.012, b.cz), new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2), new Vector3(w, d, 1));
    shadows.setMatrixAt(i, m4);
  });
  shadows.instanceMatrix.needsUpdate = true;

  // warm light: a few point lights under the ceiling (no shadows)
  const lights: PointLight[] = [];
  const nl = lowQuality ? 2 : 4;
  for (let i = 0; i < nl && L.lights.length; i++) {
    const p = L.lights[Math.floor(((i + 0.5) * L.lights.length) / nl)];
    const pl2 = new PointLight('#ffd9a8', 0, 14, 1.6);
    pl2.position.set(p.x, cy - 0.3, p.z);
    group.add(pl2);
    lights.push(pl2);
  }
  return { group, owned, lights, ceilingMat: lightMat, doorPivots, glassMat, glassSet(e, c) { glassMat.uniforms.uEnv.value = e; glassMat.uniforms.uCenter.value.copy(c); } };
}

function centroid(p: Pt[]): Pt {
  let x = 0, z = 0;
  for (const q of p) { x += q.x; z += q.z; }
  return { x: x / p.length, z: z / p.length };
}
function perimeter(p: Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += Math.hypot(b.x - a.x, b.z - a.z); }
  return s;
}
function pointAt(p: Pt[], s0: number): Pt {
  let s = s0 % perimeter(p);
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (s <= len) return { x: a.x + ((b.x - a.x) * s) / len, z: a.z + ((b.z - a.z) * s) / len };
    s -= len;
  }
  return p[0];
}
