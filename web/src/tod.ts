import { Color } from 'three';
import { fx } from './fx';

export interface TodState {
  sunAz: number; sunEl: number; sunColor: Color; sunInt: number;
  hemiSky: Color; hemiGround: Color; hemiInt: number;
  fog: Color; fogDensity: number; exposure: number;
  zenith: Color; horizon: Color; cloudLit: Color; cloudShade: Color;
  cover: number; stars: number; glow: number; lamp: number; envInt: number; disc: number;
  night: number; bloom: number; aoInt: number; facadeWash: Color; washInt: number;
  /** H4: High-altitude cirrus cloud coverage (0-1). */
  cirrus: number;
  /** M2: Cloud shadow strength for ground/buildings (0-1). Daytime only. */
  cloudShadow: number;
  /** H7: Traffic density factor (0-1). 1.0 at day, 0.3 at night. */
  trafficDensity: number;
  /** V6 G0: multiplier on the tower glass environment reflection. */
  glassEnv: number;
}

type Spec = {
  sunAz: number; sunEl: number; sunColor: string; sunInt: number;
  hemiSky: string; hemiGround: string; hemiInt: number;
  fog: string; fogDensity: number; exposure: number;
  zenith: string; horizon: string; cloudLit: string; cloudShade: string;
  cover: number; stars: number; glow: number; lamp: number; envInt: number; disc: number;
  night: number; bloom: number; aoInt: number; facadeWash: string; washInt: number;
  /** H4: High-altitude cirrus cloud coverage (0-1). */
  cirrus: number;
  /** M2: Cloud shadow strength (0-1). */
  cloudShadow: number;
  /** H7: Traffic density (0-1). */
  trafficDensity: number;
  glassEnv: number;
};

/**
 * Four keyframes: 0 daylight, 1 golden hour, 2 blue hour, 3 night.
 *
 * Authored against the INI reference set: `01_overall_exterior` for daylight and
 * golden hour, `07_lighting/curv_night_blue_hour_trails_025.jpg` for blue hour and
 * `curv_blue_hour_road_026.jpg` for night. The defining property of all four
 * references is strong aerial perspective - the second row of buildings is already
 * half dissolved - so `fogDensity` is deliberately high and `fog` is the same hue
 * as the sky at the horizon, which is what makes the haze read as distance rather
 * than as a grey wash.
 *
 * `washInt` drives the architectural uplighting on the white exoskeleton. In the
 * night reference the frame is washed warm-white from below; it is not emissive.
 *
 * H4: `cirrus` controls high-altitude wispy cloud coverage.
 * M2: `cloudShadow` controls ground/building cloud shadow strength (daytime only).
 * H7: `trafficDensity` controls how many cars are visible (busy day, sparse night).
 */
const SPECS: Spec[] = [
  {
    sunAz: 228, sunEl: 32, sunColor: '#fff0d6', sunInt: 3.5,
    hemiSky: '#a9c6ea', hemiGround: '#6c685a', hemiInt: 0.55,
    fog: '#b3c8e2', fogDensity: 0.00048, exposure: 0.88,
    zenith: '#2468bd', horizon: '#b6cde8', cloudLit: '#ffffff', cloudShade: '#aab8c9',
    cover: 0.44, stars: 0, glow: 0, lamp: 0, envInt: 1.0, disc: 1, night: 0,
    bloom: 0.1, aoInt: 1.0, facadeWash: '#ffe9c8', washInt: 0,
    cirrus: 0.55, cloudShadow: 0.22, trafficDensity: 1.0, glassEnv: 1.55,  // H4, M2, H7: busy daytime
  },
  {
    sunAz: 276, sunEl: 6.5, sunColor: '#ffb066', sunInt: 5.4,
    hemiSky: '#9fb3d8', hemiGround: '#7a6553', hemiInt: 0.6,
    // V5-022: 0.00096 dissolved everything past 600 m into beige; 0.00074 keeps the haze but lets the road network read
    fog: '#d3bba4', fogDensity: 0.0006, exposure: 0.92,
    zenith: '#4c7ab6', horizon: '#f7d3a6', cloudLit: '#ffd4a4', cloudShade: '#8d8098',
    cover: 0.5, stars: 0, glow: 0.12, lamp: 0.25, envInt: 0.95, disc: 1, night: 0.25,
    bloom: 0.22, aoInt: 0.9, facadeWash: '#ffe2bb', washInt: 0.1,
    cirrus: 0.65, cloudShadow: 0.18, trafficDensity: 0.85, glassEnv: 2.0,  // H4, M2, H7: golden hour still busy
  },
  {
    sunAz: 291, sunEl: 1.2, sunColor: '#d08a50', sunInt: 0.7,
    // V5-023: blue hour is a cool, low-saturation light with warmth left on the western horizon, not a
    // saturated royal-blue field; ground fill is darker so lamps and windows carry the image
    hemiSky: '#4d5f8f', hemiGround: '#1f2230', hemiInt: 0.75,
    fog: '#5a6386', fogDensity: 0.00092, exposure: 1.1,
    zenith: '#1c3270', horizon: '#b48f86', cloudLit: '#a99aae', cloudShade: '#3a4268',
    cover: 0.42, stars: 0.25, glow: 0.78, lamp: 0.85, envInt: 0.85, disc: 0.0, night: 0.7,
    bloom: 0.34, aoInt: 0.7, facadeWash: '#ffe0b8', washInt: 0.32,
    cirrus: 0.45, cloudShadow: 0.06, trafficDensity: 0.55, glassEnv: 1.35,  // H4, M2, H7: blue hour winding down
  },
  {
    sunAz: 104, sunEl: 34, sunColor: '#8aa0e0', sunInt: 0.2,
    // night: near-black navy zenith, a faint sodium/LED glow over the city at the horizon
    hemiSky: '#33446e', hemiGround: '#181a24', hemiInt: 0.8,
    fog: '#1a2034', fogDensity: 0.00092, exposure: 1.2,
    zenith: '#070c22', horizon: '#3a3a4e', cloudLit: '#4a4c66', cloudShade: '#141a30',
    cover: 0.4, stars: 0.35, glow: 1, lamp: 1, envInt: 0.75, disc: 0.0, night: 1,
    bloom: 0.38, aoInt: 0.55, facadeWash: '#ffe0b8', washInt: 0.5,
    cirrus: 0.35, cloudShadow: 0.0, trafficDensity: 0.3, glassEnv: 1.0,  // H4, M2, H7: sparse night traffic
  },
];

// V6 look changes, each behind its own switch so `?fx=none` restores the V5 keyframes exactly.
// V8 (fx 'cumulus'): the golden-hour cloud shade was a lilac (#8d8098) that tinted the whole sky
// pink; a neutral warm grey and a cream lit side read as a natural golden sky. Other keyframes unchanged.
if (fx('cumulus')) Object.assign(SPECS[1], { cloudShade: '#a59c9a', cloudLit: '#fff0dc' });
// L1: a south-south-east day sun rakes the curved west face the hero stop looks at.
if (fx('sun')) SPECS[0].sunAz = 170;
// L3: a neutral warm-white wash keeps the frame reading white at blue hour and night.
if (fx('frame')) {
  Object.assign(SPECS[2], { facadeWash: '#fff1e2', washInt: 0.55 });
  Object.assign(SPECS[3], { facadeWash: '#fff1e2', washInt: 0.72 });
}

// The hemisphere light and the sky environment map both supply ambient light, which flattened every
// surface. Keep the environment as the ambient source and give the lost level back to the sun.
if (fx('balance')) {
  Object.assign(SPECS[0], { hemiInt: 0.12, envInt: 0.85, sunInt: 4.6 });
  Object.assign(SPECS[1], { hemiInt: 0.2, sunInt: 5.8 });
}

export const TOD_COUNT = SPECS.length;

/**
 * Exposure gain per tone-mapping curve, so ACES, AgX and Neutral can be compared at equal
 * brightness (iteration 1, `?tm=aces|agx|neutral`). `night` is applied in proportion to
 * the keyframe's `night` value. ACES in three.js pre-multiplies by 1/0.6; AgX and Neutral
 * do not, so they start brighter. PROVISIONAL: tuned by eye against the INI renders.
 */
export const TM_GAIN: Record<string, { day: number; night: number }> = {
  aces: { day: 1, night: 1 },
  agx: { day: 1.2, night: 1.1 },
  neutral: { day: 1.3, night: 1.4 },
};

const NUM: (keyof Spec)[] = ['sunAz', 'sunEl', 'sunInt', 'hemiInt', 'fogDensity', 'exposure', 'cover', 'stars', 'glow', 'lamp', 'envInt', 'disc', 'night', 'bloom', 'aoInt', 'washInt', 'cirrus', 'cloudShadow', 'trafficDensity', 'glassEnv'];
const COL: (keyof Spec)[] = ['sunColor', 'hemiSky', 'hemiGround', 'fog', 'zenith', 'horizon', 'cloudLit', 'cloudShade', 'facadeWash'];

const parsed = SPECS.map((s) => {
  const c: Record<string, Color> = {};
  for (const k of COL) c[k as string] = new Color(s[k] as string);
  return c;
});

export function makeState(): TodState {
  const o = {} as Record<string, unknown>;
  for (const k of NUM) o[k] = 0;
  for (const k of COL) o[k] = new Color();
  return o as unknown as TodState;
}

/** t in [0, TOD_COUNT-1]. Smooth between neighbouring keyframes. */
export function sampleTod(t: number, out: TodState): TodState {
  const top = SPECS.length - 1;
  const tt = Math.min(top, Math.max(0, t));
  const i = Math.min(top - 1, Math.floor(tt));
  const f = tt - i;
  const s = f * f * (3 - 2 * f);
  const a = SPECS[i], b = SPECS[i + 1];
  const rec = out as unknown as Record<string, number | Color>;
  for (const k of NUM) rec[k as string] = (a[k] as number) + ((b[k] as number) - (a[k] as number)) * s;
  for (const k of COL) (rec[k as string] as Color).lerpColors(parsed[i][k as string], parsed[i + 1][k as string], s);
  return out;
}

/**
 * H7: Convert continuous timeOfDay scalar (0-1) to keyframe index (0-3).
 *
 * 0.0 = daylight (keyframe 0)
 * 0.33 = golden hour (keyframe 1)
 * 0.67 = blue hour (keyframe 2)
 * 1.0 = night (keyframe 3)
 *
 * This allows motion systems (traffic, clouds) to use a continuous clock
 * while the UI keeps the 4 radio buttons as discrete presets.
 */
export function timeOfDayToKeyframe(t: number): number {
  return Math.max(0, Math.min(TOD_COUNT - 1, t * (TOD_COUNT - 1)));
}

/**
 * H7: Convert keyframe index (0-3) back to continuous timeOfDay (0-1).
 */
export function keyframeToTimeOfDay(k: number): number {
  return k / (TOD_COUNT - 1);
}
