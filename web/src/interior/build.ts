/**
 * Three.js objects for one floor, built from layout.ts. Every object is generated in code; the only
 * textures are drawn on canvases. Furniture and finishes are ESTIMATED / illustrative, not from the project.
 * Draw-call plan: shell about 14, fit-out about 14, rest 1-2 each. Everything repeated is instanced.
 */
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  AdditiveBlending, LinearFilter, BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Euler, Float32BufferAttribute,
  NoColorSpace,
  Group, InstancedMesh, Matrix3, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  MeshStandardMaterialParameters, MeshBasicMaterialParameters, PlaneGeometry, Path, PointLight, Quaternion, Shape, ShapeGeometry, ShaderMaterial, SRGBColorSpace, Vector2, Vector3,
  type CubeTexture, type Texture, type Object3D, type BufferAttribute,
} from 'three';
import type { Layout, Box } from './layout';
import type { InteriorLib } from './lib';
import type { Pt, Seg } from './walk';
import { extractDoors, extractWalls } from './offices';

/** Every GPU object the room owns, so exit can dispose all of them. */
export interface Owned { geos: BufferGeometry[]; mats: (MeshStandardMaterial | MeshBasicMaterial | ShaderMaterial)[]; texs: Texture[] }
export interface RoomBuild {
  group: Group;
  owned: Owned;
  lights: PointLight[];
  ceilingMat: MeshBasicMaterial;
  /** Materials whose strength follows the time of day (see interior.ts lighting). */
  tod: { tile: MeshStandardMaterial; pool: MeshBasicMaterial; win: MeshBasicMaterial };
  doorPivots: Group[];
  glassMat: ShaderMaterial;
  glassSet(env: CubeTexture, center: Vector3): void;
  /** Per-pane glazing: tint and reflection per pane, the odd lowered blind. Its night uniform follows the daylight. */
  pane: ShaderMaterial;
  /** Sun patches on the floor, projected through the glass line (see paintSun). Repaints only when the sun has moved. */
  sun: { set(az: number, el: number, strength: number, color: Color): void };
}

const WOOD = '#b08a62', SOFA = '#5d7480';
const WHITE_C = new Color('#ffffff');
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
/** Grey roughness texture (read from the green channel, so it multiplies the material's roughness). Blotches, not a flat value. */
function roughDraw(base: number, amp: number, seed: number) {
  return (g: CanvasRenderingContext2D, s: number) => {
    const r = seeded(seed), b = Math.round(255 * base);
    g.fillStyle = `rgb(${b},${b},${b})`; g.fillRect(0, 0, s, s);
    for (let k = 0; k < 70; k++) {
      const x = r() * s, y = r() * s, rad = s * (0.04 + r() * 0.14);
      const v = Math.round(255 * Math.min(1, Math.max(0, base + (r() - 0.5) * 2 * amp)));
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(${v},${v},${v},0.6)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    speckle(g, s, r, s * 6, 0.2);
  };
}
function seeded(seed: number) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
/** Low-frequency blotches and fine speckle, so no two tiles read as a copy. */
function speckle(g: CanvasRenderingContext2D, s: number, r: () => number, n: number, alpha: number) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = r() > 0.5 ? `rgba(255,250,240,${alpha * r()})` : `rgba(20,18,14,${alpha * r()})`;
    g.fillRect(r() * s, r() * s, 1 + r() * 1.5, 1 + r() * 1.5);
  }
}
/** A 2.4 m square of 0.6 m carpet tiles, quarter-turned so neighbours differ, with fibre speckle and soft blotches. */
function carpetDraw(g: CanvasRenderingContext2D, s: number) {
  const r = seeded(3), t = s / 4;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = ((i + j) % 2 ? 110 : 114) + (r() - 0.5) * 4;
    g.fillStyle = `rgb(${v + 1},${v},${v - 2})`; g.fillRect(i * t, j * t, t, t);
  }
  for (let k = 0; k < 40; k++) {
    const x = r() * s, y = r() * s, rad = s * (0.04 + r() * 0.1);
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    const dark = r() > 0.5;
    gr.addColorStop(0, dark ? 'rgba(30,26,20,0.05)' : 'rgba(255,248,236,0.05)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  g.strokeStyle = 'rgba(40,36,30,0.10)'; g.lineWidth = 1;
  for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(i * t, 0); g.lineTo(i * t, s); g.moveTo(0, i * t); g.lineTo(s, i * t); g.stroke(); }
  speckle(g, s, r, s * 10, 0.22);
}
/** Fibre relief for the carpet normal map: fine grain with a few tufts. */
function carpetBump(g: CanvasRenderingContext2D, s: number) {
  const r = seeded(5);
  g.fillStyle = '#808080'; g.fillRect(0, 0, s, s);
  speckle(g, s, r, s * 40, 1);
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1;
  for (let i = 0; i < s * 2; i++) { const x = r() * s, y = r() * s; g.beginPath(); g.moveTo(x, y); g.lineTo(x + r() * 3 - 1.5, y + 2 + r() * 2); g.stroke(); }
}
/** A 1.2 m square of acoustic ceiling tiles: off-white board, a pinhole perforation and a hairline joint. */
function ceilingDraw(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = '#e9e7e1'; g.fillRect(0, 0, s, s);
  const r = seeded(11);
  speckle(g, s, r, s * 6, 0.12);
  const pitch = s / 60;
  g.fillStyle = 'rgba(92,88,80,0.55)';
  for (let y = pitch / 2; y < s; y += pitch) for (let x = pitch / 2 + (Math.round(y / pitch) % 2) * pitch / 2; x < s; x += pitch) {
    g.beginPath(); g.arc(x, y, s / 420, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = '#bdb9b0';
  for (const k of [0, s / 2]) { g.fillRect(k, 0, 2, s); g.fillRect(0, k, s, 2); }
}
/** Holes are low and the joints are grooves, for the ceiling normal map. */
function ceilingBump(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = '#d0d0d0'; g.fillRect(0, 0, s, s);
  const pitch = s / 60;
  g.fillStyle = '#202020';
  for (let y = pitch / 2; y < s; y += pitch) for (let x = pitch / 2 + (Math.round(y / pitch) % 2) * pitch / 2; x < s; x += pitch) {
    g.beginPath(); g.arc(x, y, s / 300, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = '#707070';
  for (const k of [0, s / 2]) { g.fillRect(k, 0, 3, s); g.fillRect(0, k, s, 3); }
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
/** Slat relief: each slat is a rounded ridge with a dark gap. */
function slatBump(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = '#000000'; g.fillRect(0, 0, s, s);
  const w = s / 12;
  for (let i = 0; i < 12; i++) {
    const gr = g.createLinearGradient(i * w, 0, (i + 0.78) * w, 0);
    gr.addColorStop(0, '#808080'); gr.addColorStop(0.5, '#ffffff'); gr.addColorStop(1, '#808080');
    g.fillStyle = gr; g.fillRect(i * w, 0, w * 0.78, s);
  }
}
/** Desk laminate and timber: long straight grain with figure, plus a few pores. */
function woodDraw(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = WOOD; g.fillRect(0, 0, s, s);
  const r = seeded(7);
  for (let i = 0; i < 90; i++) { g.strokeStyle = `rgba(90,55,28,${0.05 + r() * 0.12})`; g.lineWidth = 0.6 + r() * 1.6; const y = r() * s; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(s * 0.3, y + r() * 6 - 3, s * 0.6, y + r() * 6 - 3, s, y); g.stroke(); }
  for (let i = 0; i < s * 0.8; i++) { g.fillStyle = `rgba(70,40,20,${0.08 + r() * 0.1})`; g.fillRect(r() * s, r() * s, 2 + r() * 4, 0.8); }
}
/** Grain relief for the wood normal map: the same grain lines as light ridges. */
function woodBump(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = '#808080'; g.fillRect(0, 0, s, s);
  const r = seeded(7);
  for (let i = 0; i < 90; i++) { g.strokeStyle = `rgba(255,255,255,${0.1 + r() * 0.2})`; g.lineWidth = 0.6 + r() * 1.6; const y = r() * s; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(s * 0.3, y + r() * 6 - 3, s * 0.6, y + r() * 6 - 3, s, y); g.stroke(); }
}
/** A height map in red, turned into a tangent-space normal map by central differences. Runs once per room build. */
function normalFrom(owned: Owned, size: number, paint: (g: CanvasRenderingContext2D, s: number) => void, repeat: number, strength: number): CanvasTexture {
  const src = document.createElement('canvas');
  src.width = src.height = size;
  const sg = src.getContext('2d', { willReadFrequently: true })!;
  paint(sg, size);
  const d = sg.getImageData(0, 0, size, size).data;
  const out = document.createElement('canvas');
  out.width = out.height = size;
  const og = out.getContext('2d')!;
  const img = og.createImageData(size, size), o = img.data;
  const h = (x: number, y: number) => d[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (h(x + 1, y) - h(x - 1, y)) * strength, dy = (h(x, y + 1) - h(x, y - 1)) * strength;
    const il = 1 / Math.hypot(dx, dy, 1);
    const i4 = (y * size + x) * 4;
    o[i4] = (-dx * il * 0.5 + 0.5) * 255; o[i4 + 1] = (dy * il * 0.5 + 0.5) * 255; o[i4 + 2] = (il * 0.5 + 0.5) * 255; o[i4 + 3] = 255;
  }
  og.putImageData(img, 0, 0);
  const t = new CanvasTexture(out);
  t.wrapS = t.wrapT = 1000;
  t.repeat.set(repeat, repeat);
  t.colorSpace = NoColorSpace;
  t.anisotropy = 8;
  owned.texs.push(t);
  return t;
}
/** A plan-space canvas for the baked floor and ceiling maps. Colour comes from the draw calls; it is not sRGB-converted. */
function planTex(owned: Owned, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  owned.texs.push(t);
  return t;
}
function fabricDraw(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = SOFA; g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(0,0,0,0.06)';
  for (let x = 0; x < s; x += 3) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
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

/**
 * Baked plan maps for one floor, drawn over the outline's bounding box at up to 8 px per metre. They carry
 * what a real room gets from bounce light and occlusion, at no draw-call cost beyond four flat planes:
 * `ao` darkens the floor at walls, core, partitions and furniture; `wallAo` darkens the ceiling at walls;
 * `pool` is warm additive light under each fitting; `win` is cool additive falloff from the glass line.
 * The maps are clipped to the plate (outline minus atrium), so nothing shows over the void.
 */
function bakePlan(L: Layout, owned: Owned, ch: number, sp: number, lowQ: boolean) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of L.outline) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  const W = x1 - x0, H = z1 - z0;
  const sc = Math.min(8, 1024 / Math.max(W, H));
  const w = Math.ceil(W * sc), h = Math.ceil(H * sc);
  const X = (x: number) => (x - x0) * sc, Y = (z: number) => (z - z0) * sc;
  const poly = (g: CanvasRenderingContext2D, pts: Pt[]) => {
    g.beginPath(); g.moveTo(X(pts[0].x), Y(pts[0].z));
    for (let i = 1; i < pts.length; i++) g.lineTo(X(pts[i].x), Y(pts[i].z));
    g.closePath();
  };
  const clip = (g: CanvasRenderingContext2D) => {
    g.beginPath();
    const add = (pts: Pt[]) => { g.moveTo(X(pts[0].x), Y(pts[0].z)); for (let i = 1; i < pts.length; i++) g.lineTo(X(pts[i].x), Y(pts[i].z)); g.closePath(); };
    add(L.outline); if (L.atrium) add(L.atrium);
    g.clip('evenodd');
  };
  /** Strokes every wall on the plan at a width in metres (both sides of each line). */
  const walls = (g: CanvasRenderingContext2D, width: number) => {
    g.lineWidth = width * sc; g.lineJoin = 'round';
    poly(g, L.outline); g.stroke();
    if (L.atrium) { poly(g, L.atrium); g.stroke(); }
    for (const t of L.core) { poly(g, t); g.stroke(); }
    for (const r of L.rooms) {
      const { cx, cz, hx, hz } = r.box;
      poly(g, [{ x: cx - hx, z: cz - hz }, { x: cx + hx, z: cz - hz }, { x: cx + hx, z: cz + hz }, { x: cx - hx, z: cz + hz }]); g.stroke();
    }
  };
  const footprints = (g: CanvasRenderingContext2D, boxes: Box[], alpha: number) => {
    g.fillStyle = `rgba(0,0,0,${alpha})`;
    for (const b of boxes) g.fillRect(X(b.cx - b.hx), Y(b.cz - b.hz), b.hx * 2 * sc, b.hz * 2 * sc);
  };
  const furniture: Box[] = [...L.deskClusters, ...L.sofas, ...L.planters, ...(L.counter ? [L.counter] : [])];
  // contact occlusion: a soft pool under each chair, sofa and planter, and a lighter tint under the pod footprints
  const blob = (g: CanvasRenderingContext2D, x: number, z: number, r: number, a: number) => {
    const gr = g.createRadialGradient(X(x), Y(z), 0, X(x), Y(z), r * sc);
    gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(0.6, `rgba(0,0,0,${a * 0.45})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(X(x) - r * sc, Y(z) - r * sc, r * sc * 2, r * sc * 2);
  };
  const ao = planTex(owned, w, h, (g) => {
    g.save(); clip(g);
    g.fillStyle = 'rgba(0,0,0,0.05)'; g.fillRect(0, 0, w, h);
    g.filter = `blur(${0.45 * sc}px)`;
    g.strokeStyle = 'rgba(0,0,0,0.5)'; walls(g, 0.9);
    g.filter = `blur(${0.3 * sc}px)`;
    footprints(g, furniture, 0.2);
    g.filter = 'none';
    for (const d of L.deskClusters) for (const dx of [-0.79, 0.79]) for (const side of [-1, 1]) blob(g, d.cx + dx, d.cz + side * 1.07, 0.42, 0.42);
    for (const b of [...L.sofas, ...L.planters]) blob(g, b.cx, b.cz, b.hx + 0.25, 0.4);
    g.restore();
  });
  const wallAo = planTex(owned, w, h, (g) => {
    g.save(); clip(g);
    g.filter = `blur(${0.35 * sc}px)`;
    g.strokeStyle = 'rgba(0,0,0,0.55)'; walls(g, 0.6);
    g.restore();
  });
  const pool = planTex(owned, w, h, (g) => {
    g.save(); clip(g);
    for (const p of L.lights) {
      const r = 2.5 * sc, gr = g.createRadialGradient(X(p.x), Y(p.z), 0, X(p.x), Y(p.z), r);
      gr.addColorStop(0, 'rgba(255,255,255,0.85)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(X(p.x) - r, Y(p.z) - r, r * 2, r * 2);
    }
    g.restore();
  });
  const win = planTex(owned, w, h, (g) => {
    g.save(); clip(g);
    // strokes of growing width, so the light is strongest at the glass and falls off inward
    for (let k = 0; k < 8; k++) { g.strokeStyle = `rgba(255,255,255,${0.11 * (1 - k / 9)})`; g.filter = `blur(${0.6 * sc}px)`; g.lineWidth = (2 + k * 1.3) * sc; poly(g, L.outline); g.stroke(); }
    g.restore();
  });
  // ---- sun patches: the glass line projected along the sun, with the core and the mullions cut out ----
  // The sun is the tower's sun (az, el as tod.ts gives them). A floor point is lit when the ray towards the sun
  // leaves the room through the glass, between the sill and the ceiling plane: above the ceiling the ray meets
  // the tile, so the ceiling line is the head of the opening. Each glass edge facing the sun gives a parallelogram
  // on the floor; each core wall and each mullion gives a shadow quad, cut out with destination-out.
  const sunSc = Math.min(lowQ ? 10 : 14, (lowQ ? 640 : 1280) / Math.max(W, H));
  const sw = Math.max(2, Math.ceil(W * sunSc)), sh = Math.max(2, Math.ceil(H * sunSc));
  const sunC = document.createElement('canvas');
  sunC.width = sw; sunC.height = sh;
  const sg = sunC.getContext('2d')!;
  const sunTex = new CanvasTexture(sunC);
  sunTex.colorSpace = SRGBColorSpace;
  // no mipmaps: the map is repainted on sun changes, and generating a chain each time would stall the frame
  sunTex.generateMipmaps = false;
  sunTex.minFilter = LinearFilter;
  sunTex.anisotropy = 4;
  owned.texs.push(sunTex);
  const SX = (x: number) => (x - x0) * sunSc, SY = (z: number) => (z - z0) * sunSc;
  const quadS = (pts: Pt[]) => { sg.beginPath(); sg.moveTo(SX(pts[0].x), SY(pts[0].z)); for (let i = 1; i < pts.length; i++) sg.lineTo(SX(pts[i].x), SY(pts[i].z)); sg.closePath(); sg.fill(); };
  const oc = centroid(L.outline);
  const SILL = 0.09;                     // the glass starts just above the finished floor (see the plinth in buildRoom)
  const mull = mullionPts(L.outline, sp);
  let sunKey = '';
  const paintSun = (az: number, el: number, strength: number) => {
    sg.setTransform(1, 0, 0, 1, 0, 0);
    sg.globalCompositeOperation = 'source-over';
    sg.clearRect(0, 0, sw, sh);
    if (strength < 0.01 || el < 0.02) return;
    const t = Math.tan(el), sx = Math.sin(az), sz = -Math.cos(az); // horizontal unit vector towards the sun
    const d0 = SILL / t, d1 = ch / t;      // a floor point at distance D from the glass sees the sky between D*t = sill and ch
    sg.save();
    sg.beginPath();
    const addP = (pts: Pt[]) => { sg.moveTo(SX(pts[0].x), SY(pts[0].z)); for (let i = 1; i < pts.length; i++) sg.lineTo(SX(pts[i].x), SY(pts[i].z)); sg.closePath(); };
    addP(L.outline); if (L.atrium) addP(L.atrium);
    sg.clip('evenodd');
    sg.fillStyle = '#fff';
    const O = L.outline;
    for (let i = 0; i < O.length; i++) {
      const a = O[i], b = O[(i + 1) % O.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      let nx = (b.z - a.z) / len, nz = -(b.x - a.x) / len;
      if ((a.x + b.x - 2 * oc.x) * nx + (a.z + b.z - 2 * oc.z) * nz < 0) { nx = -nx; nz = -nz; }
      if (nx * sx + nz * sz <= 0.02) continue; // this face looks away from the sun
      quadS([{ x: a.x - sx * d0, z: a.z - sz * d0 }, { x: b.x - sx * d0, z: b.z - sz * d0 }, { x: b.x - sx * d1, z: b.z - sz * d1 }, { x: a.x - sx * d1, z: a.z - sz * d1 }]);
    }
    // cut-outs: core walls and mullions cast their shadow away from the sun
    sg.globalCompositeOperation = 'destination-out';
    const shade = (a: Pt, b: Pt) => {
      quadS([a, b, { x: b.x - sx * d1, z: b.z - sz * d1 }, { x: a.x - sx * d1, z: a.z - sz * d1 }]);
    };
    for (const tri of L.core) for (let i = 0; i < tri.length; i++) shade(tri[i], tri[(i + 1) % tri.length]);
    const hw = MULLION_W / 2;
    // The sun is 0.53 degrees wide, so a thin mullion's shadow dissolves after about its width / 0.0093 metres.
    // A hard full-length stripe reads as a wire on the floor at golden hour.
    const reach = Math.min(d1, MULLION_W * 108);
    for (const m of mull) {
      const fade = sg.createLinearGradient(SX(m.x), SY(m.z), SX(m.x - sx * reach), SY(m.z - sz * reach));
      fade.addColorStop(0, 'rgba(0,0,0,0.6)');
      fade.addColorStop(1, 'rgba(0,0,0,0)');
      sg.fillStyle = fade;
      const a = { x: m.x - m.tx * hw, z: m.z - m.tz * hw }, b = { x: m.x + m.tx * hw, z: m.z + m.tz * hw };
      quadS([{ x: a.x - sx * d0, z: a.z - sz * d0 }, { x: b.x - sx * d0, z: b.z - sz * d0 }, { x: b.x - sx * d1, z: b.z - sz * d1 }, { x: a.x - sx * d1, z: a.z - sz * d1 }]);
    }
    sg.restore();
  };
  paintSun(0, 0, 0);
  /** Repaints only when the sun has moved by a visible amount (about 0.1 degree) or its strength has changed. */
  const sunSet = (az: number, el: number, strength: number, color: Color, mat: MeshBasicMaterial) => {
    // a low sun is long and spread out, so it is dimmer per square metre; the colour is kept a little whiter than the sun
    const brightness = 0.3 + 0.12 * Math.min(1, (el * 180) / (Math.PI * 15));
    mat.color.copy(color).lerp(WHITE_C, 0.3).multiplyScalar(brightness * strength + 0.0001);
    const key = `${Math.round(az * 600)},${Math.round(el * 600)},${Math.round(strength * 40)}`;
    if (key === sunKey) return;
    sunKey = key;
    paintSun(az, el, strength);
    sunTex.needsUpdate = true;
  };
  return { ao, wallAo, pool, win, W, H, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, sun: sunTex, sunSet };
}

/** Mullion centres along the outline at the real spacing, with the unit tangent of the glass line there. */
function mullionPts(outline: Pt[], sp: number): { x: number; z: number; tx: number; tz: number }[] {
  const out: { x: number; z: number; tx: number; tz: number }[] = [];
  let acc = 0;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const tx = (b.x - a.x) / len, tz = (b.z - a.z) / len;
    let t = sp - acc;
    while (t <= len) { out.push({ x: a.x + tx * t, z: a.z + tz * t, tx, tz }); t += sp; }
    acc = (acc + len) % sp;
  }
  return out;
}

export function buildRoom(L: Layout, env: CubeTexture, centre: Vector3, lowQuality: boolean, lib: InteriorLib, preloaded?: Group): RoomBuild {
  const owned: Owned = { geos: [], mats: [], texs: [] };
  const group = new Group();
  const fy = lib.floorY(L.level), cy = lib.ceilingY(L.level), ch = lib.CLEAR_HEIGHT;
  const FLOOR_TO_FLOOR = lib.FLOOR_TO_FLOOR;
  const std = (o: MeshStandardMaterialParameters) => { const m = new MeshStandardMaterial(o); owned.mats.push(m); return m; };
  const basic = (o: MeshBasicMaterialParameters) => { const m = new MeshBasicMaterial(o); owned.mats.push(m); return m; };
  const geo = <T extends BufferGeometry>(g: T): T => { owned.geos.push(g); return g; };
  const add = <T extends Object3D>(m: T, parent: Object3D = group): T => { parent.add(m); return m; };

  const s1 = new Vector3(1, 1, 1), up = new Vector3(0, 1, 0);
  const cen = centroid(L.outline);
  const at = (x: number, y: number, z: number, yaw = 0, sc = s1) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(up, yaw), sc);
  /** One instanced draw from a list of matrices. */
  const inst = (g: BufferGeometry, m: MeshStandardMaterial | MeshBasicMaterial, list: Matrix4[], cols?: Color[]) => {
    const mesh = add(new InstancedMesh(geo(g), m, list.length));
    list.forEach((mm, i) => { mesh.setMatrixAt(i, mm); if (cols) mesh.setColorAt(i, cols[i]); });
    mesh.instanceMatrix.needsUpdate = true;
    if (cols && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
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
  const carpetN = normalFrom(owned, 256, carpetBump, 1 / 2.4, 0.9);
  // roughness varies by patch (worn and fresh carpet, dull and polished tiles) so no finish reads as one value
  const carpetR = canvasTex(owned, 256, roughDraw(0.93, 0.05, 61), 1 / 2.4, false);
  plate(L.outline, holes, fy + 0.005, false, std({ map: carpet, normalMap: carpetN, roughnessMap: carpetR, roughness: 1, side: DoubleSide }));
  const tiles = canvasTex(owned, 512, ceilingDraw, 1 / 1.2);
  const tileN = normalFrom(owned, 512, ceilingBump, 1 / 1.2, 2);
  const tileR = canvasTex(owned, 256, roughDraw(0.88, 0.04, 67), 1 / 1.2, false);
  // the ceiling faces down and nothing can light it from above: a warm emissive term stands in for the fittings' bounce
  const tileMat = std({ map: tiles, normalMap: tileN, roughnessMap: tileR, roughness: 1, emissive: '#fff1dc', emissiveMap: tiles, emissiveIntensity: 0.12 });
  plate(L.outline, holes, cy, true, tileMat);

  // baked plan maps: occlusion, light pools, window falloff and sun patches (see bakePlan)
  const bk = bakePlan(L, owned, ch, lib.mullionSpacing, lowQuality);
  const overlay = (map: CanvasTexture, o: MeshBasicMaterialParameters) => basic({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...o });
  const planeW = new PlaneGeometry(bk.W, bk.H).rotateX(-Math.PI / 2);
  add(new Mesh(geo(planeW), overlay(bk.ao, { color: '#ffffff' }))).position.set(bk.cx, fy + 0.012, bk.cz);
  const poolMat = overlay(bk.pool, { color: '#ffd29a', blending: AdditiveBlending, side: DoubleSide });
  const winMat = overlay(bk.win, { color: '#d9ebff', blending: AdditiveBlending, side: DoubleSide });
  add(new Mesh(geo(planeW.clone()), poolMat)).position.set(bk.cx, fy + 0.013, bk.cz);
  add(new Mesh(geo(planeW.clone()), winMat)).position.set(bk.cx, fy + 0.014, bk.cz);
  add(new Mesh(geo(planeW.clone()), overlay(bk.wallAo, { side: DoubleSide }))).position.set(bk.cx, cy - 0.006, bk.cz);
  const sunMat = overlay(bk.sun, { color: '#ffe2b0', blending: AdditiveBlending, side: DoubleSide });
  add(new Mesh(geo(planeW.clone()), sunMat)).position.set(bk.cx, fy + 0.015, bk.cz);
  const todMats = { tile: tileMat, pool: poolMat, win: winMat };

  // linear light fittings, flush with the ceiling, one instanced draw
  const lightMat = basic({ color: new Color('#fff3dc') });
  inst(new BoxGeometry(0.11, 0.02, 1.9), lightMat, L.lights.map((p) => at(p.x, cy - 0.008, p.z)));

  // ---- core: timber slat cladding, dark skirting and lift doors on the longest face of each block ----
  const slat = canvasTex(owned, 512, slatDraw, 1 / 1.2);
  const slatN = normalFrom(owned, 256, slatBump, 1 / 1.2, 2.5);
  const cladding = std({ map: slat, normalMap: slatN, roughness: 0.6, side: DoubleSide });
  const dark = std({ color: FRAME, roughness: 0.45, metalness: 0.55, side: DoubleSide });
  const steel = std({ color: '#b9bec2', roughness: 0.32, metalness: 0.85 });
  const doorsM: Matrix4[] = [], frames: Matrix4[] = [], signs: Matrix4[] = [];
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
    signs.push(at((a.x + b.x) / 2 + nx * 0.045, fy + 2.3, (a.z + b.z) / 2 + nz * 0.045, yaw));
    for (const k of [-1.5, 1.5]) {
      const x = (a.x + b.x) / 2 + tx * k + nx * 0.03, z = (a.z + b.z) / 2 + tz * k + nz * 0.03;
      frames.push(at(x, fy + 1.18, z, yaw));
      for (const h of [-0.29, 0.29]) doorsM.push(at(x + tx * h + nx * 0.03, fy + 1.12, z + tz * h + nz * 0.03, yaw));
    }
  }
  if (frames.length) {
    inst(new BoxGeometry(1.36, 2.36, 0.04), dark, frames);
    inst(new BoxGeometry(0.56, 2.22, 0.04), steel, doorsM);
    // neutral wayfinding placeholder: the level number only, no marks
    const signTex = planTex(owned, 512, 128, (g) => {
      g.fillStyle = '#1f252c'; g.fillRect(0, 0, 512, 128);
      g.fillStyle = '#eef1f5'; g.font = '500 56px system-ui, Helvetica, Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(`LEVEL ${L.level}`, 256, 66);
    });
    inst(new PlaneGeometry(0.62, 0.155), std({ map: signTex, roughness: 0.35 }), signs);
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
  // the glass line: each pane has its own tint, a Fresnel reflection of the warm interior, and now and then a lowered
  // blind. uv.x is the arc length along the outline, so a pane is one mullion bay (same spacing as the mullions).
  const pane = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: { uFy: { value: fy }, uCh: { value: ch }, uSp: { value: lib.mullionSpacing }, uSeed: { value: L.level * 0.37 + 1.3 }, uNight: { value: 0 } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uFy, uCh, uSp, uSeed, uNight; varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      float h1(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        float pane = floor(vUv.x / uSp);
        float r1 = h1(pane * 12.9898 + uSeed * 78.233), r2 = h1(pane * 39.346 + uSeed * 11.135), r3 = h1(pane * 5.17 + uSeed * 3.3);
        vec3 V = normalize(cameraPosition - vW);
        float f1 = 1.0 - abs(dot(vN, V)); float fres = f1 * f1; fres *= fres;
        // glass: cool grey-green tint that varies a little from pane to pane, darker after dark
        vec3 tint = mix(vec3(0.50, 0.58, 0.62), vec3(0.44, 0.52, 0.56), r1) * (1.0 - 0.45 * uNight);
        // reflection of the warm room behind the viewer, strongest at grazing angles
        vec3 refl = vec3(0.50, 0.42, 0.33) * (1.0 - 0.6 * uNight);
        vec3 col = mix(tint, refl, fres);
        float a = 0.10 + 0.24 * fres + 0.04 * r2;
        // a lowered blind on roughly one pane in five: warm off-white slats, a little lower in some panes than others
        float y = vUv.y - uFy;
        float top = uCh * (0.35 + 0.6 * r2);
        if (r3 > 0.8 && y > 0.05 && y < top) {
          float slat = 0.8 + 0.2 * smoothstep(-0.3, 0.6, sin(y * 251.0));
          gl_FragColor = vec4(vec3(0.74, 0.69, 0.60) * slat * (1.0 - 0.3 * uNight), 0.95);
          return;
        }
        gl_FragColor = vec4(col, a);
      }`,
  });
  owned.mats.push(pane);
  add(new Mesh(geo(strip(L.outline, fy, cy, true)), pane));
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

  // ---- ceiling services: sprinkler heads, supply diffusers, galvanised cable trays (one draw each) ----
  {
    const sprink: Matrix4[] = [], diff: Matrix4[] = [];
    for (const p of L.lights) {
      if (L.col.free(p.x + 1.4, p.z + 1.4, 0.4)) sprink.push(at(p.x + 1.4, cy - 0.035, p.z + 1.4));
      if (L.col.free(p.x + 1.4, p.z, 0.5)) diff.push(at(p.x + 1.4, cy - 0.006, p.z));
    }
    inst(new CylinderGeometry(0.03, 0.03, 0.07, 10), std({ color: '#f4f4f2', roughness: 0.4 }), sprink);
    inst(new BoxGeometry(0.6, 0.012, 0.6), std({ color: '#f4f4f2', roughness: 0.6 }), diff);
    inst(new BoxGeometry(3.2, 0.03, 0.2), std({ color: '#c3c9cf', roughness: 0.35, metalness: 0.75 }), L.deskClusters.map((b) => at(b.cx, cy - 0.3, b.cz)));
  }

  // ---- preloaded GLB or procedural furniture ----
  let doorPivots: Group[] = [];
  const preloadedWallSegs: Seg[] = [];

  if (preloaded) {
    // Use the Sketchfab GLB: add it to the room, extract doors and walls
    preloaded.position.set(0, fy, 0);
    group.add(preloaded);
    doorPivots = extractDoors(preloaded);
    preloadedWallSegs.push(...extractWalls(preloaded));
  } else {
    // ---- meeting rooms: glass partitions, hinged doors, timber floor, table and chairs ----
    const partMat = basic({ color: '#bcd0dc', transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide });
    const wood = canvasTex(owned, 256, woodDraw, 1);
    const woodN = normalFrom(owned, 256, woodBump, 1, 2);
    const woodM = std({ map: wood, normalMap: woodN, roughness: 0.42 });
    const floorWood = canvasTex(owned, 256, woodDraw, 1 / 1.4);
    const roomFloor = std({ map: floorWood, normalMap: woodN, roughness: 0.5 });
    const metal = std({ color: '#3a3f46', roughness: 0.35, metalness: 0.75 });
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
  const deskTopR = canvasTex(owned, 256, roughDraw(0.36, 0.12, 71), 1, false);
  const deskTop = std({ color: '#d9c3a1', map: wood, normalMap: woodN, roughnessMap: deskTopR, roughness: 1 });
  const whiteMetal = std({ color: '#d7d8d6', roughness: 0.4, metalness: 0.4 });
  // task chairs in a few muted shell colours (the instance colour multiplies a white base), so no two read as a copy
  const chairMat = std({ color: '#ffffff', roughness: 0.75 });
  const chairBackMat = std({ color: '#ffffff', roughness: 0.85, side: DoubleSide });
  const SHELLS = ['#2f3740', '#3d4a52', '#4a4f57', '#2b2f35', '#5a5148', '#364a4a'].map((c) => new Color(c));
  const chairCols: Color[] = [], deskCols: Color[] = [];
  const screenTex = canvasTex(owned, 256, screenDraw, 1);
  const screenMat = std({ color: '#000000', emissive: '#ffffff', emissiveMap: screenTex, emissiveIntensity: 0.7, roughness: 0.25 });
  const screenBack = std({ color: '#23282e', roughness: 0.35, metalness: 0.4 });
  const felt = std({ color: '#53707d', roughness: 0.95 });
  const tops: Matrix4[] = [], legs: Matrix4[] = [], screens: Matrix4[] = [], stands: Matrix4[] = [], chairs: Matrix4[] = [], dividers: Matrix4[] = [], keys: Matrix4[] = [];
  const rnd = seeded(L.level * 131 + 7);
  for (const b of L.deskClusters) {
    dividers.push(at(b.cx, fy + 0.95, b.cz));
    // each pod has its own slight tone, so the rows of identical desks do not repeat exactly
    const tone = 0.9 + rnd() * 0.12;
    deskCols.push(new Color(tone, tone * 0.99, tone * 0.97));
    for (const dx of [-0.79, 0.79]) for (const side of [-1, 1]) {
      const turn = side < 0 ? Math.PI : 0; // the sitter faces the divider
      const x = b.cx + dx;
      tops.push(at(x, fy + 0.74, b.cz + side * 0.4));
      legs.push(at(x, fy, b.cz + side * 0.4));
      // some monitors are on a different angle, and some seats are empty: people are not all at their desks
      screens.push(at(x + (rnd() - 0.5) * 0.12, fy + 1.07, b.cz + side * 0.15, turn + (rnd() - 0.5) * 0.35));
      stands.push(at(x, fy + 0.755, b.cz + side * 0.13));
      keys.push(at(x + (rnd() - 0.5) * 0.1, fy + 0.765, b.cz + side * 0.55));
      const seated = rnd() > 0.14;
      // a chair pulled out from the desk for some seats, pushed in for others
      const pull = rnd() < 0.3 ? 0.12 + rnd() * 0.22 : 0;
      if (seated) {
        chairs.push(at(x + (rnd() - 0.5) * 0.2, fy, b.cz + side * (0.98 + rnd() * 0.12 + pull), turn + (rnd() - 0.5) * 0.7));
        chairCols.push(SHELLS[Math.floor(rnd() * SHELLS.length)]);
      }
    }
  }
  if (L.table) for (let k = 0; k < 6; k++) {
    const side = k < 3 ? -1 : 1;
    chairs.push(at(L.table.cx - 0.8 + (k % 3) * 0.8, fy, L.table.cz + side * 0.78, side < 0 ? Math.PI : 0));
    chairCols.push(SHELLS[1]);
  }
  /** A cylinder part, placed. */
  const cyl = (rt: number, rb: number, h: number, x: number, y: number, z: number, seg = 14) => ({ g: new CylinderGeometry(rt, rb, h, seg), m: new Matrix4().makeTranslation(x, y, z) });
  // four tops per pod: each pod's colour repeats for its four desks
  inst(rbox(1.55, 0.03, 0.76), deskTop, tops, tops.map((_, i) => deskCols[Math.floor(i / 4)] ?? new Color(1, 1, 1)));
  inst(merge([box(0.05, 0.72, 0.6, -0.72, 0.36, 0), box(0.05, 0.72, 0.6, 0.72, 0.36, 0), box(1.44, 0.06, 0.04, 0, 0.66, 0)]), whiteMetal, legs);
  inst(rbox(3.14, 0.4, 0.04), felt, dividers);
  inst(rbox(0.62, 0.37, 0.025), screenBack, screens);
  inst(new PlaneGeometry(0.59, 0.34).translate(0, 0, 0.0135), screenMat, screens);
  inst(merge([box(0.05, 0.22, 0.04, 0, 0.11, 0), box(0.24, 0.015, 0.16, 0, 0.008, 0)]), screenBack, stands);
  inst(new BoxGeometry(0.42, 0.018, 0.15), std({ color: '#c9ccd0', roughness: 0.5 }), keys);
  // task chair: rounded seat and back, gas stem, five-foot base and arms; the back is on the +z side
  const base = [0, 1, 2, 3, 4].map((i) => ({ g: new BoxGeometry(0.3, 0.03, 0.045).translate(0.15, 0, 0), m: new Matrix4().makeRotationY((i * Math.PI * 2) / 5).setPosition(0, 0.06, 0) }));
  const chairBack = { g: new CylinderGeometry(0.34, 0.34, 0.52, 10, 1, true, -0.66, 1.32), m: new Matrix4().makeTranslation(0, 0.82, -0.1) };
  inst(merge([
    cyl(0.25, 0.23, 0.07, 0, 0.47, 0), cyl(0.03, 0.03, 0.38, 0, 0.26, 0, 8), ...base, box(0.05, 0.28, 0.04, 0, 0.6, 0.25),
    box(0.05, 0.03, 0.28, -0.27, 0.66, 0.02), box(0.05, 0.03, 0.28, 0.27, 0.66, 0.02), box(0.03, 0.18, 0.04, -0.27, 0.57, 0.08), box(0.03, 0.18, 0.04, 0.27, 0.57, 0.08),
  ]), chairMat, chairs, chairCols);
  inst(chairBack.g.applyMatrix4(chairBack.m), chairBackMat, chairs, chairCols);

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
  const blades = Array.from({ length: 190 }, () => {
    const a = leafRnd() * Math.PI * 2, h = leafRnd(), r = 0.06 + leafRnd() * 0.24 * (1 - h * 0.5);
    const g = new PlaneGeometry(0.075, 0.24);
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
  } // end of else (procedural furniture)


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
  return {
    group, owned, lights, ceilingMat: lightMat, tod: todMats, doorPivots, glassMat, pane,
    glassSet(e, c) { glassMat.uniforms.uEnv.value = e; glassMat.uniforms.uCenter.value.copy(c); },
    sun: { set: (az, el, s, c) => bk.sunSet(az, el, s, c, sunMat) },
  };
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
