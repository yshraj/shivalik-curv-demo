/**
 * Three.js objects for one floor, built from layout.ts. Every object is generated in code; the only
 * textures are drawn on canvases. Furniture and finishes are ESTIMATED / illustrative, not from the project.
 * Draw-call plan: shell about 14, fit-out about 14, rest 1-2 each. Everything repeated is instanced.
 */
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Euler, Float32BufferAttribute,
  Group, InstancedMesh, Matrix3, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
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

const WOOD = '#b08a62', SOFA = '#5d7480';
const FRAME = '#2a2d33', WHITE = '#ecebe6';
const MULLION_DEPTH = 0.14, MULLION_W = 0.06;
/** The window view hangs this far outside the glass line, beyond the exoskeleton columns. */
const VIEW_OFFSET = 2.4;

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
/** A 2.4 m square of 0.6 m carpet tiles, laid quarter-turned so neighbours differ in tone. */
function carpetDraw(g: CanvasRenderingContext2D, s: number) {
  const r = seeded(3), t = s / 4;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = ((i + j) % 2 ? 114 : 118) + (r() - 0.5) * 6;
    g.fillStyle = `rgb(${v + 4},${v},${v - 6})`; g.fillRect(i * t, j * t, t, t);
    g.strokeStyle = 'rgba(40,36,30,0.16)';
    for (let k = 2; k < t; k += 4) {
      g.beginPath();
      if ((i + j) % 2) { g.moveTo(i * t + k, j * t); g.lineTo(i * t + k, (j + 1) * t); }
      else { g.moveTo(i * t, j * t + k); g.lineTo((i + 1) * t, j * t + k); }
      g.stroke();
    }
  }
  for (let i = 0; i < s * 6; i++) { g.fillStyle = r() > 0.5 ? 'rgba(255,250,240,0.10)' : 'rgba(20,18,14,0.12)'; g.fillRect(r() * s, r() * s, 1.5, 1.5); }
}
/** A 1.2 m square of acoustic ceiling tiles (two by two). */
function ceilingDraw(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = '#e8e6e0'; g.fillRect(0, 0, s, s);
  const r = seeded(11);
  for (let i = 0; i < s * 8; i++) { g.fillStyle = 'rgba(90,86,78,0.12)'; g.fillRect(r() * s, r() * s, 1, 1); }
  g.fillStyle = '#b9b6ae';
  for (const k of [0, s / 2]) { g.fillRect(k, 0, 2, s); g.fillRect(0, k, s, 2); }
}
/** A 1.2 m wide run of vertical timber slats with shadow gaps, for the core walls. */
function slatDraw(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = '#2b2119'; g.fillRect(0, 0, s, s);
  const r = seeded(23), w = s / 12;
  for (let i = 0; i < 12; i++) {
    const v = 0.9 + r() * 0.2;
    g.fillStyle = `rgb(${168 * v},${128 * v},${88 * v})`; g.fillRect(i * w, 0, w * 0.78, s);
    g.strokeStyle = 'rgba(70,45,22,0.25)';
    for (let k = 0; k < 5; k++) { const x = i * w + r() * w * 0.75; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + r() * 3 - 1.5, s); g.stroke(); }
  }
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
  // a soft-edged plateau rather than a radial falloff: furniture sits on a dark footprint with a blurred rim
  g.filter = `blur(${s * 0.055}px)`;
  g.fillStyle = 'rgba(0,0,0,0.85)';
  const m = s * 0.2;
  g.beginPath(); g.roundRect(m, m, s - 2 * m, s - 2 * m, s * 0.08); g.fill();
  g.filter = 'none';
}
/** A screen with a few window panes and text rows. */
function screenDraw(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = '#101a26'; g.fillRect(0, 0, s, s);
  const r = seeded(29);
  g.fillStyle = '#d7e3ee'; g.fillRect(s * 0.08, s * 0.12, s * 0.5, s * 0.7);
  g.fillStyle = '#2f6da8'; g.fillRect(s * 0.62, s * 0.12, s * 0.3, s * 0.34);
  g.fillStyle = '#263a4d'; g.fillRect(s * 0.62, s * 0.5, s * 0.3, s * 0.32);
  g.fillStyle = '#7d93a8';
  for (let i = 0; i < 12; i++) g.fillRect(s * 0.12, s * (0.18 + i * 0.05), s * (0.15 + r() * 0.27), 2);
}

/** Quad strip along a closed or open polyline, from y0 to y1, as a non-indexed mesh. Winding is irrelevant (DoubleSide). */
function strip(pts: Pt[], y0: number, y1: number, closed: boolean): BufferGeometry {
  const pos: number[] = [], uv: number[] = [];
  const n = closed ? pts.length : pts.length - 1;
  let u = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const u1 = u + Math.hypot(b.x - a.x, b.z - a.z);
    uv.push(u, y0, u1, y0, u1, y1, u, y0, u1, y1, u, y1);
    u = u1;
    pos.push(a.x, y0, a.z, b.x, y0, b.z, b.x, y1, b.z, a.x, y0, a.z, b.x, y1, b.z, a.x, y1, a.z);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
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

/** A box with softened edges (one bevel segment), so furniture catches a highlight on every edge. */
const rbox = (w: number, h: number, d: number, r = 0.012) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
const box = (w: number, h: number, d: number, x: number, y: number, z: number): { g: BufferGeometry; m: Matrix4 } =>
  ({ g: rbox(w, h, d), m: new Matrix4().makeTranslation(x, y, z) });

export function buildRoom(L: Layout, env: CubeTexture, centre: Vector3, lowQuality: boolean, lib: InteriorLib): RoomBuild {
  const owned: Owned = { geos: [], mats: [], texs: [] };
  const group = new Group();
  const fy = lib.floorY(L.level), cy = lib.ceilingY(L.level), ch = lib.CLEAR_HEIGHT;
  const FLOOR_TO_FLOOR = lib.FLOOR_TO_FLOOR;
  const std = (o: MeshStandardMaterialParameters) => { const m = new MeshStandardMaterial(o); owned.mats.push(m); return m; };
  const basic = (o: MeshBasicMaterialParameters) => { const m = new MeshBasicMaterial(o); owned.mats.push(m); return m; };
  const geo = <T extends BufferGeometry>(g: T): T => { owned.geos.push(g); return g; };
  const add = <T extends Object3D>(m: T, parent: Object3D = group): T => { parent.add(m); return m; };

  const m4 = new Matrix4(), q = new Quaternion(), s1 = new Vector3(1, 1, 1), up = new Vector3(0, 1, 0);
  const cen = centroid(L.outline);
  const at = (x: number, y: number, z: number, yaw = 0, sc = s1) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(up, yaw), sc);
  /** One instanced draw from a list of matrices. */
  const inst = (g: BufferGeometry, m: MeshStandardMaterial | MeshBasicMaterial, list: Matrix4[]) => {
    const mesh = add(new InstancedMesh(geo(g), m, list.length));
    list.forEach((mm, i) => mesh.setMatrixAt(i, mm));
    mesh.instanceMatrix.needsUpdate = true;
    return mesh;
  };
  /** A flat polygon at height y; `down` turns its face to the floor below. */
  const plate = (pts: Pt[], holes: Pt[][], y: number, down: boolean, m: MeshStandardMaterial | MeshBasicMaterial) => {
    const sgn = down ? 1 : -1;
    const shape = new Shape(pts.map((p) => new Vector2(p.x, sgn * p.z)));
    for (const h of holes) shape.holes.push(new Path(h.map((p) => new Vector2(p.x, sgn * p.z))));
    const mesh = add(new Mesh(geo(new ShapeGeometry(shape)), m));
    mesh.rotation.x = down ? Math.PI / 2 : -Math.PI / 2;
    mesh.position.y = y;
    return mesh;
  };
  const grow = (pts: Pt[], d: number): Pt[] => {
    const c = centroid(pts);
    return pts.map((p) => { const r = Math.hypot(p.x - c.x, p.z - c.z) || 1; return { x: p.x + ((p.x - c.x) / r) * d, z: p.z + ((p.z - c.z) / r) * d }; });
  };

  // ---- floor and ceiling (one shape with the atrium as a hole) ----
  const holes = L.atrium ? [L.atrium] : [];
  const carpet = canvasTex(owned, 512, carpetDraw, 1 / 2.4);
  plate(L.outline, holes, fy + 0.005, false, std({ map: carpet, roughness: 0.95, side: DoubleSide }));
  const tiles = canvasTex(owned, 256, ceilingDraw, 1 / 1.2);
  // the ceiling faces down and nothing can light it from above: a small emissive term stands in for bounce light
  plate(L.outline, holes, cy, true, std({ map: tiles, roughness: 0.9, emissive: '#ffffff', emissiveMap: tiles, emissiveIntensity: 0.16 }));

  // linear light fittings, flush with the ceiling, one instanced draw
  const lightMat = basic({ color: new Color('#fff3dc') });
  inst(new BoxGeometry(0.11, 0.02, 1.9), lightMat, L.lights.map((p) => at(p.x, cy - 0.008, p.z)));

  // ---- core: timber slat cladding, dark skirting and lift doors on the longest face of each block ----
  const slat = canvasTex(owned, 512, slatDraw, 1 / 1.2);
  const cladding = std({ map: slat, roughness: 0.6, side: DoubleSide });
  const dark = std({ color: FRAME, roughness: 0.45, metalness: 0.55, side: DoubleSide });
  const steel = std({ color: '#b9bec2', roughness: 0.32, metalness: 0.85 });
  const doorsM: Matrix4[] = [], frames: Matrix4[] = [];
  for (const tri of L.core) {
    add(new Mesh(geo(strip(tri, fy, cy, true)), cladding));
    add(new Mesh(geo(strip(grow(tri, 0.02), fy, fy + 0.1, true)), dark));
    let a = tri[0], b = tri[1], best = 0;
    tri.forEach((p, i) => { const n = tri[(i + 1) % tri.length]; const d = Math.hypot(n.x - p.x, n.z - p.z); if (d > best) { best = d; a = p; b = n; } });
    if (best < 5) continue;
    const c = centroid(tri), tx = (b.x - a.x) / best, tz = (b.z - a.z) / best;
    let nx = -tz, nz = tx;
    if ((a.x - c.x) * nx + (a.z - c.z) * nz < 0) { nx = -nx; nz = -nz; }
    const yaw = Math.atan2(nx, nz);
    for (const k of [-1.5, 1.5]) {
      const x = (a.x + b.x) / 2 + tx * k + nx * 0.03, z = (a.z + b.z) / 2 + tz * k + nz * 0.03;
      frames.push(at(x, fy + 1.18, z, yaw));
      for (const h of [-0.29, 0.29]) doorsM.push(at(x + tx * h + nx * 0.03, fy + 1.12, z + tz * h + nz * 0.03, yaw));
    }
  }
  if (frames.length) {
    inst(new BoxGeometry(1.36, 2.36, 0.04), dark, frames);
    inst(new BoxGeometry(0.56, 2.22, 0.04), steel, doorsM);
  }

  // ---- curtain wall: view surface beyond the columns, a faint pane and frames on the glass line ----
  const glassMat = new ShaderMaterial({
    uniforms: { uEnv: { value: env }, uCenter: { value: centre.clone() }, uTint: { value: new Color(1.12, 1.14, 1.18) } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    // sample the city along the eye ray; rays that fall to the ground are traced to it, so near ground moves correctly
    fragmentShader: `uniform samplerCube uEnv; uniform vec3 uCenter; uniform vec3 uTint; varying vec3 vW;
      void main(){ vec3 d = normalize(vW - cameraPosition);
        if (d.y < -0.02) d = normalize(cameraPosition + d * (cameraPosition.y / -d.y) - uCenter);
        gl_FragColor = vec4(textureCube(uEnv, d).rgb * uTint, 1.0); }`,
    side: DoubleSide,
  });
  owned.mats.push(glassMat);
  add(new Mesh(geo(strip(grow(L.outline, VIEW_OFFSET), fy - 6, cy + 4, true)), glassMat));
  add(new Mesh(geo(strip(L.outline, fy, cy, true)), basic({ color: '#cfe4f2', transparent: true, opacity: 0.05, depthWrite: false, side: DoubleSide })));
  add(new Mesh(geo(strip(L.outline, fy, fy + 0.09, true)), dark));
  add(new Mesh(geo(strip(L.outline, cy - 0.12, cy, true)), dark));

  // mullions along the outline at the real spacing (floor to ceiling), one instanced draw
  const sp = lib.mullionSpacing;
  const mull: Matrix4[] = [];
  let acc = 0;
  for (let i = 0; i < L.outline.length; i++) {
    const a = L.outline[i], b = L.outline[(i + 1) % L.outline.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const tx = (b.x - a.x) / len, tz = (b.z - a.z) / len;
    let t = sp - acc;
    while (t <= len) {
      mull.push(at(a.x + tx * t, fy + ch / 2, a.z + tz * t, Math.atan2(-tz, tx)));
      t += sp;
    }
    acc = (acc + len) % sp;
  }
  inst(new BoxGeometry(MULLION_W, ch, MULLION_DEPTH), dark, mull);

  // exoskeleton columns just outside the glass (ESTIMATED from member sizes and count in curv_params)
  const cols = 22, colMats: Matrix4[] = [];
  const perim = perimeter(L.outline);
  for (let i = 0; i < cols; i++) {
    const p = pointAt(L.outline, (i + 0.5) * (perim / cols));
    const d = Math.hypot(p.x - cen.x, p.z - cen.z) || 1;
    colMats.push(at(p.x + ((p.x - cen.x) / d) * 1.08, fy + FLOOR_TO_FLOOR / 2, p.z + ((p.z - cen.z) / d) * 1.08, Math.atan2(p.x - cen.x, p.z - cen.z)));
  }
  inst(new BoxGeometry(0.7, FLOOR_TO_FLOOR + 1.5, 0.8), std({ color: WHITE, roughness: 0.5 }), colMats);

  // ---- atrium: guard rail on this floor and the floors seen above and below through the void ----
  if (L.atrium) {
    const rim = L.atrium;
    const far = grow(rim, 4.2);
    const span = lowQuality ? 2 : 4;
    let lo = L.level, hi = L.level;
    while (lo > L.level - span && lib.hasAtrium(lo - 1)) lo--;
    while (hi < Math.min(L.level + span, lib.topLevel)) hi++;
    const slabEdge = std({ color: '#dedbd3', roughness: 0.55, side: DoubleSide });
    const back = std({ color: '#b9a48a', roughness: 0.8, side: DoubleSide, emissive: '#c8a06a', emissiveIntensity: 0.1 });
    const floorFar = std({ color: '#8d8478', map: carpet, roughness: 0.95 });
    const soffit = std({ color: WHITE, roughness: 0.9, side: DoubleSide, emissive: '#ffffff', emissiveIntensity: 0.05 });
    const led = basic({ color: new Color('#ffdcae').multiplyScalar(1.6), side: DoubleSide });
    const railGlass = basic({ color: '#cfe4f2', transparent: true, opacity: 0.14, depthWrite: false, side: DoubleSide });
    for (let k = lo; k <= hi + 1; k++) {
      const top = lib.floorY(k), under = k - 1 >= lo ? lib.ceilingY(k - 1) : top - 0.4;
      add(new Mesh(geo(strip(rim, under, top + 0.02, true)), slabEdge));
      add(new Mesh(geo(strip(grow(rim, -0.02), under + 0.05, under + 0.09, true)), led));
    }
    for (let k = lo; k <= hi; k++) {
      const y = lib.floorY(k), yc = lib.ceilingY(k);
      add(new Mesh(geo(strip(rim, y, y + 1.1, true)), railGlass));
      add(new Mesh(geo(strip(rim, y + 1.08, y + 1.13, true)), dark));
      if (k === L.level) continue; // this floor is the real room
      plate(far, [rim], y, false, floorFar);
      plate(far, [rim], yc, true, soffit);
      add(new Mesh(geo(strip(far, y, yc, true)), back));
    }
    // the shaft ends in a lit floor below and a roof light above
    plate(rim, [], lib.floorY(lo) - 0.01, false, floorFar);
    plate(rim, [], lib.floorY(hi + 1), true, basic({ color: new Color('#e8f1ff').multiplyScalar(1.3), side: DoubleSide }));
  }

  // ---- meeting rooms: glass partitions, hinged doors, timber floor, table and chairs ----
  const partMat = basic({ color: '#bcd0dc', transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide });
  const wood = canvasTex(owned, 256, woodDraw, 1);
  const woodM = std({ map: wood, roughness: 0.45 });
  const floorWood = canvasTex(owned, 256, woodDraw, 1 / 1.4);
  const roomFloor = std({ map: floorWood, roughness: 0.5 });
  const metal = std({ color: '#3a3f46', roughness: 0.35, metalness: 0.75 });
  const doorPivots: Group[] = [];
  for (const r of L.rooms) {
    const { cx, cz, hx, hz } = r.box;
    const zS = cz - hz;
    // partition with the door gap left open: two south pieces, then the east, north and west walls
    const gapL = r.door.hingeX, gapR = r.door.hingeX + r.door.width;
    const runs: Pt[][] = [
      [{ x: cx - hx, z: zS }, { x: gapL, z: zS }],
      [{ x: gapR, z: zS }, { x: cx + hx, z: zS }],
      [{ x: cx + hx, z: zS }, { x: cx + hx, z: cz + hz }, { x: cx - hx, z: cz + hz }, { x: cx - hx, z: zS }],
    ];
    for (const run of runs) {
      add(new Mesh(geo(strip(run, fy, cy, false)), partMat));
      add(new Mesh(geo(strip(run, fy, fy + 0.07, false)), dark));
      add(new Mesh(geo(strip(run, cy - 0.07, cy, false)), dark));
    }
    const posts: Matrix4[] = [at(gapL, fy + ch / 2, zS), at(gapR, fy + ch / 2, zS), at(cx - hx, fy + ch / 2, zS), at(cx + hx, fy + ch / 2, zS), at(cx - hx, fy + ch / 2, cz + hz), at(cx + hx, fy + ch / 2, cz + hz)];
    inst(new BoxGeometry(0.05, ch, 0.05), dark, posts);
    plate([{ x: cx - hx, z: zS }, { x: cx + hx, z: zS }, { x: cx + hx, z: cz + hz }, { x: cx - hx, z: cz + hz }], [], fy + 0.009, false, roomFloor);
    const pivot = new Group();
    pivot.position.set(r.door.hingeX, fy, r.door.hingeZ);
    const leaf = new Mesh(geo(new BoxGeometry(r.door.width, ch, 0.04)), basic({ color: '#dfeaf0', transparent: true, opacity: 0.24, depthWrite: false }));
    leaf.position.set(r.door.width / 2, ch / 2, 0);
    pivot.add(leaf);
    const handle = new Mesh(geo(new BoxGeometry(0.03, 0.5, 0.1)), steel);
    handle.position.set(r.door.width - 0.08, 1.05, 0);
    pivot.add(handle);
    group.add(pivot);
    doorPivots.push(pivot);
    if (r === L.rooms[0] && L.table) {
      const t = L.table;
      add(new Mesh(geo(rbox(2.4, 0.04, 1.1)), woodM)).position.set(t.cx, fy + 0.74, t.cz);
      const legG = merge([box(0.06, 0.72, 0.6, -0.9, 0.36, 0), box(0.06, 0.72, 0.6, 0.9, 0.36, 0)]);
      add(new Mesh(geo(legG), metal)).position.set(t.cx, fy, t.cz);
      // a wall screen on the north partition
      add(new Mesh(geo(new BoxGeometry(1.7, 0.96, 0.05)), dark)).position.set(cx, fy + 1.45, cz + hz - 0.05);
    }
  }

  // ---- work floor: bench pods of four desks, task chairs, screens ----
  const deskTop = std({ color: '#d9c3a1', map: wood, roughness: 0.45 });
  const whiteMetal = std({ color: '#d7d8d6', roughness: 0.4, metalness: 0.4 });
  const chairMat = std({ color: '#2f3740', roughness: 0.75 });
  const screenTex = canvasTex(owned, 256, screenDraw, 1);
  const screenMat = std({ color: '#000000', emissive: '#ffffff', emissiveMap: screenTex, emissiveIntensity: 0.7, roughness: 0.25 });
  const screenBack = std({ color: '#23282e', roughness: 0.35, metalness: 0.4 });
  const felt = std({ color: '#53707d', roughness: 0.95 });
  const tops: Matrix4[] = [], legs: Matrix4[] = [], screens: Matrix4[] = [], stands: Matrix4[] = [], chairs: Matrix4[] = [], dividers: Matrix4[] = [], keys: Matrix4[] = [];
  const rnd = seeded(L.level * 131 + 7);
  for (const b of L.deskClusters) {
    dividers.push(at(b.cx, fy + 0.95, b.cz));
    for (const dx of [-0.79, 0.79]) for (const side of [-1, 1]) {
      const turn = side < 0 ? Math.PI : 0; // the sitter faces the divider
      const x = b.cx + dx;
      tops.push(at(x, fy + 0.74, b.cz + side * 0.4));
      legs.push(at(x, fy, b.cz + side * 0.4));
      screens.push(at(x + (rnd() - 0.5) * 0.12, fy + 1.07, b.cz + side * 0.15, turn + Math.PI));
      stands.push(at(x, fy + 0.755, b.cz + side * 0.13));
      keys.push(at(x + (rnd() - 0.5) * 0.1, fy + 0.765, b.cz + side * 0.55));
      chairs.push(at(x + (rnd() - 0.5) * 0.2, fy, b.cz + side * (0.98 + rnd() * 0.18), turn + (rnd() - 0.5) * 0.7));
    }
  }
  if (L.table) for (let k = 0; k < 6; k++) {
    const side = k < 3 ? -1 : 1;
    chairs.push(at(L.table.cx - 0.8 + (k % 3) * 0.8, fy, L.table.cz + side * 0.78, side < 0 ? Math.PI : 0));
  }
  /** A cylinder part, placed. */
  const cyl = (rt: number, rb: number, h: number, x: number, y: number, z: number, seg = 14) => ({ g: new CylinderGeometry(rt, rb, h, seg), m: new Matrix4().makeTranslation(x, y, z) });
  inst(rbox(1.55, 0.03, 0.76), deskTop, tops);
  inst(merge([box(0.05, 0.72, 0.6, -0.72, 0.36, 0), box(0.05, 0.72, 0.6, 0.72, 0.36, 0), box(1.44, 0.06, 0.04, 0, 0.66, 0)]), whiteMetal, legs);
  inst(rbox(3.14, 0.4, 0.04), felt, dividers);
  inst(rbox(0.62, 0.37, 0.025), screenBack, screens);
  inst(new PlaneGeometry(0.59, 0.34).translate(0, 0, 0.0135), screenMat, screens);
  inst(merge([box(0.05, 0.22, 0.04, 0, 0.11, 0), box(0.24, 0.015, 0.16, 0, 0.008, 0)]), screenBack, stands);
  inst(new BoxGeometry(0.42, 0.02, 0.15), screenBack, keys);
  // task chair: rounded seat and back, gas stem, five-foot base and arms; the back is on the +z side
  const base = [0, 1, 2, 3, 4].map((i) => ({ g: new BoxGeometry(0.3, 0.03, 0.045).translate(0.15, 0, 0), m: new Matrix4().makeRotationY((i * Math.PI * 2) / 5).setPosition(0, 0.06, 0) }));
  const chairBack = { g: new CylinderGeometry(0.34, 0.34, 0.52, 10, 1, true, -0.66, 1.32), m: new Matrix4().makeTranslation(0, 0.82, -0.1) };
  inst(merge([
    cyl(0.25, 0.23, 0.07, 0, 0.47, 0), cyl(0.03, 0.03, 0.38, 0, 0.26, 0, 8), ...base, box(0.05, 0.28, 0.04, 0, 0.6, 0.25),
    box(0.05, 0.03, 0.28, -0.27, 0.66, 0.02), box(0.05, 0.03, 0.28, 0.27, 0.66, 0.02), box(0.03, 0.18, 0.04, -0.27, 0.57, 0.08), box(0.03, 0.18, 0.04, 0.27, 0.57, 0.08),
  ]), chairMat, chairs);
  inst(chairBack.g.applyMatrix4(chairBack.m), std({ color: '#3b4651', roughness: 0.85, side: DoubleSide }), chairs);

  // ---- lounge: sofas on rugs, planters, reception counter ----
  const sofaMat = std({ map: canvasTex(owned, 256, fabricDraw, 2), roughness: 0.92 });
  const rug = std({ color: '#c9b79c', roughness: 0.98 });
  const yawOf = (b: Box) => (b.yaw ? Math.PI / 2 : 0);
  if (L.sofas.length) {
    inst(new PlaneGeometry(2.6, 1.7).rotateX(-Math.PI / 2), rug, L.sofas.map((b) => at(b.cx, fy + 0.01, b.cz, yawOf(b))));
    inst(merge([
      box(1.86, 0.2, 0.82, 0, 0.24, 0), box(0.72, 0.14, 0.62, -0.37, 0.41, 0.07), box(0.72, 0.14, 0.62, 0.37, 0.41, 0.07),
      box(1.5, 0.42, 0.18, 0, 0.66, -0.31), box(0.18, 0.46, 0.82, -0.84, 0.39, 0), box(0.18, 0.46, 0.82, 0.84, 0.39, 0),
      cyl(0.025, 0.025, 0.14, -0.85, 0.07, 0.34, 8), cyl(0.025, 0.025, 0.14, 0.85, 0.07, 0.34, 8), cyl(0.025, 0.025, 0.14, -0.85, 0.07, -0.34, 8), cyl(0.025, 0.025, 0.14, 0.85, 0.07, -0.34, 8),
    ]), sofaMat, L.sofas.map((b) => at(b.cx, fy, b.cz, yawOf(b))));
  }
  // plants: a tapered pot and a crown of separate leaf blades
  const leafRnd = seeded(41);
  const blades = Array.from({ length: 110 }, () => {
    const a = leafRnd() * Math.PI * 2, h = leafRnd(), r = 0.06 + leafRnd() * 0.24 * (1 - h * 0.5);
    const g = new PlaneGeometry(0.09, 0.22);
    const m = new Matrix4().compose(new Vector3(Math.cos(a) * r, 0.62 + h * 0.75, Math.sin(a) * r), new Quaternion().setFromEuler(new Euler(-0.5 - leafRnd() * 0.9, -a + Math.PI / 2, (leafRnd() - 0.5) * 1.2, 'YXZ')), s1);
    return { g, m };
  });
  const plants = L.planters.map((b, i) => at(b.cx, fy, b.cz, i * 1.7, new Vector3(1, 0.9 + leafRnd() * 0.35, 1)));
  inst(merge([cyl(0.26, 0.19, 0.55, 0, 0.275, 0, 20)]), std({ color: '#d8d2c6', roughness: 0.7 }), plants);
  inst(merge(blades), std({ color: '#47703a', roughness: 0.65, side: DoubleSide }), plants);
  if (L.counter) {
    const c = L.counter;
    add(new Mesh(geo(rbox(c.hx * 2, 1.02, c.hz * 2)), std({ map: slat, roughness: 0.6 }))).position.set(c.cx, fy + 0.53, c.cz);
    add(new Mesh(geo(rbox(c.hx * 2 + 0.08, 0.05, c.hz * 2 + 0.08)), std({ color: '#e9e7e2', roughness: 0.25 }))).position.set(c.cx, fy + 1.07, c.cz);
  }

  // contact shadows under furniture and columns: one instanced draw of soft radial planes
  const shadowTex = canvasTex(owned, 128, contactDraw, 1, false);
  const shadowMat = new MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, color: '#000000', opacity: 0.8 });
  owned.mats.push(shadowMat);
  const footprints: Box[] = [...L.deskClusters, ...L.sofas, ...L.planters, ...(L.counter ? [L.counter] : [])];
  const flat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
  inst(new PlaneGeometry(1, 1), shadowMat, footprints.map((b) => m4.clone().compose(new Vector3(b.cx, fy + 0.014, b.cz), flat, new Vector3(b.hx * 2 * 1.42, b.hz * 2 * 1.42, 1))));
  inst(new PlaneGeometry(0.75, 0.75), shadowMat, chairs.map((mm) => { const p = new Vector3().setFromMatrixPosition(mm); return m4.clone().compose(p.setY(fy + 0.018), flat, s1); }));
  void q;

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
