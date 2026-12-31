/**
 * Eager entry for the floor walkthrough. Picking, the floor panel and the overlay load with the page. The
 * walkthrough itself (`./interior`, the chunk `interior-*.js`) is imported on the first Enter and never before.
 * See INTEGRATION.md in this folder for the lines main.ts needs.
 */
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import type { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import type { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import type { PerspectiveCamera, Object3D, Scene, WebGLRenderer } from 'three';
import type { TodState } from '../tod';
import { createFloorPanel, createInteriorUi, type FloorPanel, type InteriorUi } from '../floorPanel';
import { installPick, type Picker } from '../pick';
import type { Room } from './interior';
import { makeLib, type InteriorLib } from './lib';

export interface InteriorDeps {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  composer: EffectComposer;
  /** The RenderPass that draws `scene` in the composer chain (its `scene` and `camera` are swapped while inside). */
  renderPass: RenderPass;
  /** GTAO pass, or null on mobile. Its scene and camera follow the walkthrough. */
  gtao: GTAOPass | null;
  canvas: HTMLCanvasElement;
  /** The tower group, hidden for the window-view capture. */
  getTower: () => Object3D | null;
  /** The shared daylight state object (main.ts `st`). Read every frame, so it is never copied. */
  tod: TodState;
  /** Quality tier: mobile or low quality uses smaller captures and fewer lights. */
  lowQuality: boolean;
  /** prefers-reduced-motion: no fly-in and no animated fades or doors. */
  reduce: boolean;
}

export interface Interior {
  /** Call once per frame before the camera update. Returns true while the walkthrough owns the camera. */
  update(dt: number): boolean;
  /** Pass the daylight state object again if main.ts replaces it. Optional: state is read every frame. */
  setTod(state: TodState): void;
  /** Start the walk to a floor (1..31, not 3 or the refuge band). Loads the chunk on first use. */
  enter(level: number): void;
  /** Leave the walkthrough and return to the tower view. */
  exit(): void;
  /** Close the floor panel and drop a walk that has not started yet. */
  reset(): void;
  /** 'idle' | 'flying' | 'inside' | 'leaving' */
  readonly state: string;
  /** True while the walkthrough owns input or the camera. */
  readonly inside: boolean;
  dispose(): void;
}

export function installInterior(deps: InteriorDeps): Interior {
  let tod = deps.tod;
  let room: Room | null = null;
  let loading: Promise<Room> | null = null;
  let pendingLevel: number | null = null;
  let disposed = false;
  const lib: InteriorLib = makeLib();

  let panel: FloorPanel | null = null;
  let ui: InteriorUi | null = null;
  let pick: Picker | null = null;

  const enterFromPanel = (level: number) => {
    pick?.select(null);
    panel?.hide();
    enter(level);
  };
  ui = createInteriorUi(() => exit());
  panel = createFloorPanel({
    onEnter: enterFromPanel,
    onStep: (d) => pick?.step(d),
    onClose: () => pick?.select(null),
  });
  pick = installPick({
    canvas: deps.canvas, camera: deps.camera, scene: deps.scene, getTower: deps.getTower, panel,
    active: () => !inside(),
  });

  const inside = () => !!room && room.state !== 'idle';

  function load(): Promise<Room> {
    return (loading ??= import('./interior').then((m) => {
      const r = new m.Room(deps, ui!, lib);
      room = r;
      if (disposed) r.destroy(); // the page let go of the walkthrough while its code was loading
      return r;
    }));
  }

  function enter(level: number) {
    if (disposed) return;
    pendingLevel = level;
    void load().then((r) => {
      if (!disposed && pendingLevel !== null && r.state === 'idle') { const l = pendingLevel; pendingLevel = null; r.enter(l); }
    }).catch((e) => {
      console.warn('floor view did not load', e);
      loading = null; pendingLevel = null; // let the next Enter try again
      if (disposed || !ui) return;
      const hint = ui.hint;
      hint.textContent = 'The floor view could not load. Check the connection and try again.';
      hint.hidden = false;
      setTimeout(() => { if (!inside()) hint.hidden = true; }, 5000);
    });
  }

  function exit() {
    room?.exit();
  }

  const api: Interior = {
    update(dt: number) {
      if (disposed) return false;
      pick?.update(performance.now());
      return room ? room.update(dt) : false;
    },
    setTod(s: TodState) { tod = s; void tod; },
    enter,
    exit,
    reset() { pendingLevel = null; pick?.select(null); panel?.hide(); },
    get state() { return room?.state ?? 'idle'; },
    get inside() { return inside(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      pick?.dispose();
      panel?.dispose();
      room?.destroy();
      ui?.dispose();
    },
  };

  // Test hook: only with ?debug=1, like the lead's __curvDebug.
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('debug') === '1') {
    (window as unknown as { __curvInterior: unknown }).__curvInterior = {
      enter, exit, get state() { return room?.state ?? 'idle'; },
      debug: () => room?.debug() ?? null,
      teleport: (x: number, z: number) => room?.teleport(x, z) ?? false,
      setView: (x: number, z: number, yaw: number, pitch: number) => room?.setView(x, z, yaw, pitch) ?? false,
      gpu: () => room?.gpu() ?? null,
      openPanel: (l: number) => { panel?.show(l, false); },
      panelOpen: () => !!panel?.open,
      panelLevel: () => panel?.level ?? null,
      loaded: () => !!room,
      rendererStats: () => ({ geometries: deps.renderer.info.memory.geometries, textures: deps.renderer.info.memory.textures, programs: deps.renderer.info.programs?.length ?? 0 }),
      /** Level rules as the page computes them (the spec compares them with curv_params.json). */
      rules: () => ({
        slab: [0, 1, 2, 14, 31].map((l) => lib.floorY(l)),
        enterable: Array.from({ length: 34 }, (_, i) => lib.enterable(i)).map((v, i) => (v ? i : -1)).filter((v) => v >= 0),
        clear: lib.CLEAR_HEIGHT,
        floorToFloor: lib.FLOOR_TO_FLOOR,
        outlineLen: [1, 14, 31].map((l) => lib.outlineAt(l).length),
      }),
      /** Plan checks for one floor, run in the page: spawn is free and every desk footprint is clear of walls. */
      planCheck: async (level: number) => {
        const { buildLayout } = await import('./layout');
        const plan = buildLayout(level, lib);
        return {
          spawnFree: plan.col.free(plan.spawn.x, plan.spawn.z, 0.3),
          desks: plan.deskClusters.length,
          rooms: plan.rooms.length,
          spawn: [plan.spawn.x, plan.spawn.z],
        };
      },
      /**
       * A scripted walk on a floor: headings are held for 3 s, from the spawn point. Returns the steps taken,
       * the rule breaks (should be 0) and the number of steps where a wall stopped the walker (should be > 0).
       */
      walkCheck: async (level: number, seconds: number, seed: number) => {
        const { buildLayout } = await import('./layout');
        const { mulberry32, pointInPoly } = await import('./walk');
        const plan = buildLayout(level, lib);
        const outline = lib.outlineAt(level), cores = lib.corePolys(), atrium = lib.atriumPoly(6);
        const rnd = mulberry32(seed);
        let x = plan.spawn.x, z = plan.spawn.z, bad = 0, steps = 0, contacts = 0;
        let heading = rnd() * Math.PI * 2;
        for (let t = 0; t < seconds; t += 1 / 30) {
          if (steps % 90 === 0) heading = rnd() * Math.PI * 2;
          const sp = 1.6 / 30;
          const dx = Math.cos(heading) * sp, dz = Math.sin(heading) * sp;
          const p = plan.col.move(x, z, dx, dz, 0.3);
          if (Math.hypot(p.x - x - dx, p.z - z - dz) > 1e-6) contacts++;
          x = p.x; z = p.z; steps++;
          if (!pointInPoly(outline, x, z) || pointInPoly(atrium, x, z) || cores.some((c) => pointInPoly(c, x, z))) bad++;
          if (!plan.col.free(x, z, 0.3)) bad++;
        }
        return { steps, bad, contacts };
      },
    };
  }
  return api;
}
