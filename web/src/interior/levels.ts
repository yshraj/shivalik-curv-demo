/**
 * Level rules for the floor walkthrough. Everything measured or stated comes from towerParams.ts
 * (curv_params.json). The values marked ESTIMATED are not in the drawings and are labelled as such.
 */
import { TOWER_PARAMS, slabY, levelAt, turnDeg, outlineAt, corePolys, atriumPoly } from '../towerParams';

export { slabY, levelAt, turnDeg, outlineAt, corePolys, atriumPoly };

export const FLOOR_TO_FLOOR = TOWER_PARAMS.floorToFloor;
export const SLAB_THICKNESS = TOWER_PARAMS.slabThickness;
/** ESTIMATED: services and beam zone between the ceiling panels and the slab above. Not from the drawings. */
export const CEILING_VOID_EST = 0.75;
/** Clear height from the finished floor to the ceiling panels (ESTIMATED from the floor-to-floor height). */
export const CLEAR_HEIGHT = FLOOR_TO_FLOOR - SLAB_THICKNESS - CEILING_VOID_EST;
/** Eye height of a standing viewer above the finished floor (ESTIMATED). */
export const EYE_HEIGHT = 1.6;
export const BAND_FLOOR = TOWER_PARAMS.bandFloor;
export const TOP_LEVEL = TOWER_PARAMS.levels - 1;
export const ATRIUM_BASE = TOWER_PARAMS.atrium.baseLevel;

/** Floors a visitor may enter: 1..31, except the green terrace (3) and the refuge band floor. */
export function enterable(level: number): boolean {
  return Number.isInteger(level) && level >= 1 && level <= TOP_LEVEL && level !== 3 && level !== BAND_FLOOR;
}

/** Why a level is not enterable, for the panel text. Empty when it is enterable. */
export function whyNotEnterable(level: number): string {
  if (level === 3) return 'Green terrace. Not open to walk through.';
  if (level === BAND_FLOOR) return 'Refuge band. Not open to walk through.';
  if (level < 1 || level > TOP_LEVEL) return 'Outside the tower floors.';
  return '';
}

export function hasAtrium(level: number): boolean {
  return level >= ATRIUM_BASE;
}

/** Height of the finished floor of `level` (the top of its slab). */
export function floorY(level: number): number {
  return slabY(level);
}

/** Height of the ceiling panels above the floor of `level`. */
export function ceilingY(level: number): number {
  return slabY(level) + CLEAR_HEIGHT;
}
