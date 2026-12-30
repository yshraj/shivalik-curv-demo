import {
  CanvasTexture, Group, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, PlaneGeometry,
  RepeatWrapping, SRGBColorSpace, Texture,
} from 'three';
import { AREAS, DROPOFF, FOOTPRINTS, NODES, PLOT, RAMP, ROADS, isSurfaced, offsetPolyline } from './site/network';
import { scrubField } from './groundcover';
import { fx } from './fx';
import { getTextureManager } from './textures';
import { detectQuality } from './config';

/** `?fx=ground`: near-field soil grain, gravel speckle and grass tone, under about 85 m (GR1). */
const FX_GROUND = fx('ground');
const FX_SCRUB = fx('scrub');
const FX_PBR = fx('pbr');
/**
 * `?fx=wear`: road and paving wear. Ground side: sand drifting along kerbs, oil and dirt round junctions,
 * paving joints on the tower forecourt, and macro soil variation in the shader. Every addition is gated,
 * so `?fx=-wear` returns the previous ground pixel for pixel.
 */
const FX_WEAR = fx('wear');

/**
 * Real site geometry flag: set via ?site=legacy URL param to use the old procedural grid.
 * Default is real OSM-based geometry.
 */
export const useLegacyGrid = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('site') === 'legacy';

/**
 * Illustrative road grid in tower-centred metres (GIFT City is a planned grid city, but this layout is NOT
 * surveyed). Tower block spans x[-97,97], z[-82,82]. Road width 36 m: 3 m half median, 10 m carriageways, 5 m walks.
 * @deprecated Use real site geometry instead (default). This is kept for ?site=legacy comparison.
 */
export const GRID = { px: 230, pz: 200, half: 18, ox: -115, oz: -100 };
export const roadX = (i: number) => GRID.ox + GRID.px * i;
export const roadZ = (i: number) => GRID.oz + GRID.pz * i;

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const hash2 = (a: number, b: number) => rng(Math.imul(a + 1000, 73856093) ^ Math.imul(b + 1000, 19349663))();

export type BlockKind = 'plaza' | 'park' | 'low' | 'high';
export function blockKind(j: number, k: number): BlockKind {
  if (j === 0 && k === 0) return 'plaza';
  const r = hash2(j, k);
  if (r < 0.2) return 'park';
  if (r < 0.32) return 'low';
  return 'high';
}
export const blockRect = (j: number, k: number) => ({
  x0: roadX(j) + GRID.half, x1: roadX(j + 1) - GRID.half,
  z0: roadZ(k) + GRID.half, z1: roadZ(k + 1) - GRID.half,
});

/** Plaza lawn panels [x0, x1, z0, z1] (tower-centred metres); props.ts edges them with hedge and flower beds. */
export const PLAZA_PANELS: [number, number, number, number][] = [[26, 44, -20, 20], [26, 44, 24, 50], [26, 44, -50, -24]];

/** Loop road round the tower plot, tower-centred metres: west semicircle radius r, east side at x = xe, carriageway w. */
export const SITE_LOOP = { r: 62, xe: 64, rc: 12, w: 10 };

/**
 * Ground for the real site. Painted from the same network as the 3D roads (site/network.ts):
 * roads themselves are 3D meshes (roads.ts), so the canvas only carries what sits under and
 * between them: land cover polygons, verges, the tower plot, building aprons and soil.
 */
type Layer = 'far' | 'mid' | 'near';

const LAND: Record<string, string> = {
  grass: '#6f8a4a', park: '#66843f', pitch: '#5f8a42', construction: '#a08d70',
  commercial: '#9d998c', retail: '#9d998c', residential: '#8f8f7c', parking: '#6b6b6a',
  swimming_pool: '#5b9bb8', water: '#4f7f97',
};

/** Soil and dry-scrub tone from the planting's clump field, painted at 384 px with clump speckle and smoothed up to the layer. */
function paintScrubField(c: CanvasRenderingContext2D, size: number, xmin: number, zmin: number, ext: number) {
  const N = 384;
  const off = document.createElement('canvas');
  off.width = off.height = N;
  const oc = off.getContext('2d')!;
  const img = oc.createImageData(N, N);
  const bare = [172, 154, 118], scrub = [118, 110, 72];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = xmin + ((i + 0.5) / N) * ext, z = zmin + ((j + 0.5) / N) * ext;
    const field = Math.min(1, Math.max(0, (scrubField(x, z) - 0.42) / 0.22));
    // break the smooth field into bushes and bare gaps, or it reads as cloud shadow from the air
    const h = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
    const t = field * (h - Math.floor(h) < 0.2 + 0.45 * field ? 1 : 0.3);
    const k = (j * N + i) * 4;
    for (let q = 0; q < 3; q++) img.data[k + q] = bare[q] + (scrub[q] - bare[q]) * t;
    img.data[k + 3] = 255 * (0.45 + 0.35 * t);
  }
  oc.putImageData(img, 0, 0);
  c.save();
  c.imageSmoothingEnabled = true;
  c.drawImage(off, 0, 0, size, size);
  c.restore();
}

function paintRealMap(c: CanvasRenderingContext2D, size: number, cx: number, cz: number, ext: number, layer: Layer) {
  const xmin = cx - ext / 2, zmin = cz - ext / 2;
  const X = (x: number) => ((x - xmin) / ext) * size;
  const Y = (z: number) => ((z - zmin) / ext) * size;
  const S = (m: number) => (m / ext) * size;
  const R = rng(layer === 'near' ? 11 : layer === 'mid' ? 12 : 13);
  const poly = (pts: [number, number][]) => { c.beginPath(); pts.forEach(([x, z], i) => (i ? c.lineTo(X(x), Y(z)) : c.moveTo(X(x), Y(z)))); c.closePath(); };
  const line = (pts: [number, number][]) => { c.beginPath(); pts.forEach(([x, z], i) => (i ? c.lineTo(X(x), Y(z)) : c.moveTo(X(x), Y(z)))); };

  // Base: GIFT City is graded red-brown alluvial soil with dry scrub where nothing is built yet.
  c.fillStyle = '#9a8a6c';
  c.fillRect(0, 0, size, size);
  // low-frequency dry-grass / bare-soil mottling so open land is not a flat colour
  // broad tonal drift (graded vs. undisturbed soil), then many small faint patches
  for (let i = 0; i < (layer === 'near' ? 120 : 260); i++) {
    const x = xmin + R() * ext, z = zmin + R() * ext, r = 30 + R() * (layer === 'far' ? 260 : 120);
    const g = c.createRadialGradient(X(x), Y(z), 0, X(x), Y(z), S(r));
    const tone = R() < 0.5 ? '124,112,82' : '172,154,118';
    g.addColorStop(0, `rgba(${tone},0.16)`); g.addColorStop(1, `rgba(${tone},0)`);
    c.fillStyle = g; c.fillRect(X(x - r), Y(z - r), S(2 * r), S(2 * r));
  }
  // many small, faint patches: reads as scrub and bare soil, never as camouflage blobs
  const blot = layer === 'far' ? 5000 : layer === 'mid' ? 9000 : 6000;
  for (let i = 0; i < blot; i++) {
    const x = xmin + R() * ext, z = zmin + R() * ext, r = (layer === 'near' ? 0.8 : 2) + Math.pow(R(), 2) * (layer === 'near' ? 5 : 14);
    c.fillStyle = R() < 0.55 ? 'rgba(112,118,72,0.16)' : 'rgba(170,150,116,0.14)';
    c.beginPath(); c.ellipse(X(x), Y(z), S(r), S(r * (0.5 + R() * 0.5)), R() * 3, 0, 6.3); c.fill();
  }

  // `?fx=scrub`: the open land is not one colour. Bare soil and dry scrub follow the same clump field that
  // places the tufts (groundcover.ts), so the painted patches and the planting agree.
  if (FX_SCRUB) paintScrubField(c, size, xmin, zmin, ext);

  // Land cover, drawn largest first so small polygons stay on top
  for (const a of [...AREAS].sort((p, q) => q.areaM2 - p.areaM2)) {
    if (!(a.kind in LAND) || a.areaM2 > 2_000_000) continue;
    poly(a.pts); c.fillStyle = LAND[a.kind]; c.fill();
    if (FX_SCRUB && a.kind === 'construction') {
      // loose stone and grit over compacted earth: small light and dark flecks, clipped to the site
      c.save(); poly(a.pts); c.clip();
      for (let k = 0; k < (layer === 'near' ? 900 : 260); k++) {
        const p = a.pts[Math.floor(R() * a.pts.length)];
        c.fillStyle = R() < 0.5 ? 'rgba(232,224,206,0.55)' : 'rgba(78,70,56,0.45)';
        const x = X(p[0] + (R() - 0.5) * 60), y = Y(p[1] + (R() - 0.5) * 60), r = S(0.6 + R() * 1.6);
        c.fillRect(x, y, r, r * (0.6 + R() * 0.6));
      }
      c.restore();
    }
    if (a.kind === 'grass' || a.kind === 'park') {
      // mowing stripes and tonal variation inside lawns
      c.save(); poly(a.pts); c.clip();
      for (let k = 0; k < (layer === 'near' ? 60 : 20); k++) {
        const p = a.pts[Math.floor(R() * a.pts.length)];
        c.fillStyle = R() < 0.5 ? 'rgba(60,90,40,0.25)' : 'rgba(140,160,90,0.2)';
        c.beginPath(); c.arc(X(p[0] + (R() - 0.5) * 40), Y(p[1] + (R() - 0.5) * 40), S(6 + R() * 14), 0, 6.3); c.fill();
      }
      c.restore();
    }
  }

  // Verges: a strip of dry grass beside every surfaced road (OSM roads here have planted shoulders)
  c.lineJoin = 'round'; c.lineCap = 'round';
  for (const r of ROADS) {
    if (!isSurfaced(r) || r.construction) continue;
    line(r.pts); c.strokeStyle = r.cls === 'trunk' ? '#8e8b6a' : '#83895c';
    c.lineWidth = S(r.width + 2 * (r.sidewalk + 3.5)); c.stroke();
  }
  // Construction corridors: compacted earth
  for (const r of ROADS) {
    if (!r.construction) continue;
    line(r.pts); c.strokeStyle = '#a7967a'; c.lineWidth = S(r.width + 8); c.stroke();
  }
  if (FX_WEAR && layer !== 'far') {
    // wind-blown sand banked against each kerb: a soft pale band on the verge outside the walk
    c.lineJoin = 'round'; c.lineCap = 'round';
    for (const r of ROADS) {
      if (!isSurfaced(r) || r.construction) continue;
      const hw = r.width / 2 + r.sidewalk + 0.6;
      for (const side of [1, -1]) {
        const p = offsetPolyline(r.pts, side * hw);
        line(p); c.strokeStyle = 'rgba(204,182,136,0.14)'; c.lineWidth = S(3.4); c.stroke();
        line(p); c.strokeStyle = 'rgba(218,196,150,0.12)'; c.lineWidth = S(1.2); c.stroke();
      }
    }
    // oil and dirt where the arms meet: a soft dark stain on the verge round each junction
    for (const n of NODES) {
      if (n.radius <= 0) continue;
      const R0 = n.radius * 2.6;
      const g = c.createRadialGradient(X(n.x), Y(n.z), 0, X(n.x), Y(n.z), S(R0));
      g.addColorStop(0, 'rgba(34,32,28,0.22)'); g.addColorStop(0.5, 'rgba(34,32,28,0.09)'); g.addColorStop(1, 'rgba(34,32,28,0)');
      c.fillStyle = g; c.fillRect(X(n.x - R0), Y(n.z - R0), S(2 * R0), S(2 * R0));
    }
  }
  // Under-road base, so mipmapped far layers read the road even where the 3D mesh is sub-pixel
  for (const r of ROADS) {
    if (!isSurfaced(r)) continue;
    line(r.pts); c.strokeStyle = r.construction ? '#8f8574' : '#3b3c3e'; c.lineWidth = S(r.width); c.stroke();
  }

  // Building aprons: hard standing round every footprint
  for (const b of FOOTPRINTS) {
    c.save(); poly(b.pts); c.strokeStyle = '#a7a296'; c.lineWidth = S(14); c.lineJoin = 'round'; c.stroke(); c.restore();
    poly(b.pts); c.fillStyle = '#8c887e'; c.fill();
  }

  // Tower plot (Plot 37C): paved forecourt, planted west crescent, drop-off and ramp
  {
    const P = PLOT;
    const plot = () => {
      c.beginPath();
      c.moveTo(X(0), Y(P.northZ));
      c.lineTo(X(P.eastX), Y(P.northZ));
      c.lineTo(X(P.eastX), Y(P.southZ));
      c.lineTo(X(0), Y(P.southZ));
      // west edge follows the curved connector
      const a0 = Math.asin(Math.min(1, P.southZ / P.westR)), a1 = -Math.asin(Math.min(1, -P.northZ / P.westR));
      c.lineTo(X(-Math.cos(a0) * P.westR), Y(Math.sin(a0) * P.westR));
      c.arc(X(0), Y(0), S(P.westR), Math.PI - a0, Math.PI - a1, false);
      c.closePath();
    };
    plot(); c.fillStyle = '#b8b2a4'; c.fill();
    c.save(); plot(); c.clip();
    if (layer !== 'far') {
      const step = layer === 'near' ? 1.2 : 4.8;
      const PR = rng(77);
      for (let x = -P.westR; x < P.eastX; x += step) for (let z = P.northZ; z < P.southZ; z += step) {
        c.fillStyle = PR() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(70,64,52,0.05)';
        c.fillRect(X(x), Y(z), S(step), S(step));
      }
    }
    if (FX_WEAR && layer !== 'far') {
      // forecourt paving: joints on a 1.2 m grid (near) or 2.4 m (mid), with slab-to-slab tone and a few oil stains
      const js = layer === 'near' ? 1.2 : 2.4, WR = rng(91);
      c.strokeStyle = 'rgba(78,72,60,0.2)'; c.lineWidth = Math.max(1, S(0.05));
      c.beginPath();
      for (let x = -P.westR; x < P.eastX; x += js) { c.moveTo(X(x), Y(P.northZ)); c.lineTo(X(x), Y(P.southZ)); }
      for (let z = P.northZ; z < P.southZ; z += js) { c.moveTo(X(-P.westR), Y(z)); c.lineTo(X(P.eastX), Y(z)); }
      c.stroke();
      for (let x = -P.westR; x < P.eastX; x += js) for (let z = P.northZ; z < P.southZ; z += js) {
        const v = WR();
        if (v < 0.4) { c.fillStyle = v < 0.2 ? 'rgba(60,54,44,0.06)' : 'rgba(255,255,255,0.05)'; c.fillRect(X(x), Y(z), S(js), S(js)); }
      }
      const og = c.createRadialGradient(X(33), Y(0), 0, X(33), Y(0), S(13));
      og.addColorStop(0, 'rgba(48,44,38,0.16)'); og.addColorStop(1, 'rgba(48,44,38,0)');
      c.fillStyle = og; c.fillRect(X(20), Y(-13), S(26), S(26));
    }
    // planted crescent hugging the curved west boundary
    c.beginPath(); c.arc(X(0), Y(0), S(P.westR - 4), Math.PI * 0.5, Math.PI * 1.5); c.arc(X(0), Y(0), S(P.westR - 16), Math.PI * 1.5, Math.PI * 0.5, true); c.closePath();
    c.fillStyle = '#6b8a46'; c.fill();
    // east lawn strip between the forecourt and the service road
    c.fillStyle = '#6f8f48'; c.beginPath(); c.roundRect(X(28), Y(22), S(10), S(44), S(3)); c.fill();
    c.beginPath(); c.roundRect(X(28), Y(P.northZ + 6), S(10), S(-28 - P.northZ), S(3)); c.fill();
    // drop-off lay-by and basement ramp driveway
    c.fillStyle = '#4a4b4c';
    c.beginPath(); c.roundRect(X(DROPOFF.x0 + 4), Y(DROPOFF.z0), S(DROPOFF.x1 - DROPOFF.x0 - 4), S(DROPOFF.z1 - DROPOFF.z0), S(6)); c.fill();
    c.fillRect(X(RAMP.x0), Y(RAMP.z0), S(RAMP.x1 - RAMP.x0), S(RAMP.z1 - RAMP.z0));
    c.restore();
  }

  // Surface speckle
  const speckCount = layer === 'near' ? 90000 : layer === 'mid' ? 40000 : 20000;
  for (let q = 0; q < speckCount; q++) {
    c.fillStyle = R() < 0.5 ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.035)';
    const s = layer === 'near' ? 1.2 : 1.6;
    c.fillRect(R() * size, R() * size, s, s);
  }
}


// ============================================================================
// LEGACY GRID (for ?site=legacy comparison)
// ============================================================================

/**
 * Paint the map using the legacy procedural grid.
 * @deprecated Use paintRealMap() instead. Kept for ?site=legacy comparison.
 */
function paintLegacyMap(c: CanvasRenderingContext2D, size: number, cx: number, cz: number, ext: number, layer: Layer) {
  const xmin = cx - ext / 2, zmin = cz - ext / 2;
  const X = (x: number) => ((x - xmin) / ext) * size;
  const Y = (z: number) => ((z - zmin) / ext) * size;
  const S = (m: number) => (m / ext) * size;
  const rect = (x0: number, z0: number, x1: number, z1: number, col: string) => {
    c.fillStyle = col;
    c.fillRect(X(x0), Y(z0), S(x1 - x0), S(z1 - z0));
  };
  const i0 = Math.floor((xmin - GRID.ox) / GRID.px) - 1, i1 = Math.ceil((xmin + ext - GRID.ox) / GRID.px) + 1;
  const k0 = Math.floor((zmin - GRID.oz) / GRID.pz) - 1, k1 = Math.ceil((zmin + ext - GRID.oz) / GRID.pz) + 1;
  const H = GRID.half;
  const R = rng(layer === 'near' ? 11 : layer === 'mid' ? 12 : 13);

  rect(xmin, zmin, xmin + ext, zmin + ext, '#85837a');

  for (let j = i0; j <= i1; j++) for (let k = k0; k <= k1; k++) {
    const b = blockRect(j, k), kind = blockKind(j, k);
    const tone = hash2(j * 7 + 3, k * 5 + 1);
    const col = kind === 'park' ? '#5f7d3f' : kind === 'plaza' ? '#6a8748' : kind === 'low' ? '#9a9788' : '#a29f90';
    rect(b.x0, b.z0, b.x1, b.z1, col);
    if (kind === 'low' || kind === 'high') {
      // setback lawn between footpath and plot, then the plot's own paving and a car park
      rect(b.x0, b.z0, b.x1, b.z1, tone < 0.5 ? '#6f8d4c' : '#789450');
      const ins = 13;
      rect(b.x0 + ins, b.z0 + ins, b.x1 - ins, b.z1 - ins, `rgb(${112 + tone * 18},${120 + tone * 16},${98 + tone * 12})`);
      // landscaped grounds: canopy blotches over the plot, so no plot reads as bare paving from above (aerial reference is lush)
      const GR = rng(Math.imul(j + 50, 9176) ^ (k + 70));
      const nb = layer === 'far' ? 26 : 70;
      for (let g = 0; g < nb; g++) {
        const gx = b.x0 + 4 + GR() * (b.x1 - b.x0 - 8), gz = b.z0 + 4 + GR() * (b.z1 - b.z0 - 8), gr = 4 + GR() * 6;
        c.fillStyle = GR() < 0.5 ? 'rgba(62,98,44,0.6)' : 'rgba(86,118,58,0.55)';
        c.beginPath(); c.arc(X(gx), Y(gz), S(gr), 0, 6.3); c.fill();
      }
      if (layer !== 'far') {
        // parking bays along the frontage
        c.fillStyle = 'rgba(70,72,74,0.55)';
        const lotZ = tone < 0.5 ? b.z0 + ins : b.z1 - ins - 11;
        c.fillRect(X(b.x0 + ins + 3), Y(lotZ), S(b.x1 - b.x0 - 2 * ins - 6), S(11));
        c.strokeStyle = 'rgba(236,236,226,0.8)'; c.lineWidth = Math.max(1, S(0.14));
        for (let x = b.x0 + ins + 4; x < b.x1 - ins - 4; x += 2.6) { c.beginPath(); c.moveTo(X(x), Y(lotZ + 0.5)); c.lineTo(X(x), Y(lotZ + 5.4)); c.stroke(); }
      }
    }
    if (kind === 'park') {
      if (layer !== 'far') {
        // mowing stripes
        c.fillStyle = 'rgba(255,255,255,0.045)';
        for (let x = b.x0; x < b.x1; x += 9) c.fillRect(X(x), Y(b.z0), S(4.5), S(b.z1 - b.z0));
      }
      const n = layer === 'far' ? 40 : 160;
      for (let q = 0; q < n; q++) {
        const x = b.x0 + R() * (b.x1 - b.x0), z = b.z0 + R() * (b.z1 - b.z0), r = 6 + R() * 22;
        c.fillStyle = R() < 0.5 ? 'rgba(88,118,56,0.35)' : 'rgba(128,150,84,0.3)';
        c.beginPath(); c.ellipse(X(x), Y(z), S(r), S(r * 0.7), R() * 3, 0, 6.3); c.fill();
      }
      if (layer !== 'far') {
        c.strokeStyle = '#cfc8b6'; c.lineWidth = S(3);
        c.beginPath(); c.moveTo(X(b.x0), Y(b.z0)); c.lineTo(X(b.x1), Y(b.z1)); c.moveTo(X(b.x0), Y(b.z1)); c.lineTo(X(b.x1), Y(b.z0)); c.stroke();
      }
    }
  }

  const roads: { ew: boolean; pos: number }[] = [];
  for (let i = i0; i <= i1; i++) roads.push({ ew: false, pos: roadX(i) });
  for (let k = k0; k <= k1; k++) roads.push({ ew: true, pos: roadZ(k) });
  const band = (ew: boolean, pos: number, half: number, col: string) => {
    if (ew) rect(xmin, pos - half, xmin + ext, pos + half, col);
    else rect(pos - half, zmin, pos + half, zmin + ext, col);
  };
  for (const r of roads) band(r.ew, r.pos, H, '#a39f92');
  for (const r of roads) band(r.ew, r.pos, 13.35, '#d2cdbf'); // kerb stone
  for (const r of roads) band(r.ew, r.pos, 13, '#2b2d30');
  for (const r of roads) band(r.ew, r.pos, 3.4, '#cfcabd');
  for (const r of roads) band(r.ew, r.pos, 3, '#647f43');
  for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) rect(roadX(i) - 13, roadZ(k) - 13, roadX(i) + 13, roadZ(k) + 13, '#2b2d30');

  // ---- tower plot (plan: curv_ground_floor_plan_site_011, aerial: curv_birdseye_site_context_023) ----
  // The tower sits on the western half-circle of the plot. A loop road follows it: a curved connector on the
  // west, straight service road on the east, rounded corners. Inside the loop: drop-off paving round the
  // tower, then a landscaped strip with an entrance ramp (north) and exit ramp (south) on the east.
  {
    const L = SITE_LOOP;
    const stadium = (off: number) => {
      const r = L.r + off, xe = L.xe + off, rc = L.rc;
      c.beginPath();
      c.arc(X(0), Y(0), S(r), Math.PI / 2, Math.PI * 1.5);
      c.lineTo(X(xe - rc), Y(-r));
      c.arcTo(X(xe), Y(-r), X(xe), Y(-r + rc), S(rc));
      c.lineTo(X(xe), Y(r - rc));
      c.arcTo(X(xe), Y(r), X(xe - rc), Y(r), S(rc));
      c.closePath();
    };
    // planting band both sides of the loop, then the interior fill
    c.lineJoin = 'round';
    stadium(0); c.strokeStyle = '#628343'; c.lineWidth = S(34); c.stroke();
    stadium(0); c.fillStyle = '#b4afa2'; c.fill();
    c.save(); stadium(0); c.clip();
    if (layer !== 'far') {
      const step = layer === 'near' ? 2.4 : 9.6;
      const PR = rng(77);
      for (let x = -70; x < 72; x += step) for (let z = -66; z < 68; z += step) {
        const v = PR();
        c.fillStyle = v < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(70,64,52,0.05)';
        c.fillRect(X(x), Y(z), S(step), S(step));
      }
    }
    // darker drop-off apron hugging the curved face
    c.fillStyle = 'rgba(112,108,98,0.5)';
    c.beginPath(); c.ellipse(X(8), Y(0), S(50), S(54), 0, 0, 6.3); c.fill();
    // east landscaped strip
    c.fillStyle = '#7f9c55';
    c.beginPath(); c.roundRect(X(24), Y(-54), S(30), S(108), S(10)); c.fill();
    if (layer !== 'far') {
      const LR = rng(31);
      for (let q = 0; q < 120; q++) {
        c.fillStyle = LR() < 0.5 ? 'rgba(70,104,44,0.3)' : 'rgba(150,176,96,0.28)';
        c.beginPath(); c.ellipse(X(26 + LR() * 26), Y(-52 + LR() * 104), S(2 + LR() * 5), S(1.5 + LR() * 3.5), LR() * 3, 0, 6.3); c.fill();
      }
    }
    // entrance ramp (north) and exit ramp (south) on the east edge of the strip
    c.fillStyle = '#3a3b3e';
    c.fillRect(X(46), Y(-56), S(8), S(34)); c.fillRect(X(46), Y(22), S(8), S(34));
    c.restore();
    // asphalt: kerb, carriageway, centre dashes
    stadium(0); c.strokeStyle = '#d2cdbf'; c.lineWidth = S(L.w + 1); c.stroke();
    stadium(0); c.strokeStyle = '#2b2d30'; c.lineWidth = S(L.w); c.stroke();
    if (layer !== 'far') {
      stadium(0); c.strokeStyle = 'rgba(235,235,225,0.85)'; c.lineWidth = Math.max(1, S(0.22)); c.setLineDash([S(3), S(6)]); c.stroke(); c.setLineDash([]);
    }
    // zebra crossings where the east strip's ramps meet the road
    if (layer !== 'far') {
      c.fillStyle = 'rgba(235,235,225,0.85)';
      for (const zc of [-39, 39]) for (let s = -3.6; s <= 3.6; s += 1.8) c.fillRect(X(L.xe - 2.6), Y(zc + s), S(5.2), S(0.9));
    }
  }

  if (layer === 'near' || layer === 'mid') {
    // footpath pavers (1.2 m) and tyre-wear tracks in every lane
    c.strokeStyle = 'rgba(80,76,64,0.16)'; c.lineWidth = Math.max(1, S(0.06));
    const st = layer === 'near' ? 1.2 : 4.8;
    for (const r of roads) for (const sgn of [-1, 1]) {
      const o0 = sgn * 13.6, o1 = sgn * 17.6;
      for (let t = -ext / 2; t < ext / 2; t += st) {
        c.beginPath();
        if (r.ew) { c.moveTo(X(cx + t), Y(r.pos + o0)); c.lineTo(X(cx + t), Y(r.pos + o1)); }
        else { c.moveTo(X(r.pos + o0), Y(cz + t)); c.lineTo(X(r.pos + o1), Y(cz + t)); }
        c.stroke();
      }
    }
    c.fillStyle = 'rgba(0,0,0,0.10)';
    for (const r of roads) for (const lane of [-10.6, -5.4, 5.4, 10.6]) for (const tr of [-0.85, 0.85]) {
      const o = lane + tr;
      if (r.ew) c.fillRect(X(xmin), Y(r.pos + o - 0.35), S(ext), S(0.7));
      else c.fillRect(X(r.pos + o - 0.35), Y(zmin), S(0.7), S(ext));
    }
    for (let q = 0; q < (layer === 'near' ? 90 : 40); q++) {
      const r = roads[Math.floor(R() * roads.length)];
      const t = (R() - 0.5) * ext, o = (R() - 0.5) * 24;
      c.fillStyle = R() < 0.5 ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.035)';
      const w = 2 + R() * 7, h = 1 + R() * 3;
      if (r.ew) c.fillRect(X(cx + t), Y(r.pos + o), S(w), S(h)); else c.fillRect(X(r.pos + o), Y(cz + t), S(h), S(w));
    }
  }
  if (layer !== 'far') {
    c.strokeStyle = 'rgba(235,235,225,0.85)'; c.lineWidth = Math.max(1, S(0.22));
    c.setLineDash([S(3), S(6)]);
    for (const r of roads) for (const off of [-8, 8]) {
      c.beginPath();
      if (r.ew) { c.moveTo(X(xmin), Y(r.pos + off)); c.lineTo(X(xmin + ext), Y(r.pos + off)); }
      else { c.moveTo(X(r.pos + off), Y(zmin)); c.lineTo(X(r.pos + off), Y(zmin + ext)); }
      c.stroke();
    }
    c.setLineDash([]);
    c.fillStyle = 'rgba(235,235,225,0.8)';
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) {
      const ix = roadX(i), iz = roadZ(k);
      for (let s = -12; s <= 12; s += 2.4) {
        for (const sgn of [-1, 1]) {
          c.fillRect(X(ix + s - 0.6), Y(iz + sgn * 15.5 - 1.2), S(1.2), S(2.4));
          c.fillRect(X(ix + sgn * 15.5 - 1.2), Y(iz + s - 0.6), S(2.4), S(1.2));
        }
      }
    }
  }
  // avenue tree rows as canopy blotches in the far layers (the near layer has real 3D trees)
  if (layer !== 'near') {
    c.fillStyle = layer === 'far' ? 'rgba(52,84,40,0.75)' : 'rgba(58,92,44,0.5)';
    const step = layer === 'far' ? 11 : 10, rr = layer === 'far' ? 6.5 : 6;
    for (const r of roads) {
      for (let t = -ext / 2; t < ext / 2; t += step) {
        for (const off of [-15.4, 15.4]) {
          const x = r.ew ? cx + t : r.pos + off, z = r.ew ? r.pos + off : cz + t;
          c.beginPath(); c.arc(X(x), Y(z), S(rr), 0, 6.3); c.fill();
        }
      }
    }
  }
  const speck = layer === 'near' ? 90000 : layer === 'mid' ? 40000 : 20000;
  for (let q = 0; q < speck; q++) {
    c.fillStyle = R() < 0.5 ? 'rgba(0,0,0,0.045)' : 'rgba(255,255,255,0.04)';
    const s = layer === 'near' ? 1.2 : 1.6;
    c.fillRect(R() * size, R() * size, s, s);
  }
}

// ============================================================================
// DISPATCHER
// ============================================================================

/**
 * Paint the map using either real OSM geometry or legacy procedural grid.
 * Controlled by ?site=legacy URL parameter.
 */
function paintMap(c: CanvasRenderingContext2D, size: number, cx: number, cz: number, ext: number, layer: Layer) {
  if (useLegacyGrid) {
    paintLegacyMap(c, size, cx, cz, ext, layer);
  } else {
    paintRealMap(c, size, cx, cz, ext, layer);
  }
}

function makeLayer(size: number, ext: number, layer: Layer, aniso: number, feather: boolean) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d')!;
  paintMap(c, size, 0, 0, ext, layer);
  if (feather) {
    c.globalCompositeOperation = 'destination-in';
    const g = c.createRadialGradient(size / 2, size / 2, size * 0.34, size / 2, size / 2, size * 0.5);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, size, size);
  }
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = aniso;
  t.minFilter = LinearMipmapLinearFilter;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.generateMipmaps = true;
  return t;
}

export interface Ground {
  group: Group;
  /** M2: Update cloud shadow uniforms. */
  setCloudShadow(strength: number, time: number): void;
  dispose(): void;
}

/**
 * M2: Cloud shadow uniforms shared across all ground layers.
 * These are updated each frame by main.ts.
 */
const cloudShadowUniforms = {
  uCloudShadowStrength: { value: 0.22 },
  uCloudShadowTime: { value: 0.0 },
};

/**
 * GR1 near-field detail, fading with camera distance and with the pixel footprint (fwidth), so the
 * grain never shimmers or tiles at range. Speckles are 0.25 m cells, grain is 9 per metre.
 */
const GROUND_DETAIL = `{
  float dCam = length(vWorldPos - cameraPosition);
  float fwG = length(fwidth(w));
  float nearD = 1.0 - smoothstep(40.0, 85.0, dCam);
  // each octave fades by its own pixel footprint: the 1 m tone holds to about 0.4 m/px, the 9/m grain and speckle to 0.05 m/px
  float fTone = nearD * (1.0 - smoothstep(0.25, 0.6, fwG));
  float fGrain = nearD * (1.0 - smoothstep(0.02, 0.06, fwG));
  float tone = cloudNoise(w * 0.9) * 0.6 + cloudNoise(w * 3.1 + 5.7) * 0.4;
  float grain = cloudNoise(w * 9.0) * 0.55 + cloudHash(floor(w * 40.0)) * 0.45;
  diffuseColor.rgb *= mix(1.0, 0.86 + 0.28 * tone, fTone) * mix(1.0, 0.8 + 0.4 * grain, fGrain);
  float stone = step(0.955, cloudHash(floor(w * 4.0) + 3.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.32, 1.28, 1.2) * (0.8 + 0.4 * cloudHash(floor(w * 4.0))), stone * fGrain * 0.7);
}`;

/**
 * Macro soil variation: sand and dry-scrub patches on a ~90 m scale, darker compacted tracks as thin
 * meandering bands. Only low-frequency octaves are used, and the 27 m octave fades with its pixel footprint,
 * so nothing shimmers at range. Multiplies the colour, so it reads the same on all three ground layers.
 */
const GROUND_MACRO = `{
  vec2 wm = vWorldPos.xz;
  float fwm = length(fwidth(wm));
  float nA = cloudNoise(wm * 0.011 + 2.4);
  float nB = cloudNoise(wm * 0.037 + 3.3);
  float nM = mix(nA, nA * 0.6 + nB * 0.4, 1.0 - smoothstep(1.5, 4.0, fwm));
  float sand = smoothstep(0.5, 0.72, nM);
  float scrub = smoothstep(0.42, 0.2, nM);
  float trk = cloudNoise(wm * 0.007 + 9.1);
  float track = smoothstep(0.04, 0.0, abs(trk - 0.5)) * (1.0 - smoothstep(0.8, 2.5, fwm));
  diffuseColor.rgb *= 0.9 + 0.2 * nM;
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.12, 1.06, 0.88), sand);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.84, 0.92, 0.78), scrub * 0.85);
  diffuseColor.rgb *= 1.0 - 0.2 * track;
}`;

/**
 * M2: Inject cloud shadow shader code into MeshStandardMaterial.
 * Uses fbm noise to create slowly moving shadow patches.
 * Only active during day (strength fades to 0 at night).
 * 
 * PBR textures: When enabled, adds paving and asphalt PBR detail to the near layer.
 */
function addCloudShadowShader(mat: MeshStandardMaterial, pbrUniforms?: { uPavingColor: { value: Texture | null }, uPavingNormal: { value: Texture | null }, uPavingRoughness: { value: Texture | null }, uAsphaltColor: { value: Texture | null }, uAsphaltNormal: { value: Texture | null }, uAsphaltRoughness: { value: Texture | null }, uPBRReady: { value: number } }) {
  mat.onBeforeCompile = (shader) => {
    injectCloudShadow(shader);
    
    // Add PBR uniforms if provided
    if (pbrUniforms) {
      shader.uniforms.uPavingColor = pbrUniforms.uPavingColor;
      shader.uniforms.uPavingNormal = pbrUniforms.uPavingNormal;
      shader.uniforms.uPavingRoughness = pbrUniforms.uPavingRoughness;
      shader.uniforms.uAsphaltColor = pbrUniforms.uAsphaltColor;
      shader.uniforms.uAsphaltNormal = pbrUniforms.uAsphaltNormal;
      shader.uniforms.uAsphaltRoughness = pbrUniforms.uAsphaltRoughness;
      shader.uniforms.uPBRReady = pbrUniforms.uPBRReady;
    }
    
    // World-space detail grain. The canvas layers bottom out at ~0.14 m/px, so at eye level the
    // soil smears; this adds clods and grit that fade out with distance (fwidth), never tiling.
    const pbrDecl = pbrUniforms ? `
uniform sampler2D uPavingColor;
uniform sampler2D uPavingNormal;
uniform sampler2D uPavingRoughness;
uniform sampler2D uAsphaltColor;
uniform sampler2D uAsphaltNormal;
uniform sampler2D uAsphaltRoughness;
uniform float uPBRReady;` : '';
    
    // PBR integration: sample paving texture for the tower forecourt area, asphalt for roads
    // Uses world position to identify areas based on PLOT coordinates
    const pbrSample = (pbrUniforms && FX_PBR) ? `
  // PBR texture integration for paving and asphalt
  if (uPBRReady > 0.5) {
    vec2 pUv = vWorldPos.xz * 0.5;  // 2m tile for paving
    vec2 aUv = vWorldPos.xz * 0.33; // 3m tile for asphalt
    float dCam = length(vWorldPos - cameraPosition);
    float pbrFade = 1.0 - smoothstep(40.0, 100.0, dCam);  // fade PBR at distance
    
    // Tower forecourt detection: roughly x[-65, 65], z[-70, 70] with curved west edge
    float inForecourt = step(-65.0, vWorldPos.x) * step(vWorldPos.x, 65.0) 
                      * step(-70.0, vWorldPos.z) * step(vWorldPos.z, 70.0);
    // Road detection: check if albedo is dark (road-like)
    float isRoad = step(diffuseColor.r + diffuseColor.g + diffuseColor.b, 0.6);
    
    if (inForecourt > 0.5 && isRoad < 0.5) {
      // Paving for forecourt
      vec3 pavCol = texture2D(uPavingColor, pUv).rgb;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * pavCol * 1.3, pbrFade * 0.55);
    } else if (isRoad > 0.5) {
      // Asphalt for roads
      vec3 aspCol = texture2D(uAsphaltColor, aUv).rgb;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * aspCol * 1.2, pbrFade * 0.45);
    }
  }` : '';
    
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${pbrDecl}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec2 w = vWorldPos.xz;
  float fw = length(fwidth(w));
  float g1 = cloudNoise(w * 1.7), g2 = cloudNoise(w * 6.3 + 13.1), g3 = cloudHash(floor(w * 22.0));
  float detail = 0.5 * g1 + 0.3 * g2 + 0.2 * g3;
  float near = 1.0 - smoothstep(0.2, 2.5, fw);
  diffuseColor.rgb *= mix(1.0, 0.72 + 0.56 * detail, near);
  ${FX_GROUND ? GROUND_DETAIL : ''}
  ${FX_WEAR ? GROUND_MACRO : ''}
  ${pbrSample}
}`);

    // Add PBR normal map integration
    if (pbrUniforms && FX_PBR) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  if (uPBRReady > 0.5) {
    vec2 pUv = vWorldPos.xz * 0.5;
    vec2 aUv = vWorldPos.xz * 0.33;
    float dCam = length(vWorldPos - cameraPosition);
    float pbrFade = 1.0 - smoothstep(30.0, 80.0, dCam);
    
    float inForecourt = step(-65.0, vWorldPos.x) * step(vWorldPos.x, 65.0) 
                      * step(-70.0, vWorldPos.z) * step(vWorldPos.z, 70.0);
    
    // Sample normals and blend
    vec3 pavNorm = texture2D(uPavingNormal, pUv).xyz * 2.0 - 1.0;
    vec3 aspNorm = texture2D(uAsphaltNormal, aUv).xyz * 2.0 - 1.0;
    vec3 pbrNorm = mix(aspNorm, pavNorm, inForecourt);
    normal = normalize(normal + pbrNorm * 0.25 * pbrFade);
  }`);

      // Add PBR roughness integration
      shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  if (uPBRReady > 0.5) {
    vec2 pUv = vWorldPos.xz * 0.5;
    vec2 aUv = vWorldPos.xz * 0.33;
    float dCam = length(vWorldPos - cameraPosition);
    float pbrFade = 1.0 - smoothstep(40.0, 100.0, dCam);
    
    float inForecourt = step(-65.0, vWorldPos.x) * step(vWorldPos.x, 65.0) 
                      * step(-70.0, vWorldPos.z) * step(vWorldPos.z, 70.0);
    
    float pavRough = texture2D(uPavingRoughness, pUv).r;
    float aspRough = texture2D(uAsphaltRoughness, aUv).r;
    float pbrRough = mix(aspRough, pavRough, inForecourt);
    roughnessFactor = mix(roughnessFactor, pbrRough, pbrFade * 0.4);
  }`);
    }
  };
}

/** Shader hook shared with the road surfaces so cloud shadows run continuously across them. */
export function injectCloudShadow(shader: { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }) {
  {
    // Add uniforms
    shader.uniforms.uCloudShadowStrength = cloudShadowUniforms.uCloudShadowStrength;
    shader.uniforms.uCloudShadowTime = cloudShadowUniforms.uCloudShadowTime;

    // Add noise functions and varying to vertex shader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      varying vec3 vWorldPos;
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      /* glsl */ `
      #include <worldpos_vertex>
      vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
      `
    );

    // Add cloud shadow calculation to fragment shader
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      varying vec3 vWorldPos;
      uniform float uCloudShadowStrength;
      uniform float uCloudShadowTime;

      // M2: Simple noise for cloud shadows
      float cloudHash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float cloudNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(cloudHash(i), cloudHash(i + vec2(1.0, 0.0)), f.x),
          mix(cloudHash(i + vec2(0.0, 1.0)), cloudHash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float cloudFbm(vec2 p) {
        float s = 0.0;
        float a = 0.5;
        for(int i = 0; i < 4; i++) {
          s += a * cloudNoise(p);
          p = p * 2.03 + vec2(17.1, 9.2);
          a *= 0.5;
        }
        return s;
      }
      `
    );

    // Apply cloud shadow to the lighting
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <aomap_fragment>',
      /* glsl */ `
      #include <aomap_fragment>

      // M2: Cloud shadow - wind-scrolled fbm, strength 0.15-0.3, daytime only
      if (uCloudShadowStrength > 0.001) {
        vec2 cloudUV = vWorldPos.xz * 0.0008 + vec2(uCloudShadowTime * 0.012, uCloudShadowTime * 0.005);
        float cloudShadow = cloudFbm(cloudUV);
        // Threshold and smooth the shadow
        float shadowMask = smoothstep(0.35, 0.65, cloudShadow);
        // Apply as darkening with controlled strength (0.15-0.3 range per roadmap)
        float shadowFactor = 1.0 - shadowMask * uCloudShadowStrength;
        reflectedLight.directDiffuse *= shadowFactor;
        reflectedLight.indirectDiffuse *= mix(1.0, shadowFactor, 0.5);
      }
      `
    );
  };
}

export function buildGround(groundTex: number, nearTex: number, aniso: number): Ground {
  const group = new Group();
  const disposables: { dispose(): void }[] = [];
  
  // PBR texture uniforms for the near layer
  const pbrUniforms = FX_PBR ? {
    uPavingColor: { value: null as Texture | null },
    uPavingNormal: { value: null as Texture | null },
    uPavingRoughness: { value: null as Texture | null },
    uAsphaltColor: { value: null as Texture | null },
    uAsphaltNormal: { value: null as Texture | null },
    uAsphaltRoughness: { value: null as Texture | null },
    uPBRReady: { value: 0 },
  } : undefined;
  
  // Load PBR textures async if enabled
  if (FX_PBR && pbrUniforms) {
    const q = detectQuality();
    const mgr = getTextureManager(q);
    Promise.all([
      mgr.load('paving', 0.5),   // 2m tile
      mgr.load('asphalt', 0.33), // 3m tile
    ]).then(([paving, asphalt]) => {
      pbrUniforms.uPavingColor.value = paving.color;
      pbrUniforms.uPavingNormal.value = paving.normal;
      pbrUniforms.uPavingRoughness.value = paving.roughness;
      pbrUniforms.uAsphaltColor.value = asphalt.color;
      pbrUniforms.uAsphaltNormal.value = asphalt.normal;
      pbrUniforms.uAsphaltRoughness.value = asphalt.roughness;
      pbrUniforms.uPBRReady.value = 1;
    }).catch((err) => console.warn('PBR ground textures failed to load:', err));
  }
  
  const add = (ext: number, size: number, layer: Layer, y: number, feather: boolean, order: number) => {
    const tex = makeLayer(size, ext, layer, aniso, feather);
    const mat = new MeshStandardMaterial({
      map: tex, roughness: 0.93, metalness: 0, transparent: feather, depthWrite: !feather,
      polygonOffset: true, polygonOffsetFactor: -order, polygonOffsetUnits: -order,
    });
    // M2: Add cloud shadow shader injection, with PBR for near layer
    addCloudShadowShader(mat, layer === 'near' ? pbrUniforms : undefined);
    const geo = new PlaneGeometry(ext, ext);
    const m = new Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.receiveShadow = true;
    m.renderOrder = order;
    group.add(m);
    disposables.push(tex, mat, geo);
  };
  add(3800, groundTex, 'far', -0.06, false, 0);
  add(1000, groundTex, 'mid', -0.03, true, 1);
  add(280, nearTex, 'near', 0.0, true, 2);
  return {
    group,
    setCloudShadow(strength: number, time: number) {
      cloudShadowUniforms.uCloudShadowStrength.value = strength;
      cloudShadowUniforms.uCloudShadowTime.value = time;
    },
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
