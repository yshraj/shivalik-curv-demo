/**
 * Far skyline silhouettes with aerial perspective.
 *
 * H4 from ROADMAP_v5.md: 2-3 impostor rings at real bearings 290-345° (NW cluster),
 * each ring fading more into fog. The tower (CURV) maintains highest local contrast
 * as the focal point.
 *
 * Reference: Research 3.1, curv_sunset_car_blur_027.jpg - distant towers fading to haze.
 */

import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, ShaderMaterial, Vector3,
} from 'three';
import { TOWER } from './config';

/**
 * Skyline ring configuration.
 * Each ring is at a different distance with decreasing contrast (more fog blend).
 */
interface SkylineRing {
  distance: number;      // metres from tower centre
  azStart: number;       // start bearing in degrees (0 = north, clockwise)
  azEnd: number;         // end bearing in degrees
  baseHeight: number;    // minimum building height
  maxHeight: number;     // maximum building height
  fogMix: number;        // 0 = solid, 1 = fully fogged
  segments: number;      // number of silhouette segments
}

const RINGS: SkylineRing[] = [
  // Ring 1: closest (~800m), darkest silhouettes, most detail
  { distance: 800, azStart: 285, azEnd: 350, baseHeight: 25, maxHeight: 85, fogMix: 0.45, segments: 18 },
  // Ring 2: middle (~1200m), lighter, less detail
  { distance: 1200, azStart: 280, azEnd: 355, baseHeight: 20, maxHeight: 70, fogMix: 0.65, segments: 14 },
  // Ring 3: farthest (~1800m), nearly fog color, minimal detail
  { distance: 1800, azStart: 275, azEnd: 360, baseHeight: 15, maxHeight: 55, fogMix: 0.82, segments: 10 },
];

/**
 * Simple seeded PRNG for consistent skyline shapes.
 */
function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

/**
 * Generate a skyline silhouette strip as a geometry.
 * The strip is a series of quads representing building silhouettes.
 */
function generateSkylineGeometry(ring: SkylineRing, seed: number): BufferGeometry {
  const rng = seededRandom(seed);
  const positions: number[] = [];
  const uvs: number[] = [];
  const fogMixAttrib: number[] = [];

  const azRange = ring.azEnd - ring.azStart;
  const azStep = azRange / ring.segments;

  for (let i = 0; i < ring.segments; i++) {
    const azDeg = ring.azStart + i * azStep + rng() * azStep * 0.3;
    const azNext = azDeg + azStep * (0.6 + rng() * 0.35);

    // Convert bearing to radians (0° = north = -z, clockwise)
    const az1 = ((azDeg - 90) * Math.PI) / 180;
    const az2 = ((azNext - 90) * Math.PI) / 180;

    // Distance with slight variation
    const dist = ring.distance * (0.92 + rng() * 0.16);

    // Building height with variation and clustering
    const heightFactor = 0.3 + rng() * 0.7;
    const height = ring.baseHeight + heightFactor * (ring.maxHeight - ring.baseHeight);

    // Silhouette can have setbacks (stepped profile)
    const hasSetback = rng() > 0.65;
    const setbackHeight = hasSetback ? height * (0.5 + rng() * 0.3) : height;
    const setbackInset = hasSetback ? 0.15 + rng() * 0.15 : 0;

    // Calculate world positions
    const x1 = TOWER.cx + Math.cos(az1) * dist;
    const z1 = TOWER.cz + Math.sin(az1) * dist;
    const x2 = TOWER.cx + Math.cos(az2) * dist;
    const z2 = TOWER.cz + Math.sin(az2) * dist;

    // Ground level (slight variation for terrain)
    const groundY = -2 + rng() * 4;

    // Main building quad
    // Bottom-left, bottom-right, top-right, top-left (two triangles)
    if (hasSetback) {
      // Lower portion (wider)
      positions.push(
        x1, groundY, z1,
        x2, groundY, z2,
        x2, setbackHeight, z2,
        x1, groundY, z1,
        x2, setbackHeight, z2,
        x1, setbackHeight, z1,
      );
      uvs.push(0, 0, 1, 0, 1, 0.5, 0, 0, 1, 0.5, 0, 0.5);

      // Upper portion (narrower, inset)
      const insetX1 = x1 + (x2 - x1) * setbackInset;
      const insetZ1 = z1 + (z2 - z1) * setbackInset;
      const insetX2 = x2 - (x2 - x1) * setbackInset;
      const insetZ2 = z2 - (z2 - z1) * setbackInset;
      positions.push(
        insetX1, setbackHeight, insetZ1,
        insetX2, setbackHeight, insetZ2,
        insetX2, height, insetZ2,
        insetX1, setbackHeight, insetZ1,
        insetX2, height, insetZ2,
        insetX1, height, insetZ1,
      );
      uvs.push(0, 0.5, 1, 0.5, 1, 1, 0, 0.5, 1, 1, 0, 1);

      // Fog mix for all 12 vertices
      for (let v = 0; v < 12; v++) fogMixAttrib.push(ring.fogMix);
    } else {
      // Single quad
      positions.push(
        x1, groundY, z1,
        x2, groundY, z2,
        x2, height, z2,
        x1, groundY, z1,
        x2, height, z2,
        x1, height, z1,
      );
      uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);

      for (let v = 0; v < 6; v++) fogMixAttrib.push(ring.fogMix);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setAttribute('aFogMix', new BufferAttribute(new Float32Array(fogMixAttrib), 1));
  geo.computeVertexNormals();

  return geo;
}

/**
 * Vertex shader for skyline silhouettes.
 */
const skylineVert = /* glsl */ `
attribute float aFogMix;
varying float vFogMix;
varying float vHeight;
varying vec2 vUv;

void main() {
  vFogMix = aFogMix;
  vHeight = position.y;
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * Fragment shader for skyline silhouettes.
 * Blends building color toward fog color based on distance ring and height.
 * Adds subtle height-based fog gradient (aerial perspective).
 */
const skylineFrag = /* glsl */ `
precision highp float;

uniform vec3 uBuildingColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uSunDir;
uniform float uSunScatter;

varying float vFogMix;
varying float vHeight;
varying vec2 vUv;

void main() {
  // Base building silhouette color (dark, low contrast)
  vec3 baseColor = uBuildingColor;

  // Height-based aerial perspective: higher = more fog
  float heightFog = smoothstep(0.0, 120.0, vHeight) * 0.25;

  // Combine ring fog with height fog
  float totalFog = clamp(vFogMix + heightFog, 0.0, 0.95);

  // Sun in-scatter: warm tint when looking toward sun
  vec3 scatteredFog = mix(uFogColor, uFogColor * vec3(1.08, 1.02, 0.96), uSunScatter * 0.3);

  // Final color blend
  vec3 color = mix(baseColor, scatteredFog, totalFog);

  // Subtle vertical gradient (darker at base, lighter at top due to sky reflection)
  color *= 0.92 + vUv.y * 0.08;

  gl_FragColor = vec4(color, 1.0);
  // no-ops when rendering to the desktop composer's linear target; needed when drawing straight to the screen (mobile)
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface Skyline {
  group: Group;
  uniforms: {
    uBuildingColor: { value: Color };
    uFogColor: { value: Color };
    uFogDensity: { value: number };
    uSunDir: { value: Vector3 };
    uSunScatter: { value: number };
  };
  /**
   * Update skyline colors to match current time of day.
   * @param fogColor Current fog/haze color from tod.ts
   * @param sunDir Current sun direction
   * @param night Night intensity (0-1)
   */
  update(fogColor: Color, sunDir: Vector3, night: number): void;
  dispose(): void;
}

/**
 * Build the far skyline silhouette group.
 *
 * Creates 2-3 rings of building silhouettes at increasing distances,
 * each ring fading more into atmospheric haze.
 */
export function buildSkyline(): Skyline {
  const group = new Group();
  group.name = 'far_skyline';

  const uniforms = {
    uBuildingColor: { value: new Color('#4a5560') },
    uFogColor: { value: new Color('#bdd0e6') },
    uFogDensity: { value: 0.00066 },
    uSunDir: { value: new Vector3(0, 1, 0) },
    uSunScatter: { value: 0 },
  };

  const material = new ShaderMaterial({
    vertexShader: skylineVert,
    fragmentShader: skylineFrag,
    uniforms,
    side: DoubleSide,
    transparent: false,
    depthWrite: true,
    fog: false, // We handle fog manually for aerial perspective control
  });

  const disposables: { dispose(): void }[] = [material];

  // Generate each ring with a different seed
  RINGS.forEach((ring, index) => {
    const geo = generateSkylineGeometry(ring, 42 + index * 137);
    const mesh = new Mesh(geo, material);
    mesh.frustumCulled = false; // Skyline is always visible at horizon
    mesh.renderOrder = -5 + index; // Render behind most scene objects
    group.add(mesh);
    disposables.push(geo);
  });

  return {
    group,
    uniforms,
    update(fogColor: Color, sunDir: Vector3, night: number) {
      uniforms.uFogColor.value.copy(fogColor);
      uniforms.uSunDir.value.copy(sunDir);

      // Building silhouettes get darker/bluer at night
      const dayColor = new Color('#4a5560');
      const nightColor = new Color('#1a2a3a');
      uniforms.uBuildingColor.value.lerpColors(dayColor, nightColor, night);

      // Sun scatter effect (warm haze during golden hour)
      const sunHeight = sunDir.y;
      uniforms.uSunScatter.value = Math.max(0, 1 - Math.abs(sunHeight) * 5) * (1 - night);
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
