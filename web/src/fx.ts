/**
 * Visual-effect switches. Every V6 change to the look sits behind one token so it can be compared
 * with, or rolled back to, the V5 look: `?fx=none` disables all, `?fx=-trees,-people` disables some,
 * `?fx=name` adds an off-by-default one (`?fx=bloom`).
 */
const DEFAULT_ON = [
  'sun', 'halo', 'frame', 'panes', 'probe', 'blinds', 'band', 'lobby', 'shadow',
  'trees', 'people', 'ground', 'grade', 'fog', 'story',
  // V7: each new look is behind its own token so ?fx=none still returns the V5 render
  'wear', 'clouds', 'leafsss', 'facade', 'shafts',
  // V8: baked light, per-pane glazing, tower-fitted shadow, ground cover, cumulus layers, richer traffic
  'bake', 'glazing', 'fitshadow', 'scrub', 'cumulus', 'fleet',
  // Realism pass: less doubled ambient with a stronger sun, and darker, quieter foliage
  'balance', 'foliage',
  // Post passes, switchable so each can be compared and costed
  'gtao',
  // Matched against the architect's renders: fine broken cloud and blue glass neighbours
  'softsky', 'cityglass', 'sheen',
  // Diagnostic: opaque spandrel bands on the tower glass (?fx=-spandrel to test the banding cause)
  'spandrel',
  // Diagnostic: the white exoskeleton (members and ring beams); ?fx=-exo hides it
  'exo',
  // ArchViz: HDRI-based image-based lighting for photorealistic reflections
  'hdri',
] as const;
// PBR textures: enabled by default for desktop visual quality
// Add 'pbr' to this separate array and merge it into DEFAULT_ON to enable by default
const PBR_DEFAULT = ['pbr'] as const;
// `bloom` is off: at night it made no visible change, and at golden hour it hazed the sky, which is not an emitter.
// `exomat` is a test-only exoskeleton material (warmer, darker, rougher white); off until chosen.
const DEFAULT_OFF = ['bloom', 'exomat'] as const;
export type FxName = (typeof DEFAULT_ON)[number] | (typeof DEFAULT_OFF)[number] | (typeof PBR_DEFAULT)[number];

export function parseFx(search: string): (name: FxName) => boolean {
  const raw = (new URLSearchParams(search).get('fx') ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const none = raw.includes('none');
  const allDefaults = [...DEFAULT_ON, ...PBR_DEFAULT];
  const set = new Set<string>(none ? [] : allDefaults);
  for (const t of raw) {
    if (t === 'none') continue;
    if (t.startsWith('-')) set.delete(t.slice(1)); else set.add(t);
  }
  return (name) => set.has(name);
}

export const fx = parseFx(typeof location === 'undefined' ? '' : location.search);

/**
 * Exterior-realism glass variants, for controlled comparison: `?glass=a` is the V8 look, `b` a physically based
 * coated glass (neutral dark tint, real Fresnel, softer analytic lines), `c` adds the exoskeleton's contact shadow
 * and a matched spandrel, `d` adds controlled pane-to-pane variation. Default is `d` once chosen.
 */
export const glassVariant: 0 | 1 | 2 | 3 = (() => {
  const v = (typeof location === 'undefined' ? '' : (new URLSearchParams(location.search).get('glass') ?? 'd')).toLowerCase();
  return ({ a: 0, b: 1, c: 2, d: 3 } as const)[v as 'a' | 'b' | 'c' | 'd'] ?? 3;
})();
