/**
 * Geographic projection for the CURV site.
 *
 * Origin: Plot 37C centre at 23.15914°N, 72.68935°E (ESTIMATED, ±15m)
 * Coordinate frame: +x east, +y up, -z north (Three.js convention)
 *
 * Source: RESEARCH_v5.md section 2.5
 * Confidence: ESTIMATED (imagery alignment ±8m per Esri)
 */

/** WGS84 coordinates of the plot centre. */
export const ORIGIN = {
  lat: 23.15914,
  lon: 72.68935,
};

/**
 * Metres per degree at the CURV latitude.
 * - Latitude: 111,320 m/deg (nearly constant)
 * - Longitude: 102,430 m/deg at 23.16°N (varies with cos(lat))
 */
export const SCALE = {
  lat: 111320,
  lon: 102430,
};

/**
 * Convert WGS84 lat/lon to local metres (origin at plot centre).
 * Returns [x, z] where +x is east, -z is north.
 */
export function toLocal(lat: number, lon: number): [number, number] {
  const x = (lon - ORIGIN.lon) * SCALE.lon;
  const z = -(lat - ORIGIN.lat) * SCALE.lat; // -z is north in Three.js
  return [x, z];
}

/**
 * Convert local metres back to WGS84 lat/lon.
 */
export function toWgs84(x: number, z: number): [number, number] {
  const lon = ORIGIN.lon + x / SCALE.lon;
  const lat = ORIGIN.lat - z / SCALE.lat;
  return [lat, lon];
}

/**
 * Convert a polyline of [lat, lon] pairs to local [x, z] pairs.
 */
export function polylineToLocal(coords: [number, number][]): [number, number][] {
  return coords.map(([lat, lon]) => toLocal(lat, lon));
}

/**
 * Bearing from plot centre to a point, in degrees (0 = north, 90 = east).
 */
export function bearingTo(x: number, z: number): number {
  const rad = Math.atan2(x, -z); // +x east, -z north
  return ((rad * 180) / Math.PI + 360) % 360;
}

/**
 * Distance from plot centre to a point, in metres.
 */
export function distanceTo(x: number, z: number): number {
  return Math.hypot(x, z);
}
