/** Geometry helpers must agree with the generator maths and the canonical params file. */
import { test, expect } from '@playwright/test';
import { atriumPoly, columnIndices, levelAt, outlineAt, rotationDeg, slabY, toWorld, TOWER_PARAMS, turnDeg } from '../../src/towerParams';
import { parseFx } from '../../src/fx';

test('slab heights and level lookup are inverses', () => {
  expect(slabY(0)).toBe(0);
  expect(slabY(1)).toBeCloseTo(TOWER_PARAMS.groundHeight, 6);
  for (let k = 0; k < TOWER_PARAMS.levels; k++) expect(levelAt(slabY(k) + 0.1)).toBe(k);
});

test('total twist and lean match the params', () => {
  expect(turnDeg(TOWER_PARAMS.levels)).toBeCloseTo(38, 6);
  expect(rotationDeg(0)).toBeCloseTo(-19, 6);
  const top = toWorld(0, 0, TOWER_PARAMS.levels);
  expect(top.x).toBeCloseTo(0, 6);
  expect(top.z).toBeCloseTo(7.8, 6); // leans south, which is +z in three.js
});

test('the plate outline is a closed D of the stated size on every level', () => {
  const a = outlineAt(0), b = outlineAt(31);
  expect(a.length).toBe(b.length);
  expect(a.length).toBeGreaterThan(20);
  const span = Math.max(...a.flatMap((p) => a.map((q) => Math.hypot(p.x - q.x, p.z - q.z))));
  expect(span).toBeGreaterThan(TOWER_PARAMS.plateLength - 1);
  expect(atriumPoly().length).toBeGreaterThan(8);
});

test('columns run along both curves and leave the glass strips at the tips open', () => {
  const cols = columnIndices(), pts = outlineAt(0);
  expect(cols.length).toBe(22);
  expect(new Set(cols).size).toBe(cols.length);
  expect(Math.max(...cols)).toBeLessThan(pts.length);
});

test('fx switches: defaults, none, removal and opt-in', () => {
  expect(parseFx('')('trees')).toBe(true);
  expect(parseFx('')('fog')).toBe(true);
  expect(parseFx('?fx=-fog')('fog')).toBe(false);
  expect(parseFx('?fx=none')('trees')).toBe(false);
  expect(parseFx('?fx=-trees,fog')('trees')).toBe(false);
  expect(parseFx('?fx=-trees,fog')('fog')).toBe(true);
  expect(parseFx('?fx=none,fog')('fog')).toBe(true);
  expect(parseFx('?fx=none,fog')('trees')).toBe(false);
  expect(parseFx('?fx=-trees')('people')).toBe(true);
});
