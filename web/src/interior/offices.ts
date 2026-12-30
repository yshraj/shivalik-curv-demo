/**
 * Office registry and lazy-loading infrastructure for Sketchfab GLB offices.
 * Maps floor levels to GLB asset paths, loads GLBs with the shared Draco decoder,
 * and provides utilities to extract door pivots and wall collision segments from loaded models.
 */
import { Group, type Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { Seg } from './walk';

const DRACO_PATH = `${import.meta.env.BASE_URL}draco/`;

/** Map of level -> GLB path for floors that have Sketchfab office interiors. */
export const OFFICE_FLOORS: ReadonlyMap<number, string> = new Map([
  // Placeholder entries: add actual floor -> GLB mappings when assets are prepared
  // Example: [14, 'models/offices/level-14.glb'],
]);

/** Cache of loaded office GLBs keyed by level to avoid re-fetching. */
const officeCache = new Map<number, Group>();

/** Shared Draco decoder instance. */
let draco: DRACOLoader | null = null;
function getDraco(): DRACOLoader {
  return (draco ??= new DRACOLoader().setDecoderPath(DRACO_PATH));
}

/**
 * Load a Sketchfab office GLB for a floor level.
 * Returns a cached Group if already loaded, otherwise fetches and parses the GLB.
 * Throws if the level has no registered GLB or if loading fails.
 */
export async function loadOffice(level: number): Promise<Group> {
  const cached = officeCache.get(level);
  if (cached) {
    // Return a clone so each room gets its own instance
    return cached.clone();
  }

  const path = OFFICE_FLOORS.get(level);
  if (!path) {
    throw new Error(`No office GLB registered for level ${level}`);
  }

  const loader = new GLTFLoader().setDRACOLoader(getDraco());
  const url = `${import.meta.env.BASE_URL}${path}`;
  const gltf = await loader.loadAsync(url);
  
  // Store the original in cache
  officeCache.set(level, gltf.scene);
  
  // Return a clone for use
  return gltf.scene.clone();
}

/**
 * Extract door pivot Groups from a loaded office model.
 * Finds meshes whose names contain 'door' (case-insensitive) and returns their parent Groups
 * which serve as pivot points for door animation.
 */
export function extractDoors(group: Group): Group[] {
  const pivots: Group[] = [];
  
  group.traverse((object) => {
    if (object.name.toLowerCase().includes('door')) {
      // The pivot is typically the door's parent Group
      const parent = object.parent;
      if (parent && parent instanceof Group && !pivots.includes(parent)) {
        pivots.push(parent);
      } else if (object instanceof Group) {
        // The object itself may be the pivot
        pivots.push(object);
      }
    }
  });
  
  return pivots;
}

/**
 * Extract wall collision segments from a loaded office model.
 * Finds meshes whose names contain 'wall' (case-insensitive) and derives collision
 * line segments from their bounding boxes.
 */
export function extractWalls(group: Group): Seg[] {
  const segs: Seg[] = [];
  
  group.traverse((object) => {
    if (object.name.toLowerCase().includes('wall') && (object as Mesh).isMesh) {
      const mesh = object as Mesh;
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox;
      if (!box) return;
      
      // Apply world transform to get actual positions
      mesh.updateMatrixWorld(true);
      const min = box.min.clone().applyMatrix4(mesh.matrixWorld);
      const max = box.max.clone().applyMatrix4(mesh.matrixWorld);
      
      // Create collision segments from the wall's footprint (XZ plane)
      // Four edges of the bounding box projected onto the floor
      const corners = [
        { x: min.x, z: min.z },
        { x: max.x, z: min.z },
        { x: max.x, z: max.z },
        { x: min.x, z: max.z },
      ];
      
      for (let i = 0; i < 4; i++) {
        const a = corners[i];
        const b = corners[(i + 1) % 4];
        segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, on: true });
      }
    }
  });
  
  return segs;
}

/**
 * Check if a level has a registered Sketchfab office GLB.
 */
export function hasOffice(level: number): boolean {
  return OFFICE_FLOORS.has(level);
}

/**
 * Clear the office cache. Useful for memory management when leaving the walkthrough.
 */
export function clearOfficeCache(): void {
  officeCache.clear();
}
