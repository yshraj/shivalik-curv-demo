import { test, expect } from '@playwright/test';
import { Collider, pointInPoly, segsOfPoly, type Seg } from '../../src/interior/walk';

/** Walking collision on simple shapes. Pure maths: no browser, no towerParams import. */

const square = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }, { x: 0, z: 10 }];

test('point-in-polygon and the free test on a simple room', () => {
  expect(pointInPoly(square, 5, 5)).toBe(true);
  expect(pointInPoly(square, 11, 5)).toBe(false);
  const c = new Collider(square, [], segsOfPoly(square));
  expect(c.free(5, 5, 0.3)).toBe(true);
  expect(c.free(0.1, 5, 0.3), 'too close to the wall').toBe(false);
  expect(c.free(-1, 5, 0.3), 'outside the plate').toBe(false);
});

test('a blocked diagonal step slides along the wall instead of stopping', () => {
  const c = new Collider(square, [], segsOfPoly(square));
  const p = c.move(9.4, 5, 1, 1, 0.3); // into the east wall while moving north-east
  expect(p.x).toBeLessThanOrEqual(9.7 + 1e-6);
  expect(p.z).toBeGreaterThan(5.5);
});

test('a wall cannot be crossed in one long move', () => {
  const wall: Seg = { ax: 5, az: -1, bx: 5, bz: 11, on: true };
  const c = new Collider(square, [], [...segsOfPoly(square), wall]);
  const p = c.move(2, 5, 6, 0, 0.3);
  expect(p.x).toBeLessThan(5);
});

test('an open door no longer blocks; a closed one does', () => {
  const door: Seg = { ax: 5, az: 0, bx: 5, bz: 10, on: true };
  const c = new Collider(square, [], [...segsOfPoly(square), door]);
  expect(c.free(5, 5, 0.3)).toBe(false);
  door.on = false;
  expect(c.free(5, 5, 0.3)).toBe(true);
});

test('the atrium is a hole in the plate', () => {
  const hole = [{ x: 4, z: 4 }, { x: 6, z: 4 }, { x: 6, z: 6 }, { x: 4, z: 6 }];
  const c = new Collider(square, [hole], segsOfPoly(square));
  expect(c.free(5, 5, 0.1)).toBe(false);
  expect(c.free(2, 2, 0.1)).toBe(true);
});
