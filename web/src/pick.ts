/**
 * Floor picking on the tower (eager). A clean click (moved at most 6 px, held under 350 ms, one pointer)
 * raycasts the tower and opens the floor panel for the level under the hit point, after 250 ms. A second
 * click inside that delay, or a double-click, cancels the panel, so double-click still resets the view.
 * Hover (mouse only) highlights one floor band, at most one raycast per 120 ms.
 */
import {
  BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineLoop, Object3D,
  PerspectiveCamera, Raycaster, Scene, Vector2,
} from 'three';
import { levelAt, outlineAt, slabY, FLOOR_TO_FLOOR, TOP_LEVEL } from './interior/levels';
import type { FloorPanel } from './floorPanel';
import type { Pt } from './interior/walk';

export const CLICK_PX = 6;
export const CLICK_MS = 350;
export const PANEL_DELAY_MS = 250;
const HOVER_MS = 120;
const BAND_OUT = 0.9; // metres outside the glass line

export interface PickHost {
  canvas: HTMLCanvasElement;
  camera: PerspectiveCamera;
  scene: Scene;
  getTower: () => Object3D | null;
  panel: FloorPanel;
  /** False while the walkthrough owns input (picking is then off). */
  active: () => boolean;
}
export interface Picker {
  /** Call once per frame. Runs the throttled hover raycast. */
  update(now: number): void;
  /** Move the selected band and panel to another level (used by the panel's level buttons). */
  step(delta: number): void;
  /** Highlight a level band; null clears the selection. */
  select(level: number | null): void;
  readonly selected: number | null;
  readonly lastLevel: number;
  /** Cancels any pending open and removes listeners. */
  dispose(): void;
}

/** Outline offset outward by `d`, along the direction from the plate centre (a close, cheap approximation). */
function offsetOutline(p: Pt[], d: number): Pt[] {
  let cx = 0, cz = 0;
  for (const q of p) { cx += q.x; cz += q.z; }
  cx /= p.length; cz /= p.length;
  return p.map((q) => {
    const dx = q.x - cx, dz = q.z - cz, l = Math.hypot(dx, dz) || 1;
    return { x: q.x + (dx / l) * d, z: q.z + (dz / l) * d };
  });
}

/**
 * Three outline loops (floor, middle, ceiling) around one floor, just outside the glass. They are lines, not a
 * solid band: GTAO hides line objects in its normal pass, so a solid band would be darkened by ambient occlusion.
 */
function bandLoops(level: number): BufferGeometry[] {
  const o = offsetOutline(outlineAt(level), BAND_OUT);
  const y0 = slabY(level);
  return [0, 0.5, 1].map((k) => {
    const y = y0 + FLOOR_TO_FLOOR * k;
    const pos: number[] = [];
    for (const p of o) pos.push(p.x, y, p.z);
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    return g;
  });
}

export function installPick(h: PickHost): Picker {
  const ray = new Raycaster();
  const ndc = new Vector2();
  const bandMat = new LineBasicMaterial({ color: '#bfe3ff', transparent: true, opacity: 0.2, depthWrite: false });
  const band = new Group();
  for (let i = 0; i < 3; i++) band.add(new LineLoop(new BufferGeometry(), bandMat));
  band.visible = false;
  band.renderOrder = 5;
  h.scene.add(band);
  const cache = new Map<number, BufferGeometry[]>();
  let hover: number | null = null;
  let selected: number | null = null;
  let lastLevel = 14;
  let hoverDirty = false, lastHover = 0;
  let hoverPoint: { x: number; y: number } | null = null;
  let pending: number | null = null;
  const down = new Map<number, { x: number; y: number; t: number; moved: boolean; detail: number }>();

  const setBand = (level: number | null, opacity: number) => {
    if (level === null) { band.visible = false; return; }
    let gs = cache.get(level);
    if (!gs) { gs = bandLoops(level); cache.set(level, gs); }
    band.children.forEach((c, i) => { (c as LineLoop).geometry = gs[i]; });
    bandMat.opacity = opacity;
    band.visible = true;
  };
  const refreshBand = () => {
    if (selected !== null) setBand(selected, 0.36);
    else if (hover !== null) setBand(hover, 0.2);
    else band.visible = false;
  };

  /** Level under a client point, or null when the ray misses the tower or hits below the floors. */
  const levelAtClient = (cx: number, cy: number): number | null => {
    const tower = h.getTower();
    if (!tower) return null;
    const r = h.canvas.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, h.camera);
    const hit = ray.intersectObject(tower, true).find((x) => x.point.y > 0.5);
    if (!hit) return null;
    const l = levelAt(hit.point.y);
    return l >= 1 && l <= TOP_LEVEL ? l : null;
  };

  const openPanel = (level: number, keyboard: boolean) => {
    selected = level; lastLevel = level;
    h.panel.show(level, keyboard);
    refreshBand();
  };
  const closePanel = () => {
    if (pending !== null) { clearTimeout(pending); pending = null; }
    if (h.panel.open) h.panel.hide();
    selected = null;
    refreshBand();
  };
  const cancelPending = () => { if (pending !== null) { clearTimeout(pending); pending = null; } };

  const onDown = (e: PointerEvent) => {
    if (!h.active()) return;
    cancelPending();
    // event timestamps, not handler time: a busy frame must not turn a short press into a long one
    down.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp, moved: false, detail: e.detail });
  };
  const onMove = (e: PointerEvent) => {
    if (!h.active()) return;
    const d = down.get(e.pointerId);
    if (d) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_PX) d.moved = true;
      return;
    }
    if (e.pointerType === 'mouse') { hoverDirty = true; hoverPoint = { x: e.clientX, y: e.clientY }; }
  };
  const onUp = (e: PointerEvent) => {
    const d = down.get(e.pointerId);
    down.delete(e.pointerId);
    if (!d || !h.active()) return;
    if (d.moved || e.timeStamp - d.t > CLICK_MS || down.size > 0 || d.detail > 1) return;
    const level = levelAtClient(e.clientX, e.clientY);
    if (level === null) { closePanel(); return; }
    selected = level;
    refreshBand();
    if (pending !== null) clearTimeout(pending);
    pending = window.setTimeout(() => { pending = null; openPanel(level, false); }, PANEL_DELAY_MS);
  };
  const onCancel = (e: PointerEvent) => { down.delete(e.pointerId); };
  const onDbl = () => { closePanel(); };
  const onKey = (e: KeyboardEvent) => {
    if (!h.active() || e.target !== h.canvas) return;
    if (e.key === 'f' || e.key === 'F') { openPanel(lastLevel, true); e.preventDefault(); }
  };
  const onWinKey = (e: KeyboardEvent) => {
    // only while the panel has focus: the same arrow keys orbit the tower from the canvas
    if (!h.active() || !h.panel.open || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    if (!h.panel.el.contains(document.activeElement)) return;
    const step = e.key === 'ArrowUp' ? 1 : -1;
    const next = Math.min(TOP_LEVEL, Math.max(1, h.panel.level + step));
    openPanel(next, false);
    e.preventDefault();
  };

  const c = h.canvas;
  c.addEventListener('pointerdown', onDown);
  c.addEventListener('pointermove', onMove);
  c.addEventListener('pointerup', onUp);
  c.addEventListener('pointercancel', onCancel);
  c.addEventListener('dblclick', onDbl);
  c.addEventListener('keydown', onKey);
  addEventListener('keydown', onWinKey);

  return {
    update(now: number) {
      if (!hoverDirty || !h.active() || now - lastHover < HOVER_MS) return;
      hoverDirty = false;
      lastHover = now;
      hover = hoverPoint ? levelAtClient(hoverPoint.x, hoverPoint.y) : null;
      refreshBand();
    },
    step(delta: number) {
      const cur = h.panel.open ? h.panel.level : lastLevel;
      openPanel(Math.min(TOP_LEVEL, Math.max(1, cur + delta)), true);
    },
    select(level: number | null) { selected = level; if (level === null) closePanel(); else refreshBand(); },
    get selected() { return selected; },
    get lastLevel() { return lastLevel; },
    dispose() {
      cancelPending();
      c.removeEventListener('pointerdown', onDown);
      c.removeEventListener('pointermove', onMove);
      c.removeEventListener('pointerup', onUp);
      c.removeEventListener('pointercancel', onCancel);
      c.removeEventListener('dblclick', onDbl);
      c.removeEventListener('keydown', onKey);
      removeEventListener('keydown', onWinKey);
      h.scene.remove(band);
      for (const c of band.children) (c as LineLoop).geometry.dispose();
      bandMat.dispose();
      for (const gs of cache.values()) for (const g of gs) g.dispose();
    },
  };
}
