/**
 * HDRI environment map loading and time-of-day switching.
 * Uses RGBELoader for .hdr files and PMREMGenerator for environment maps.
 */
import { DataTexture, Texture, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { PMREMGenerator } from 'three';

/** HDRI assets for each time of day */
const HDRI_MAP: Record<number, string> = {
  0: 'kloppenheim_06_puresky.hdr',   // day: bright clear sky
  1: 'belfast_sunset_puresky.hdr',   // golden hour: warm sunset
  2: 'belfast_sunset_puresky.hdr',   // dusk: sunset with reduced intensity
  3: '', // night: use procedural sky only
};

export interface HDRIManager {
  /** Load and process HDRI for the given time of day (0=day, 1=golden, 2=dusk, 3=night) */
  load(tod: number, pmrem: PMREMGenerator, onComplete: (envMap: Texture | null) => void): void;
  /** Current HDRI intensity multiplier based on TOD */
  getIntensity(tod: number): number;
  /** Dispose all cached textures */
  dispose(): void;
}

export function createHDRIManager(_renderer: WebGLRenderer): HDRIManager {
  const loader = new RGBELoader();
  const cache = new Map<string, DataTexture>();
  const envCache = new Map<string, WebGLRenderTarget>();

  return {
    load(tod: number, pmrem: PMREMGenerator, onComplete: (envMap: Texture | null) => void) {
      const filename = HDRI_MAP[Math.min(tod, 3)] ?? '';
      
      // Night uses procedural sky only
      if (!filename) {
        onComplete(null);
        return;
      }

      const path = `${import.meta.env.BASE_URL}hdri/${filename}`;
      
      // Return cached environment map if available
      if (envCache.has(path)) {
        onComplete(envCache.get(path)!.texture);
        return;
      }

      // Load raw HDRI if not cached
      if (cache.has(path)) {
        const rt = pmrem.fromEquirectangular(cache.get(path)!);
        envCache.set(path, rt);
        onComplete(rt.texture);
        return;
      }

      loader.load(
        path,
        (texture) => {
          cache.set(path, texture);
          const rt = pmrem.fromEquirectangular(texture);
          envCache.set(path, rt);
          onComplete(rt.texture);
        },
        undefined,
        (error) => {
          console.warn('HDRI load failed:', error);
          onComplete(null);
        }
      );
    },

    getIntensity(tod: number): number {
      // Intensity adjustment per TOD
      switch (tod) {
        case 0: return 0.62;   // Day: sky fill well under the sun so form reads
        case 1: return 0.85;   // Golden hour: slightly reduced
        case 2: return 0.5;    // Dusk: half intensity
        case 3: return 0.1;    // Night: minimal
        default: return 1.0;
      }
    },

    dispose() {
      for (const tex of cache.values()) tex.dispose();
      for (const rt of envCache.values()) rt.dispose();
      cache.clear();
      envCache.clear();
    },
  };
}
