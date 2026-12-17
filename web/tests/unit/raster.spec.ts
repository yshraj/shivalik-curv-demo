import { test, expect } from '@playwright/test';
import { AREAS, FOOTPRINTS, OCC, RASTER, pointInPolygon, type Vec2 } from '../../src/site/network';

/**
 * The occupancy raster used to be filled by testing every cell of every polygon's bounding box with
 * `pointInPolygon` (about 3.4 s at start-up). It is now filled by scanlines. This test rebuilds the
 * polygon layers the slow way and requires the fast raster to match it cell for cell.
 */
test('scanline polygon fill is identical to per-cell point-in-polygon', () => {
  const { res, ext, n } = RASTER;
  const layers: [Vec2[], number][] = [];
  for (const a of AREAS) {
    if (a.kind === 'water') layers.push([a.pts, OCC.WATER]);
    else if (a.kind === 'construction') layers.push([a.pts, OCC.CONSTRUCTION]);
    else if (a.kind === 'grass' || a.kind === 'park' || a.kind === 'pitch') layers.push([a.pts, OCC.GREEN]);
  }
  for (const b of FOOTPRINTS) layers.push([b.pts, OCC.BUILDING]);
  const ref = new Uint8Array(n * n);
  for (const [poly, bit] of layers) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let z = Math.floor(z0 / res) * res; z <= z1; z += res) for (let x = Math.floor(x0 / res) * res; x <= x1; x += res) {
      const cx = x + res / 2, cz = z + res / 2;
      if (!pointInPolygon(cx, cz, poly)) continue;
      const i = Math.floor((cx + ext) / res), j = Math.floor((cz + ext) / res);
      if (i >= 0 && j >= 0 && i < n && j < n) ref[j * n + i] |= bit;
    }
  }
  const mask = OCC.WATER | OCC.CONSTRUCTION | OCC.GREEN | OCC.BUILDING;
  let diff = 0, set = 0;
  for (let k = 0; k < ref.length; k++) { if (ref[k]) set++; if ((RASTER.cells[k] & mask) !== ref[k]) diff++; }
  expect(set).toBeGreaterThan(1000);
  expect(diff).toBe(0);
});
