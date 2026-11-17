import {
  CanvasTexture, Group, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, PlaneGeometry,
  RepeatWrapping, SRGBColorSpace,
} from 'three';
import { polylineToLocal } from './site/geo';
import osmData from './site/osm_roads.json';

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
 * Real site geometry derived from OSM data (osm_roads.json).
 * Coordinates converted from WGS84 to local metres via geo.ts.
 * Attribution: Road geometry derived from OpenStreetMap contributors, ODbL license.
 */
interface RoadSpec {
  coords: [number, number][];  // [x, z] in local metres
  width: number;               // carriageway width in metres
  name: string;
}

/** Convert OSM road data to local coordinates. */
function buildRoadSpecs(): Map<string, RoadSpec> {
  const roads = new Map<string, RoadSpec>();
  const osmRoads = osmData.roads as Record<string, { coords: number[][]; width_m: number; name: string }>;
  for (const [key, road] of Object.entries(osmRoads)) {
    roads.set(key, {
      coords: polylineToLocal(road.coords as [number, number][]),
      width: road.width_m,
      name: road.name,
    });
  }
  return roads;
}

/** Cached road specs (lazily built). */
let roadSpecsCache: Map<string, RoadSpec> | null = null;
function getRoadSpecs(): Map<string, RoadSpec> {
  if (!roadSpecsCache) roadSpecsCache = buildRoadSpecs();
  return roadSpecsCache;
}

/**
 * Plot 37C geometry: semicircle facing west with east plaza.
 * Radius ~52m, curved facade faces west (-x direction).
 */
export const PLOT_37C = {
  radius: 52,      // semicircle radius from research
  centreX: 0,      // tower centre in local coords
  centreZ: 0,
  plazaEastEdge: 64,  // east edge of plaza/drop-off
};

/**
 * Large circular plot to the north (possibly Central Park).
 * From osm_roads.json landmarks.
 */
export const CENTRAL_CIRCLE = {
  radius: 180,  // approximate from ring road geometry
  centreX: -60,
  centreZ: -283,  // 283m north of plot centre
};

type Layer = 'far' | 'mid' | 'near';

// ============================================================================
// REAL SITE GEOMETRY (default)
// Uses OSM road data converted to local coordinates
// ============================================================================

/**
 * Draw a road ribbon along a polyline with carriageway, kerbs, and sidewalks.
 */
function drawRoadRibbon(
  c: CanvasRenderingContext2D,
  coords: [number, number][],
  width: number,
  X: (x: number) => number,
  Y: (z: number) => number,
  S: (m: number) => number,
  layer: Layer
) {
  if (coords.length < 2) return;

  const halfCarriage = width / 2;
  const kerbWidth = 0.35;
  const sidewalkWidth = 3;
  const totalHalf = halfCarriage + kerbWidth + sidewalkWidth;

  // Draw sidewalk first (wider, underneath)
  c.beginPath();
  c.moveTo(X(coords[0][0]), Y(coords[0][1]));
  for (let i = 1; i < coords.length; i++) {
    c.lineTo(X(coords[i][0]), Y(coords[i][1]));
  }
  c.strokeStyle = '#a39f92'; // sidewalk/verge
  c.lineWidth = S(totalHalf * 2);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.stroke();

  // Kerb edge
  c.beginPath();
  c.moveTo(X(coords[0][0]), Y(coords[0][1]));
  for (let i = 1; i < coords.length; i++) {
    c.lineTo(X(coords[i][0]), Y(coords[i][1]));
  }
  c.strokeStyle = '#d2cdbf'; // kerb stone
  c.lineWidth = S((halfCarriage + kerbWidth) * 2);
  c.stroke();

  // Carriageway (asphalt)
  c.beginPath();
  c.moveTo(X(coords[0][0]), Y(coords[0][1]));
  for (let i = 1; i < coords.length; i++) {
    c.lineTo(X(coords[i][0]), Y(coords[i][1]));
  }
  c.strokeStyle = '#2b2d30'; // asphalt
  c.lineWidth = S(width);
  c.stroke();

  // Centre line dashes (only for near/mid layers)
  if (layer !== 'far' && coords.length >= 2) {
    c.beginPath();
    c.moveTo(X(coords[0][0]), Y(coords[0][1]));
    for (let i = 1; i < coords.length; i++) {
      c.lineTo(X(coords[i][0]), Y(coords[i][1]));
    }
    c.strokeStyle = 'rgba(235,235,225,0.7)';
    c.lineWidth = Math.max(1, S(0.2));
    c.setLineDash([S(3), S(5)]);
    c.stroke();
    c.setLineDash([]);
  }
}

/**
 * Draw a filled plot polygon (semicircle, circle, rectangle).
 */
function drawPlotSemicircle(
  c: CanvasRenderingContext2D,
  centreX: number,
  centreZ: number,
  radius: number,
  facing: 'west' | 'east',
  X: (x: number) => number,
  Y: (z: number) => number,
  S: (m: number) => number,
  fillColor: string
) {
  c.beginPath();
  const startAngle = facing === 'west' ? Math.PI / 2 : -Math.PI / 2;
  const endAngle = facing === 'west' ? Math.PI * 1.5 : Math.PI / 2;
  c.arc(X(centreX), Y(centreZ), S(radius), startAngle, endAngle);
  c.closePath();
  c.fillStyle = fillColor;
  c.fill();
}

/**
 * Paint the map using real OSM-derived road geometry.
 */
function paintRealMap(c: CanvasRenderingContext2D, size: number, cx: number, cz: number, ext: number, layer: Layer) {
  const xmin = cx - ext / 2, zmin = cz - ext / 2;
  const X = (x: number) => ((x - xmin) / ext) * size;
  const Y = (z: number) => ((z - zmin) / ext) * size;
  const S = (m: number) => (m / ext) * size;
  const rect = (x0: number, z0: number, x1: number, z1: number, col: string) => {
    c.fillStyle = col;
    c.fillRect(X(x0), Y(z0), S(x1 - x0), S(z1 - z0));
  };
  const R = rng(layer === 'near' ? 11 : layer === 'mid' ? 12 : 13);

  // Base ground: urban/suburban mix
  rect(xmin, zmin, xmin + ext, zmin + ext, '#85837a');

  // Farmland/undeveloped edges (far from centre)
  const farmlandDist = 400;
  if (ext > farmlandDist) {
    c.fillStyle = '#6f8d4c';
    c.fillRect(0, 0, size, size);
    // Central developed area
    c.fillStyle = '#85837a';
    c.beginPath();
    c.arc(size / 2, size / 2, S(farmlandDist), 0, Math.PI * 2);
    c.fill();
  }

  // Get road specs
  const roads = getRoadSpecs();

  // Draw all OSM roads
  const roadKeys = [
    'circle_ring',           // Large circular plot ring road
    'boulevard_west',        // Main boulevard west
    'boulevard_east',        // Main boulevard east  
    'boulevard_outer_west',  // Outer boulevard
    'south_loop_a',          // South loop roads
    'south_loop_b',
    'curved_road_west',      // Tower plot connector roads
    'curved_road_sw',
    'service_road_east',
    'underpass_construction',
  ];

  for (const key of roadKeys) {
    const road = roads.get(key);
    if (road) {
      drawRoadRibbon(c, road.coords, road.width, X, Y, S, layer);
    }
  }

  // Large circular plot (Central Park area) - fill with park green
  const circleRing = roads.get('circle_ring');
  if (circleRing && circleRing.coords.length > 2) {
    // Approximate centre from ring road coords
    let sumX = 0, sumZ = 0;
    for (const [x, z] of circleRing.coords) {
      sumX += x;
      sumZ += z;
    }
    const parkCx = sumX / circleRing.coords.length;
    const parkCz = sumZ / circleRing.coords.length;
    // Estimate radius from first point
    const [px, pz] = circleRing.coords[0];
    const parkRadius = Math.hypot(px - parkCx, pz - parkCz) - 15;

    // Park fill
    c.beginPath();
    c.arc(X(parkCx), Y(parkCz), S(parkRadius), 0, Math.PI * 2);
    c.fillStyle = '#5f7d3f';
    c.fill();

    // Tree canopy blotches
    const nTrees = layer === 'far' ? 60 : layer === 'mid' ? 120 : 200;
    const PR = rng(42);
    for (let i = 0; i < nTrees; i++) {
      const angle = PR() * Math.PI * 2;
      const dist = PR() * parkRadius * 0.9;
      const tx = parkCx + Math.cos(angle) * dist;
      const tz = parkCz + Math.sin(angle) * dist;
      const tr = 4 + PR() * 12;
      c.fillStyle = PR() < 0.5 ? 'rgba(62,98,44,0.5)' : 'rgba(86,118,58,0.45)';
      c.beginPath();
      c.arc(X(tx), Y(tz), S(tr), 0, Math.PI * 2);
      c.fill();
    }
  }

  // JNS School block (north-northwest of tower, ~165m at bearing 22°)
  const jnsX = Math.sin(22 * Math.PI / 180) * 165;
  const jnsZ = -Math.cos(22 * Math.PI / 180) * 165;  // -z is north
  const jnsSize = 60;
  rect(jnsX - jnsSize / 2, jnsZ - jnsSize / 2, jnsX + jnsSize / 2, jnsZ + jnsSize / 2, '#a29f90');
  // Building footprint
  rect(jnsX - jnsSize / 2 + 8, jnsZ - jnsSize / 2 + 8, jnsX + jnsSize / 2 - 8, jnsZ + jnsSize / 2 - 8, '#9a9788');

  // Plot 37C and tower site - stadium shape (semicircle west + rectangle east)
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

    // Planting band both sides of the loop
    c.lineJoin = 'round';
    stadium(0);
    c.strokeStyle = '#628343';
    c.lineWidth = S(34);
    c.stroke();

    // Interior fill (paving)
    stadium(0);
    c.fillStyle = '#b4afa2';
    c.fill();

    c.save();
    stadium(0);
    c.clip();

    // Paving texture
    if (layer !== 'far') {
      const step = layer === 'near' ? 2.4 : 9.6;
      const PR = rng(77);
      for (let x = -70; x < 72; x += step) {
        for (let z = -66; z < 68; z += step) {
          const v = PR();
          c.fillStyle = v < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(70,64,52,0.05)';
          c.fillRect(X(x), Y(z), S(step), S(step));
        }
      }
    }

    // Drop-off apron
    c.fillStyle = 'rgba(112,108,98,0.5)';
    c.beginPath();
    c.ellipse(X(8), Y(0), S(50), S(54), 0, 0, Math.PI * 2);
    c.fill();

    // East landscaped strip
    c.fillStyle = '#7f9c55';
    c.beginPath();
    c.roundRect(X(24), Y(-54), S(30), S(108), S(10));
    c.fill();

    if (layer !== 'far') {
      const LR = rng(31);
      for (let q = 0; q < 120; q++) {
        c.fillStyle = LR() < 0.5 ? 'rgba(70,104,44,0.3)' : 'rgba(150,176,96,0.28)';
        c.beginPath();
        c.ellipse(
          X(26 + LR() * 26),
          Y(-52 + LR() * 104),
          S(2 + LR() * 5),
          S(1.5 + LR() * 3.5),
          LR() * 3,
          0,
          Math.PI * 2
        );
        c.fill();
      }
    }

    // Entrance/exit ramps
    c.fillStyle = '#3a3b3e';
    c.fillRect(X(46), Y(-56), S(8), S(34));
    c.fillRect(X(46), Y(22), S(8), S(34));

    c.restore();

    // Loop road: kerb, carriageway, centre dashes
    stadium(0);
    c.strokeStyle = '#d2cdbf';
    c.lineWidth = S(L.w + 1);
    c.stroke();

    stadium(0);
    c.strokeStyle = '#2b2d30';
    c.lineWidth = S(L.w);
    c.stroke();

    if (layer !== 'far') {
      stadium(0);
      c.strokeStyle = 'rgba(235,235,225,0.85)';
      c.lineWidth = Math.max(1, S(0.22));
      c.setLineDash([S(3), S(6)]);
      c.stroke();
      c.setLineDash([]);
    }

    // Zebra crossings
    if (layer !== 'far') {
      c.fillStyle = 'rgba(235,235,225,0.85)';
      for (const zc of [-39, 39]) {
        for (let s = -3.6; s <= 3.6; s += 1.8) {
          c.fillRect(X(L.xe - 2.6), Y(zc + s), S(5.2), S(0.9));
        }
      }
    }
  }

  // Mirror D-plot to the south (approximate - semicircle facing east)
  const mirrorDist = 150;  // ~150m south
  drawPlotSemicircle(c, 30, mirrorDist, 45, 'east', X, Y, S, '#a8a498');

  // Scattered building plots in developed area
  const plotSeeds = [
    { x: -180, z: 50, w: 80, h: 60 },
    { x: -200, z: -80, w: 70, h: 70 },
    { x: 150, z: -120, w: 90, h: 55 },
    { x: 180, z: 80, w: 65, h: 75 },
    { x: -120, z: 180, w: 85, h: 50 },
  ];

  for (const p of plotSeeds) {
    // Plot paving
    rect(p.x, p.z, p.x + p.w, p.z + p.h, '#9a9788');
    // Building footprint
    rect(p.x + 10, p.z + 10, p.x + p.w - 10, p.z + p.h - 10, '#a29f90');
    // Landscape blotches
    const PR = rng(p.x * 31 + p.z * 17);
    const nb = layer === 'far' ? 8 : 20;
    for (let g = 0; g < nb; g++) {
      const gx = p.x + 5 + PR() * (p.w - 10);
      const gz = p.z + 5 + PR() * (p.h - 10);
      const gr = 3 + PR() * 5;
      c.fillStyle = PR() < 0.5 ? 'rgba(62,98,44,0.5)' : 'rgba(86,118,58,0.45)';
      c.beginPath();
      c.arc(X(gx), Y(gz), S(gr), 0, Math.PI * 2);
      c.fill();
    }
  }

  // Avenue trees along roads (far/mid only - near has 3D trees)
  if (layer !== 'near') {
    c.fillStyle = layer === 'far' ? 'rgba(52,84,40,0.7)' : 'rgba(58,92,44,0.5)';
    const treeSpacing = layer === 'far' ? 20 : 15;
    const treeRadius = layer === 'far' ? 5 : 4;

    for (const road of roads.values()) {
      if (road.coords.length < 2) continue;

      // Sample points along road for tree placement
      for (let i = 0; i < road.coords.length - 1; i++) {
        const [x1, z1] = road.coords[i];
        const [x2, z2] = road.coords[i + 1];
        const dx = x2 - x1, dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 1) continue;

        // Perpendicular offset for tree rows
        const px = -dz / len, pz = dx / len;
        const offset = road.width / 2 + 5;

        const nTrees = Math.floor(len / treeSpacing);
        for (let t = 0; t <= nTrees; t++) {
          const frac = t / Math.max(1, nTrees);
          const mx = x1 + dx * frac;
          const mz = z1 + dz * frac;

          // Trees on both sides
          for (const side of [-1, 1]) {
            const tx = mx + px * offset * side;
            const tz = mz + pz * offset * side;
            c.beginPath();
            c.arc(X(tx), Y(tz), S(treeRadius), 0, Math.PI * 2);
            c.fill();
          }
        }
      }
    }
  }

  // Surface noise/texture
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
 * M2: Inject cloud shadow shader code into MeshStandardMaterial.
 * Uses fbm noise to create slowly moving shadow patches.
 * Only active during day (strength fades to 0 at night).
 */
function addCloudShadowShader(mat: MeshStandardMaterial) {
  mat.onBeforeCompile = (shader) => {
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
  const add = (ext: number, size: number, layer: Layer, y: number, feather: boolean, order: number) => {
    const tex = makeLayer(size, ext, layer, aniso, feather);
    const mat = new MeshStandardMaterial({
      map: tex, roughness: 0.93, metalness: 0, transparent: feather, depthWrite: !feather,
      polygonOffset: true, polygonOffsetFactor: -order, polygonOffsetUnits: -order,
    });
    // M2: Add cloud shadow shader injection
    addCloudShadowShader(mat);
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
