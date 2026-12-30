/**
 * Sun, sky, ambient fill, fog, image-based lighting and shadows for one scene. The desktop site and
 * the mobile 3D view both use this, so a lighting change reaches both.
 */
import {
  Color, DirectionalLight, FogExp2, HemisphereLight, PointLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PlaneGeometry,
  PMREMGenerator, Scene, Texture, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { setBakeLight } from './bake';
import { TOWER, type Quality } from './config';
import type { Context } from './context';
import { fx, glassVariant } from './fx';
import { createHDRIManager, type HDRIManager } from './hdri';
import { Sky } from './sky';
import { buildSkyline } from './skyline';
import { makeState, sampleTod, TM_GAIN } from './tod';
import type { Tower } from './tower';

/** Radiance multiplier for the unlit env-probe ground: sunlit paving reflects roughly sun-lit irradiance, not hemisphere ambient. */
function groundRadiance(st: { sunInt: number; hemiInt: number; night: number }): number {
  return (1.2 + st.sunInt * 0.35 + st.hemiInt) * (1 - 0.9 * st.night);
}

export function createLighting(renderer: WebGLRenderer, scene: Scene, q: Quality, toneMap = 'aces') {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  scene.fog = new FogExp2(0xc4d4e1, 0.0003);

  const sky = new Sky(q.cloudOctaves);
  scene.add(sky.mesh);
  const skyline = buildSkyline(); // H4: far silhouettes with aerial perspective
  scene.add(skyline.group);

  const sun = new DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  // S1: the shadow map is static and redrawn only on a time-of-day change, so desktop can afford 4096
  const shadowSize = fx('shadow') && !q.mobile ? Math.max(4096, q.shadowMap) : q.shadowMap;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  // ArchViz: tighter shadow camera bounds focused on tower + immediate surroundings
  // This improves shadow resolution by reducing wasted coverage area
  const E = q.shadowExtent;
  const tightE = q.mobile ? E : E * 0.85; // Tighter bounds on desktop for sharper shadows
  Object.assign(sun.shadow.camera, { left: -tightE, right: tightE, top: tightE, bottom: -tightE, near: 10, far: 1400 });
  // ArchViz: improved shadow bias for clean contact shadows without peter-panning
  sun.shadow.bias = -0.00018; // Slightly reduced to minimize shadow acne
  // V7: PCF taps scale with radius, so the penumbra softens at no extra cost
  if (fx('shadow')) sun.shadow.radius = q.mobile ? 1.6 : 2.2; // Softer penumbra for realism
  sun.shadow.normalBias = 0.22; // Slightly reduced for sharper contact
  sun.target.position.set(TOWER.cx, 40, TOWER.cz);
  scene.add(sun, sun.target);
  const hemi = new HemisphereLight(0xbcd6f0, 0x8b8777, 1);
  scene.add(hemi);
  // Warm landscape uplighting round the podium, so the forecourt and tower foot are not black
  // after dark (one light on phones, three on desktop). Hidden while unlit so daylight pays nothing;
  const coarse = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
  const forecourt = (coarse ? [0.8] : [0.4, 2.5, 4.6]).map((a) => {
    const l = new PointLight(0xffc98a, 0, 70, 1.6);
    l.position.set(Math.cos(a) * 34, 5, Math.sin(a) * 34);
    scene.add(l);
    return l;
  });

  // lightweight ground that exists from the first frame; the detailed city replaces its look when it arrives
  const baseGround = new Mesh(new PlaneGeometry(14000, 14000), new MeshStandardMaterial({ color: new Color('#aaa291'), roughness: 1 }));
  baseGround.rotation.x = -Math.PI / 2;
  baseGround.position.y = -0.2;
  baseGround.receiveShadow = true;
  scene.add(baseGround);

  // image-based lighting from the live sky (procedural fallback)
  const pmrem = new PMREMGenerator(renderer);
  const envScene = new Scene();
  envScene.add(sky.envMesh);
  // Without a floor the probe reflects sky in every direction, so glass lights up
  // from below and loses the dark lower half that real curtain wall always has.
  // V9: unlit, so the reflected ground has real radiance. The old lit floor had no lights in the env scene and
  // rendered black, which is why the lower curtain wall mirrored a black void instead of sunlit ground.
  const envFloorMat = new MeshBasicMaterial({ color: new Color('#6d6a60') });
  const envFloor = new Mesh(new PlaneGeometry(400, 400), envFloorMat);
  envFloor.rotation.x = -Math.PI / 2;
  envFloor.position.y = -6;
  envScene.add(envFloor);
  let envRT: WebGLRenderTarget | null = null;

  // HDRI-based IBL for ArchViz-quality reflections (when ?fx=hdri is enabled)
  const hdriManager: HDRIManager | null = fx('hdri') && !q.mobile ? createHDRIManager(renderer) : null;
  let currentHdriEnv: Texture | null = null;
  let lastHdriTod = -1;

  const st = makeState();
  const sunDir = new Vector3();

  /** Rebuild environment from procedural sky (fallback or night) */
  function rebuildProceduralEnv() {
    const next = pmrem.fromScene(envScene, 0, 0.1, 100, { size: q.envSize });
    scene.environment = next.texture;
    envRT?.dispose();
    envRT = next;
  }

  return {
    sky, skyline, sun, hemi, baseGround, pmrem, st, sunDir, hdriManager,
    get envRT() { return envRT; },
    rebuildEnv() {
      rebuildProceduralEnv();
    },
    /** Update HDRI environment for the current TOD. Call after apply() when TOD changes. */
    updateHdriEnv(todIndex: number) {
      if (!hdriManager) {
        rebuildProceduralEnv();
        return;
      }

      // Skip if same TOD and HDRI already loaded
      const roundedTod = Math.floor(todIndex);
      if (roundedTod === lastHdriTod && currentHdriEnv) return;

      hdriManager.load(roundedTod, pmrem, (envMap) => {
        if (envMap) {
          // Apply HDRI environment with TOD-based intensity
          scene.environment = envMap;
          scene.environmentIntensity = st.envInt * hdriManager.getIntensity(roundedTod);
          currentHdriEnv = envMap;
          lastHdriTod = roundedTod;
        } else {
          // Fall back to procedural for night or on HDRI load failure
          rebuildProceduralEnv();
          currentHdriEnv = null;
          lastHdriTod = roundedTod;
        }
      });
    },
    /** Apply time of day `t` (0 day .. 3 night). The environment map is rebuilt by the caller. */
    apply(t: number, tower: Tower | null, ctx: Context | null) {
      sampleTod(t, st);
      const az = (st.sunAz * Math.PI) / 180, el = (st.sunEl * Math.PI) / 180;
      sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
      sun.position.copy(sun.target.position).addScaledVector(sunDir, 600);
      sun.color.copy(st.sunColor);
      sun.intensity = st.sunInt;
      hemi.color.copy(st.hemiSky); hemi.groundColor.copy(st.hemiGround); hemi.intensity = st.hemiInt;
      (scene.fog as FogExp2).color.copy(st.fog);
      (scene.fog as FogExp2).density = st.fogDensity;
      const gain = TM_GAIN[toneMap];
      renderer.toneMappingExposure = st.exposure * (gain.day + (gain.night - gain.day) * st.night);
      // Apply HDRI intensity if using HDRI, otherwise use procedural envInt
      if (hdriManager && currentHdriEnv) {
        scene.environmentIntensity = st.envInt * hdriManager.getIntensity(Math.floor(t));
      } else {
        scene.environmentIntensity = st.envInt;
      }
      sky.set(sunDir, st);
      envFloorMat.color.copy(st.hemiGround).lerp(st.fog, 0.35).multiplyScalar(glassVariant === 0 ? 1 : groundRadiance(st));
      tower?.setNight(st.glow, st.washInt, st.facadeWash);
      // golden: a low sun before night takes over
      tower?.setSun(renderer, sunDir, Math.min(1, Math.max(0, (30 - st.sunEl) / 22)) * (1 - st.night));
      ctx?.setNight(st.glow, st.lamp);
      for (const l of forecourt) { l.intensity = st.lamp * 220; l.visible = st.lamp > 0.01; }
      skyline.update(st.fog, sunDir, st.night);
      skyline.uniforms.uFogDensity.value = st.fogDensity;
      setBakeLight(sunDir.y, st.night);
      renderer.shadowMap.needsUpdate = true;
    },
  };
}
