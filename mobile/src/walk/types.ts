// Data contract for public/media/tour/stops.json (version 1).
export interface StopDef {
  id: string;
  name: string;
  level: string;
  caption: string;
  interpretation: boolean;
  /** folder under public/, with a trailing slash, for example "media/tour/lobby/" */
  base: string;
  /** face size in px, for example 1024 or 1536 */
  size: number;
  /** "webp", or "ktx2" (faces are then base + face + ".ktx2") */
  ext: string;
  initial: { yaw: number; pitch: number };
  pitchLimits: [number, number];
  /** clip end field of view (vertical degrees), optional; lobby only */
  entryFov?: number;
  hotspots: { to: string; yaw: number; pitch: number; label: string }[];
  /** plan position: x and y in 0..1 of plan.svg, north up, origin top left; floor is the level number */
  map: { x: number; y: number; floor: number };
}

export interface TourDef {
  version: number;
  stops: StopDef[];
  guided: string[];
}
