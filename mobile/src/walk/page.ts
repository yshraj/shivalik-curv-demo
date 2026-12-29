// The walkthrough screen: stage, hotspots, chips, minimap, guided play, motion, notes, exit.
// Loaded only on /walk (dynamic import from main.ts), so Home never fetches three.js or tour files.
import { asset, esc } from "../lib/site";
import { onLeave, navigate, type RouteContext } from "../lib/router";
import { entryActive } from "../entry/entry";
import type { StopDef, TourDef } from "./types";
import { Viewer, WebGLUnavailable, FOV_DEFAULT, type View } from "./viewer";

const HINT_KEY = "curv:hint-seen";
const GUIDED_TOTAL_MS = 50_000; // the whole guided route takes about 50 s

type Session = {
  viewer: Viewer | null;
  tour: TourDef;
  stops: Map<string, StopDef>;
  root: HTMLElement;
  guidedTimer: number | null;
  guidedRaf: number | null;
  gyroListener: ((e: DeviceOrientationEvent) => void) | null;
  gyroBase: { alpha: number; beta: number } | null;
  cleanup: Array<() => void>;
};

let session: Session | null = null;

export async function renderWalk(ctx: RouteContext, opts: { handoff: boolean }): Promise<void> {
  teardown();
  const { root, url } = ctx;
  const tour = await loadTour();
  if (!tour) {
    root.innerHTML = `<main class="walk is-fallback" aria-label="Photo walkthrough"><div class="fallback" style="display:flex"><div class="fallback-note"><p>The walkthrough could not be loaded. The project pages still work.</p><a class="btn btn-ghost" href="/" data-link>Back to the start</a></div></div></main>`;
    document.dispatchEvent(new CustomEvent("curv:viewer-error"));
    return;
  }
  const ids = new Set(tour.stops.map((s) => s.id));
  for (const s of tour.stops) s.hotspots = s.hotspots.filter((h) => ids.has(h.to));
  tour.guided = tour.guided.filter((id) => ids.has(id));
  const stops = new Map(tour.stops.map((s) => [s.id, s]));
  const requested = url.searchParams.get("stop") ?? "";
  const startId = stops.has(requested) ? requested : tour.stops[0].id;
  const debug = url.searchParams.has("debug");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = stops.get(startId)!;

  root.innerHTML = `
  <main class="walk" aria-label="Photo walkthrough" id="walk">
    <div class="walk-stage" data-stage>
      <div class="still-backdrop"><img alt="" src="${asset(`${start.base}still.webp`)}" decoding="async" /></div>
      <div class="hotspots" data-hotspots></div>
      <div class="fallback" data-fallback>
        <div class="fallback-rail" data-rail></div>
        <div class="fallback-note">
          <p data-fallback-msg>The 3D view is not available here. Swipe through the stills.</p>
          <button class="btn btn-ghost" type="button" data-reload>Reload view</button>
        </div>
      </div>
    </div>
    <div class="progress-line" aria-hidden="true"><span data-bar></span></div>
    <header class="walk-top">
      <a class="icon-btn" href="/" data-exit aria-label="Exit the walkthrough">Exit</a>
    </header>
    <aside class="minimap" id="minimap" hidden aria-label="Plan of the tower">
      <img src="${asset("media/plan/floor-plate.svg")}" alt="" />
      <span class="view-cone" data-cone></span>
      <div class="level" aria-hidden="true"><i data-level-dot></i></div>
      <span class="map-caption" data-map-caption></span>
      <div data-dots></div>
    </aside>
    <div class="walk-bottom">
      <p class="hint" data-hint hidden>Drag to look. Tap a marker to move.</p>
      <section class="walk-card" data-card aria-label="Location">
        <button class="walk-head" type="button" data-toggle aria-expanded="false" aria-controls="walk-more">
          <span class="walk-place">
            <span class="label" data-level></span>
            <span class="walk-name" role="heading" aria-level="1" data-name></span>
            <span class="tag-interp" data-interp hidden>Artist's interpretation</span>
          </span>
          <span class="walk-more-label" data-more-label>More</span>
        </button>
        <div class="walk-more" id="walk-more" data-more hidden>
          <p data-caption></p>
          <div class="walk-places" role="group" aria-label="Places">
            ${tour.stops.map((s) => `<button type="button" data-stop="${esc(s.id)}">${esc(s.name)}</button>`).join("")}
          </div>
          <div class="walk-tools">
            <button class="tool" type="button" data-guided aria-pressed="false" ${tour.guided.length ? "" : "hidden"}>Guided tour</button>
            <button class="tool" type="button" data-plan aria-pressed="false" aria-controls="minimap">Plan</button>
            <button class="tool" type="button" data-motion aria-pressed="false" hidden>Motion look</button>
          </div>
          <details><summary>About these views</summary><p>Concept visualisation by OblivioX. This is not an official Shivalik Group portal. Renders and brand marks belong to their owners. Interiors are an artist's interpretation.</p></details>
        </div>
      </section>
    </div>
  </main>`;

  const walk = root.querySelector<HTMLElement>("#walk")!;
  const stage = root.querySelector<HTMLElement>("[data-stage]")!;
  const s: Session = { viewer: null, tour, stops, root, guidedTimer: null, guidedRaf: null, gyroListener: null, gyroBase: null, cleanup: [] };
  session = s;
  onLeave(teardown);

  // ---- UI helpers ------------------------------------------------------------------
  const q = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const setStopText = (def: StopDef) => {
    q("[data-name]").textContent = def.name;
    q("[data-level]").textContent = def.level;
    q("[data-caption]").textContent = def.caption;
    q("[data-interp]").hidden = !def.interpretation;
    q<HTMLElement>("[data-map-caption]").textContent = def.level;
    root.querySelectorAll<HTMLButtonElement>("[data-stop]").forEach((b) => b.setAttribute("aria-current", String(b.dataset.stop === def.id)));
    root.querySelectorAll<HTMLElement>("[data-dot]").forEach((b) => b.setAttribute("aria-current", String(b.dataset.dot === def.id)));
    const dot = q<HTMLElement>("[data-level-dot]");
    dot.style.top = `${(1 - Math.min(32, def.map.floor) / 32) * 100}%`;
    updateCone(def);
  };
  const updateCone = (def: StopDef) => {
    const cone = q<HTMLElement>("[data-cone]");
    const yaw = s.viewer ? s.viewer.getView().yaw : def.initial.yaw;
    cone.style.left = `${def.map.x * 100}%`;
    cone.style.top = `${def.map.y * 100}%`;
    cone.style.transform = `translate(-50%, -50%) rotate(${yaw}deg)`;
  };
  const renderHotspots = (def: StopDef) => {
    const box = q<HTMLElement>("[data-hotspots]");
    box.innerHTML = def.hotspots.map((h) => `<button class="hotspot" type="button" data-to="${esc(h.to)}" data-yaw="${h.yaw}" data-pitch="${h.pitch}" hidden>${esc(h.label)}</button>`).join("");
    box.querySelectorAll<HTMLButtonElement>("[data-to]").forEach((b) => b.addEventListener("click", () => {
      const hs = def.hotspots.find((x) => x.to === b.dataset.to)!;
      stopGuided();
      s.viewer?.hopTo(hs.to, hs);
    }));
  };
  const placeHotspots = (v: View) => {
    if (!s.viewer) return;
    const def = stops.get(s.viewer.currentId());
    if (!def) return;
    const busy = s.viewer.isHopping();
    // A marker outside the view (or under the bottom panel) is pinned to the nearest edge with an
    // arrow, so every way onward stays visible on a narrow phone.
    const stage = q<HTMLElement>("[data-stage]");
    const width = stage.clientWidth;
    const panel = q<HTMLElement>("[data-card]");
    const short = stage.clientHeight <= 500;
    const top = short ? 76 : 92;
    const gap = short ? 46 : 52;
    const bottom = Math.max(top, (panel.getClientRects().length ? panel.getBoundingClientRect().top - stage.getBoundingClientRect().top : stage.clientHeight) - 30);
    const used: Record<string, number[]> = { left: [], right: [] };
    q<HTMLElement>("[data-hotspots]").querySelectorAll<HTMLButtonElement>("[data-to]").forEach((b) => {
      b.hidden = busy;
      if (busy) return;
      const yaw = Number(b.dataset.yaw);
      const p = s.viewer!.project(yaw, Number(b.dataset.pitch));
      const turn = ((((yaw - v.yaw) % 360) + 540) % 360) - 180;
      const onScreen = p.visible && p.x >= 16 && p.x <= width - 16;
      const side = onScreen ? "" : turn < 0 ? "left" : "right";
      if (b.dataset.side !== side) b.dataset.side = side;
      let y = Math.min(bottom, Math.max(top, p.visible ? p.y : bottom * 0.62));
      if (short && side) y = top; // little height: start the column at the top and stack down
      let transform: string;
      if (!side) {
        const half = b.offsetWidth / 2;
        const x = Math.min(width - half - 4, Math.max(half + 4, p.x));
        transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      } else {
        const clash = () => used[side].some((u) => Math.abs(u - y) < gap);
        while (clash() && y - gap >= top) y -= gap;
        while (clash()) y += gap; // no room above: stack downward, never under the top buttons
        used[side].push(y);
        transform = side === "left"
          ? `translate3d(12px, ${y.toFixed(1)}px, 0) translate(0, -50%)`
          : `translate3d(${width - 12}px, ${y.toFixed(1)}px, 0) translate(-100%, -50%)`;
      }
      b.style.transform = transform;
    });
    if (s.viewer && cone()) updateCone(def);
  };
  const cone = () => root.querySelector("[data-cone]");

  const buildDots = () => {
    const dots = q<HTMLElement>("[data-dots]");
    dots.innerHTML = tour.stops.map((d) => `<button class="dot" type="button" data-dot="${esc(d.id)}" aria-label="Move to ${esc(d.name)}" style="left:${d.map.x * 100}%;top:${d.map.y * 100}%"></button>`).join("");
    dots.querySelectorAll<HTMLButtonElement>("[data-dot]").forEach((b) => b.addEventListener("click", () => {
      stopGuided();
      s.viewer?.hopTo(b.dataset.dot!);
    }));
  };

  // ---- location panel: one collapsed line; places and tools on request -----------------
  const toggle = q<HTMLButtonElement>("[data-toggle]");
  const setOpen = (open: boolean) => {
    q("[data-more]").hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    q("[data-more-label]").textContent = open ? "Close" : "More";
    walk.classList.toggle("is-open", open);
    if (open) q<HTMLElement>("[data-hint]").hidden = true;
    else if (s.viewer) placeHotspots(s.viewer.getView()); // the idle viewer renders no frame to do this
  };
  toggle.addEventListener("click", () => setOpen(q("[data-more]").hidden));
  stage.addEventListener("pointerdown", () => {
    if (walk.classList.contains("is-open")) setOpen(false);
    q<HTMLElement>("[data-hint]").hidden = true;
  });

  const setProgress = (p: number) => {
    const bar = q<HTMLElement>("[data-bar]");
    bar.style.width = `${Math.round(Math.max(0, Math.min(1, p)) * 100)}%`;
    bar.parentElement!.style.opacity = p >= 1 ? "0" : "1";
  };

  const showControls = () => { walk.classList.add("is-ready"); };
  const hintOnce = () => {
    const hint = q<HTMLElement>("[data-hint]");
    if (localStorage.getItem(HINT_KEY)) return;
    localStorage.setItem(HINT_KEY, "1");
    hint.hidden = false;
    window.setTimeout(() => { hint.style.opacity = "0"; window.setTimeout(() => { hint.hidden = true; hint.style.opacity = ""; }, 400); }, 4000);
  };

  // ---- viewer ----------------------------------------------------------------------
  const makeViewer = (): Viewer | null => {
    try {
      const v = new Viewer({
        container: stage,
        tour,
        reducedMotion: reduced,
        debug,
        onProgress: (p) => {
          setProgress(p);
          if (p >= 0) document.dispatchEvent(new CustomEvent("curv:progress", { detail: p }));
        },
        onPainted: () => {
          walk.classList.add("has-canvas");
          q<HTMLElement>(".still-backdrop").classList.add("is-hidden");
          document.dispatchEvent(new CustomEvent("curv:viewer-ready"));
          if (!entryActive()) { showControls(); hintOnce(); }
          prefetchNeighbours();
        },
        onStopChange: (id) => {
          const def = stops.get(id)!;
          setStopText(def);
          renderHotspots(def);
          history.replaceState(history.state, "", `/walk?stop=${encodeURIComponent(id)}${debug ? "&debug" : ""}`);
          if (s.viewer) placeHotspots(s.viewer.getView());
        },
        onTouch: () => stopGuided(),
        onFrame: (v) => placeHotspots(v),
        onLost: () => { if (session === s) showFallback("The 3D view stopped. You can reload it."); },
      });
      return v;
    } catch (e) {
      if (e instanceof WebGLUnavailable) showFallback("This phone cannot show the 3D view right now. Swipe through the stills, or reload.");
      else showFallback("The 3D view could not start. Swipe through the stills, or reload.");
      return null;
    }
  };

  const showFallback = (msg: string) => {
    walk.classList.add("is-fallback");
    walk.classList.remove("has-canvas");
    q<HTMLElement>(".still-backdrop").classList.remove("is-hidden");
    q("[data-fallback-msg]").textContent = msg;
    const rail = q<HTMLElement>("[data-rail]");
    if (!rail.childElementCount) {
      rail.innerHTML = tour.stops.map((d) => `<figure><img src="${asset(`${d.base}still.webp`)}" alt="${esc(d.name)}, ${esc(d.level)}" loading="lazy" decoding="async" /><figcaption class="visually-hidden">${esc(d.caption)}</figcaption></figure>`).join("");
    }
    showControls();
    document.dispatchEvent(new CustomEvent("curv:viewer-error"));
  };

  const boot = (id: string, handoff: boolean): void => {
    const v = makeViewer();
    if (!v) return;
    s.viewer = v;
    walk.classList.remove("is-fallback");
    const def = stops.get(id)!;
    // The entry clip ends on the lobby's first view: start with the matching field of view, then ease out.
    // The matched field of view is not clamped (landscape phones can need less than 65 degrees).
    // The ease to the normal field of view waits for the entry clip to finish, not for the first picture.
    const handoffFov = handoff && def.entryFov ? matchedFov(def.entryFov, stage) : undefined;
    void v.show(id).then(() => {
      if (!handoffFov || s.viewer !== v) return;
      v.setView({ fov: handoffFov }, true);
      const onDone = () => easeFov(v, handoffFov, FOV_DEFAULT, 1200);
      document.addEventListener("curv:entry-done", onDone, { once: true });
      s.cleanup.push(() => document.removeEventListener("curv:entry-done", onDone));
    });
    setStopText(def);
    renderHotspots(def);
  };

  const reload = () => {
    const current = s.viewer?.currentId() || startId;
    s.viewer?.destroy();
    s.viewer = null;
    boot(current, false);
  };

  // Warm the HTTP cache for neighbours' previews, only after the first picture and on fast networks.
  const prefetchNeighbours = () => {
    const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (c?.saveData || /(^|-)2g$|3g/.test(c?.effectiveType ?? "")) return;
    const cur = stops.get(s.viewer?.currentId() ?? "");
    if (!cur) return;
    for (const h of cur.hotspots) {
      const link = document.createElement("link");
      link.rel = "prefetch";
      link.as = "image";
      link.href = s.viewer!.urlsFor(h.to, "preview");
      document.head.appendChild(link);
      s.cleanup.push(() => link.remove());
    }
  };

  // ---- guided play -----------------------------------------------------------------
  const guidedBtn = q<HTMLButtonElement>("[data-guided]");
  const guidedStep = (i: number) => {
    const ids = tour.guided;
    if (!s.viewer || !ids.length) return stopGuided();
    if (i >= ids.length) return stopGuided(); // the route ends after the last stop
    const id = ids[i];
    const per = Math.max(8000, Math.min(14000, GUIDED_TOTAL_MS / ids.length));
    if (s.viewer.currentId() !== id) s.viewer.hopTo(id);
    s.viewer.setAutoPan(reduced ? 0 : 6);
    s.guidedTimer = window.setTimeout(() => guidedStep(i + 1), per);
  };
  const stopGuided = () => {
    if (s.guidedTimer !== null) window.clearTimeout(s.guidedTimer);
    s.guidedTimer = null;
    s.viewer?.setAutoPan(0);
    guidedBtn.setAttribute("aria-pressed", "false");
  };
  guidedBtn.addEventListener("click", () => {
    if (s.guidedTimer !== null) return stopGuided();
    guidedBtn.setAttribute("aria-pressed", "true");
    const first = tour.guided.indexOf(s.viewer?.currentId() ?? "");
    setOpen(false);
    guidedStep(first >= 0 ? first : 0);
  });

  // ---- motion (gyroscope), off by default --------------------------------------------
  const motionBtn = q<HTMLButtonElement>("[data-motion]");
  if ("DeviceOrientationEvent" in window) motionBtn.hidden = false;
  motionBtn.addEventListener("click", () => {
    if (s.gyroListener) return disableGyro();
    const DOE = (window as unknown as { DeviceOrientationEvent: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    // iOS: the permission prompt must come from this tap, before any other await.
    const request = typeof DOE.requestPermission === "function" ? DOE.requestPermission() : Promise.resolve("granted");
    void request.then((state) => { if (state === "granted") enableGyro(); }).catch(() => undefined);
  });
  const enableGyro = () => {
    s.gyroBase = null;
    const listener = (e: DeviceOrientationEvent) => {
      if (e.alpha == null || e.beta == null) return;
      if (!s.gyroBase) s.gyroBase = { alpha: e.alpha, beta: e.beta };
      let dy = -(e.alpha - s.gyroBase.alpha);
      dy = ((dy + 540) % 360) - 180;
      s.viewer?.setGyro({ yaw: dy, pitch: e.beta - s.gyroBase.beta });
    };
    s.gyroListener = listener;
    window.addEventListener("deviceorientation", listener);
    motionBtn.setAttribute("aria-pressed", "true");
  };
  const disableGyro = () => {
    if (s.gyroListener) window.removeEventListener("deviceorientation", s.gyroListener);
    s.gyroListener = null;
    s.viewer?.setGyro(null);
    motionBtn.setAttribute("aria-pressed", "false");
  };

  // ---- other controls --------------------------------------------------------------
  const planBtn = q<HTMLButtonElement>("[data-plan]");
  const minimap = q<HTMLElement>("#minimap");
  planBtn.addEventListener("click", () => {
    const open = minimap.hidden;
    minimap.hidden = !open;
    planBtn.setAttribute("aria-pressed", String(open));
    if (open) setOpen(false);
  });
  root.querySelectorAll<HTMLButtonElement>("[data-stop]").forEach((b) => b.addEventListener("click", () => {
    stopGuided();
    setOpen(false);
    if (walk.classList.contains("is-fallback")) {
      // No 3D view: the same chips page through the stills instead.
      const index = tour.stops.findIndex((d) => d.id === b.dataset.stop);
      const figure = q<HTMLElement>("[data-rail]").children[index];
      figure?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", inline: "center", block: "nearest" });
      return;
    }
    s.viewer?.hopTo(b.dataset.stop!);
  }));
  q("[data-reload]").addEventListener("click", reload);
  q<HTMLAnchorElement>("[data-exit]").addEventListener("click", (e) => {
    e.preventDefault();
    stopGuided();
    // Back to where the visitor came from, at the same scroll position, when that is the previous page.
    const cameFromApp = (history.state as { app?: boolean } | null)?.app === true && history.length > 1;
    if (cameFromApp) history.back();
    else navigate("/");
  });

  const onEntryDone = () => { showControls(); hintOnce(); };
  document.addEventListener("curv:entry-done", onEntryDone, { once: true });
  // A walkthrough that was started without the entry clip shows its controls straight away.
  if (!opts.handoff) showControls();

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    if (walk.classList.contains("is-open")) { setOpen(false); toggle.focus(); }
    else q<HTMLAnchorElement>("[data-exit]").click();
  };
  document.addEventListener("keydown", onKey);
  s.cleanup.push(() => document.removeEventListener("keydown", onKey));
  s.cleanup.push(() => document.removeEventListener("curv:entry-done", onEntryDone));

  buildDots();
  boot(startId, opts.handoff);
  if (debug) {
    (window as unknown as { __curv: unknown }).__curv = {
      get viewer() { return s.viewer; },
      stats: () => ({ textures: s.viewer?.textureCount() ?? -1, resident: s.viewer?.residentIds() ?? [], renders: s.viewer?.renderCount() ?? -1, pending: s.viewer?.pendingUploads() ?? -1, current: s.viewer?.currentId() ?? "" }),
      setView: (yaw: number, pitch: number, fov = FOV_DEFAULT) => s.viewer?.setViewUnclamped({ yaw, pitch, fov }),
      hop: (id: string) => s.viewer?.hopTo(id),
      reload,
      stopGuided,
    };
  }
}

function teardown(): void {
  const s = session;
  if (!s) return;
  session = null;
  if (s.guidedTimer !== null) window.clearTimeout(s.guidedTimer);
  if (s.gyroListener) window.removeEventListener("deviceorientation", s.gyroListener);
  s.cleanup.forEach((fn) => fn());
  s.viewer?.destroy();
  s.viewer = null;
  document.dispatchEvent(new CustomEvent("curv:progress", { detail: 1 }));
  delete (window as unknown as { __curv?: unknown }).__curv;
}

async function loadTour(): Promise<TourDef | null> {
  try {
    const r = await fetch(asset("media/tour/stops.json"), { cache: "no-cache" });
    const type = r.headers.get("content-type") ?? "";
    if (!r.ok || !type.includes("json")) return null;
    const data = (await r.json()) as TourDef;
    if (data.version !== 1 || !Array.isArray(data.stops) || !data.stops.length) return null;
    return data;
  } catch {
    return null;
  }
}

/** Vertical field of view that matches the entry clip (9:16, cover) on this container. */
export function matchedFov(entryFov: number, el: HTMLElement): number {
  const aspect = el.clientWidth / Math.max(1, el.clientHeight);
  const clipAspect = 9 / 16;
  if (aspect <= clipAspect) return entryFov;
  return (2 * Math.atan((Math.tan((entryFov * Math.PI) / 360) * clipAspect) / aspect) * 180) / Math.PI;
}

function easeFov(v: Viewer, from: number, to: number, ms: number): void {
  const t0 = performance.now();
  const step = () => {
    const t = Math.min(1, (performance.now() - t0) / ms);
    const e = 1 - Math.pow(1 - t, 3);
    v.setView({ fov: from + (to - from) * e }, true);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
