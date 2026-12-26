/**
 * The level helpers the walkthrough needs, passed in from the eager entry (index.ts). The lazy chunk takes
 * them as values and never imports levels.ts or towerParams.ts itself. That keeps those modules in the start-up
 * bundle and keeps the walkthrough chunk the only extra file, with no request before the first Enter.
 */
import { TOWER_PARAMS, outlineAt, corePolys, atriumPoly } from '../towerParams';
import * as L from './levels';

export interface InteriorLib {
  enterable(level: number): boolean;
  hasAtrium(level: number): boolean;
  floorY(level: number): number;
  ceilingY(level: number): number;
  outlineAt(level: number): { x: number; z: number }[];
  corePolys(): { x: number; z: number }[][];
  atriumPoly(segments?: number): { x: number; z: number }[];
  CLEAR_HEIGHT: number;
  FLOOR_TO_FLOOR: number;
  EYE_HEIGHT: number;
  mullionSpacing: number;
  topLevel: number;
}

export function makeLib(): InteriorLib {
  return {
    enterable: L.enterable,
    hasAtrium: L.hasAtrium,
    floorY: L.floorY,
    ceilingY: L.ceilingY,
    outlineAt,
    corePolys,
    atriumPoly,
    CLEAR_HEIGHT: L.CLEAR_HEIGHT,
    FLOOR_TO_FLOOR: L.FLOOR_TO_FLOOR,
    EYE_HEIGHT: L.EYE_HEIGHT,
    mullionSpacing: TOWER_PARAMS.mullionSpacing,
    topLevel: L.TOP_LEVEL,
  };
}
