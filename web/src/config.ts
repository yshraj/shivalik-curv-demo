/** Device tiers. Mobile gets a cheaper scene; the tower geometry is identical on every tier. */
export interface Quality {
  mobile: boolean;
  dprMax: number;
  shadowMap: number;
  shadowExtent: number;
  treeRadius: number;
  treeSpacing: number;
  groundTex: number;
  nearTex: number;
  cloudOctaves: number;
  buildingRings: number;
  lamps: boolean;
  envSize: number;
  msaa: number;
  /** PBR texture resolution: 1024 desktop, 512 mobile */
  pbrTexSize: number;
  /** Enable detailed interior rendering: true desktop, false mobile */
  interiorDetail: boolean;
  /** Vegetation LOD level: 0=high, 1=medium, 2=low */
  vegetationLOD: number;
}

/** `forceMobile` picks the phone tier regardless of the screen (the mobile site's 3D view). */
export function detectQuality(forceMobile = false): Quality {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const mobile = forceMobile || coarse || Math.min(innerWidth, innerHeight) < 600;
  const dpr = window.devicePixelRatio || 1;
  if (mobile) {
    return {
      mobile, dprMax: Math.min(dpr, 1.5), shadowMap: 1024, shadowExtent: 200,
      treeRadius: 360, treeSpacing: 1.7, groundTex: 1024, nearTex: 1024, cloudOctaves: 3,
      buildingRings: 4, lamps: false, envSize: 128, msaa: 0,
      pbrTexSize: 512, interiorDetail: false, vegetationLOD: 2,
    };
  }
  return {
    mobile, dprMax: Math.min(dpr, 2), shadowMap: 2048, shadowExtent: 230,
    treeRadius: 540, treeSpacing: 1, groundTex: 2048, nearTex: 2048, cloudOctaves: 5,
    buildingRings: 6, lamps: true, envSize: 256, msaa: 4,
    pbrTexSize: 1024, interiorDetail: true, vegetationLOD: 0,
  };
}

/**
 * Tower reference frame (glTF metres, +Y up, ground y=0).
 *
 * The axis is the model origin: Blender builds CURV around the core centroid, and
 * the glTF Y-up conversion maps that to (0, *, 0). An earlier value of (-2, 4) came
 * from the GLB's bounding-box centre, which is pulled off-axis by the drop-off
 * canopy and the basement ramp, so every angular facade pattern was keyed to the
 * wrong centre. `radius` is the plate half-length plus the exoskeleton.
 */
export const TOWER = {
  cx: 0, cz: 0, height: 121.5, floorToFloor: 3.62, radius: 40,
};
