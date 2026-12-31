/**
 * PBR texture loading system with quality-tier support.
 * 
 * Uses CC0 textures from AmbientCG/Poly Haven. All textures are preprocessed
 * to 1K WebP for desktop, with 512 px copies in <set>/512 for phones.
 */
import {
  LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping,
  SRGBColorSpace, Texture, TextureLoader,
} from 'three';
import type { Quality } from './config';

const BASE_PATH = `${import.meta.env.BASE_URL}textures/`;

export interface TextureSet {
  color: Texture;
  normal: Texture;
  roughness: Texture;
}

export interface TextureManager {
  /** Load a named texture set (concrete, paving, asphalt, metal). Returns cached if already loaded. */
  load(name: string, tileSize?: number): Promise<TextureSet>;
  /** Get a cached texture set synchronously (returns undefined if not loaded). */
  get(name: string): TextureSet | undefined;
  /** Dispose all loaded textures. */
  dispose(): void;
}

/** Configure a texture for PBR use: proper wrapping, filtering, colorspace. */
function configurePBRTexture(tex: Texture, isColor: boolean, tileSize: number) {
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? SRGBColorSpace : NoColorSpace;
  // Set repeat based on a typical architectural scale (4m tile)
  tex.repeat.set(tileSize, tileSize);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create a texture manager that loads PBR texture sets.
 * @param quality Device quality tier for texture resolution selection
 */
export function createTextureManager(quality: Quality): TextureManager {
  const loader = new TextureLoader();
  const cache = new Map<string, TextureSet>();
  const pending = new Map<string, Promise<TextureSet>>();
  const texSize = quality.pbrTexSize; // 1024 desktop, 512 mobile

  async function loadTexture(url: string, isColor: boolean, tileSize: number): Promise<Texture> {
    return new Promise((resolve, reject) => {
      loader.load(
        url,
        (tex) => {
          // Downscale texture if source is larger than quality tier allows
          if (tex.image && (tex.image.width > texSize || tex.image.height > texSize)) {
            const canvas = document.createElement('canvas');
            const scale = texSize / Math.max(tex.image.width, tex.image.height);
            canvas.width = Math.round(tex.image.width * scale);
            canvas.height = Math.round(tex.image.height * scale);
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(tex.image, 0, 0, canvas.width, canvas.height);
            // Three.js accepts canvas as a valid image source
            tex.image = canvas as unknown as HTMLImageElement;
            tex.needsUpdate = true;
          }
          resolve(configurePBRTexture(tex, isColor, tileSize));
        },
        undefined,
        () => reject(new Error(`Failed to load texture: ${url}`)),
      );
    });
  }

  async function loadSet(name: string, tileSize: number): Promise<TextureSet> {
    // Phones fetch pre-sized 512 px copies rather than downloading 1K and shrinking it.
    const dir = `${BASE_PATH}${name}/${texSize <= 512 ? '512/' : ''}`;
    const [color, normal, roughness] = await Promise.all([
      loadTexture(`${dir}color.webp`, true, tileSize),
      loadTexture(`${dir}normal.webp`, false, tileSize),
      loadTexture(`${dir}roughness.webp`, false, tileSize),
    ]);
    return { color, normal, roughness };
  }

  return {
    async load(name: string, tileSize = 1) {
      // Return cached
      const cached = cache.get(name);
      if (cached) return cached;

      // Return pending if loading
      let p = pending.get(name);
      if (p) return p;

      // Start loading
      p = loadSet(name, tileSize);
      pending.set(name, p);

      try {
        const set = await p;
        cache.set(name, set);
        pending.delete(name);
        return set;
      } catch (err) {
        pending.delete(name);
        throw err;
      }
    },

    get(name: string) {
      return cache.get(name);
    },

    dispose() {
      for (const set of cache.values()) {
        set.color.dispose();
        set.normal.dispose();
        set.roughness.dispose();
      }
      cache.clear();
      pending.clear();
    },
  };
}

/** Singleton texture manager, created on first use. */
let manager: TextureManager | null = null;

export function getTextureManager(quality: Quality): TextureManager {
  if (!manager) manager = createTextureManager(quality);
  return manager;
}

/** Preload common textures in the background. */
export async function preloadTextures(quality: Quality): Promise<void> {
  const mgr = getTextureManager(quality);
  await Promise.all([
    mgr.load('concrete', 0.25),  // 4m tile -> 0.25 repeat per metre
    mgr.load('paving', 0.5),     // 2m tile
    mgr.load('asphalt', 0.33),   // 3m tile
    mgr.load('metal', 1),        // 1m tile
  ]);
}
