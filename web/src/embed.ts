/**
 * Embed mode (`walkthrough.html?embed=1`): the walkthrough runs inside the website's hero as a
 * same-origin iframe. The page around it owns all visible controls; this module is the only surface
 * it talks to (`window.curvEmbed`), plus the reveal pass that paints live colour over the film's
 * last frame.
 */
import { LinearFilter, NoColorSpace, Texture, TextureLoader, Vector2 } from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export const embedded = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('embed') === '1';

export interface CurvEmbed {
  /** Resolves once the scene is fully settled and safe to reveal. Rejects if start-up fails. */
  ready: Promise<void>;
  /** Real start-up progress, 0..1. */
  progress(): number;
  /** What start-up is doing now. */
  stage(): string;
  /** The reveal is over: allow scrolling, show the controls. */
  start(): void;
  /** Closes the innermost open layer (panel, office walk, guided tour). False when there is nothing left to close. */
  escape(): boolean;
  /** Reset to the first stop in daylight, then pause rendering. */
  leave(): Promise<void>;
  pause(): void;
  resume(): void;
  /** Show the plate, then paint the live scene over it. `onStart` fires once the plate frame is on screen. */
  reveal(plateUrl: string, ms: number, onStart: () => void): Promise<void>;
}

// Screen-space paint front grown from the foot of the tower. Input is the finished sRGB frame, so the
// plate is sampled raw (no colour space) and both sides are mixed in the same space.
export function createRevealPass() {
  const pass = new ShaderPass({
    name: 'CurvReveal',
    uniforms: {
      tDiffuse: { value: null }, tPlate: { value: null }, uP: { value: 0 },
      uCover: { value: new Vector2(1, 1) }, uAspect: { value: 1 },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse, tPlate; uniform float uP, uAspect; uniform vec2 uCover; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
      float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * n(p); p *= 2.03; a *= 0.5; } return s; }
      void main(){
        vec4 live = texture2D(tDiffuse, vUv);
        vec3 plate = texture2D(tPlate, (vUv - 0.5) * uCover + 0.5).rgb;
        // the tower is centred; paint climbs it first (x distance weighted up) and then spreads out
        vec2 p = vec2((vUv.x - 0.5) * uAspect * 1.7, (vUv.y - 0.3) * 0.85);
        float d = length(p) + (fbm(vUv * vec2(uAspect, 1.0) * 5.0) - 0.47) * 0.55
                + (fbm(vUv * vec2(uAspect, 1.0) * 38.0) - 0.47) * 0.07;
        float far = length(vec2(uAspect * 0.85, 0.7)) + 0.35;
        float front = mix(-0.35, far, uP);
        float m = 1.0 - smoothstep(front - 0.09, front, d);
        float edge = m * (1.0 - m) * 4.0;             // wet edge: slightly richer colour on the front
        float l = dot(live.rgb, vec3(0.2126, 0.7152, 0.0722));
        vec3 c = clamp(mix(vec3(l), live.rgb, 1.0 + 0.5 * edge), 0.0, 1.0);
        gl_FragColor = vec4(mix(plate, c, m), 1.0);
      }`,
  });
  pass.enabled = false;
  return pass;
}

export async function loadPlate(url: string): Promise<Texture> {
  const t = await new TextureLoader().loadAsync(url);
  t.colorSpace = NoColorSpace;
  t.minFilter = LinearFilter;
  t.generateMipmaps = false;
  return t;
}

/** `object-fit: cover` as a UV scale around the centre. */
export function coverScale(plate: Texture, viewAspect: number, out: Vector2) {
  const img = plate.image as { width: number; height: number };
  const a = img.width / img.height;
  return viewAspect > a ? out.set(1, a / viewAspect) : out.set(viewAspect / a, 1);
}
