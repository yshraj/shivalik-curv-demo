// /explore: the tower as a real 3D model. The scene carries the navigation (hotspots); everything
// else sits in one bottom panel that opens on request.
import { asset, esc, DISCLAIMER } from "../lib/site";
import { onLeave, navigate, type RouteContext } from "../lib/router";
import { TOWER_PARAMS, turnDeg } from "../../../web/src/towerParams";
import { ModelScene, WebGLUnavailable, type ViewDef } from "./scene";
import "./model.css";

const HINT_KEY = "curv:model-hint-seen";
const TOUR_MS = 7000;
const TWIST = Math.round(Math.abs(turnDeg(TOWER_PARAMS.levels)));

type Place = ViewDef & { name: string; line: string; spot: boolean; inside?: { stop: string; label: string } };

const PLACES: Place[] = [
  { id: "tower", name: "The whole tower", line: `Ground plus 31 floors. The plates turn about ${TWIST} degrees in total (interpreted).`, spot: false, target: [0, 46, 0], theta: 66, phi: 0.02, radius: 325, fov: 32 },
  { id: "frame", name: "White frame", line: "A perimeter exoskeleton around a central service core (architect-stated).", spot: true, target: [0, 52, 0], theta: 20, phi: 0.08, radius: 150, fov: 40 },
  { id: "crown", name: "Crown", line: "The roof, plant screen and upper floors.", spot: true, target: [0, 106, 0], theta: -122, phi: 0.36, radius: 165, fov: 38, inside: { stop: "rooftop", label: "View the rooftop" } },
  { id: "entrance", name: "Entrance", line: "Drop-off and ground floor. Interiors are an artist's interpretation.", spot: true, target: [0, 9, 0], theta: 34, phi: 0.04, radius: 105, fov: 46, inside: { stop: "lobby", label: "Look inside" } },
  { id: "site", name: "In GIFT City", line: "Roads from OpenStreetMap. Surroundings are partly illustrative.", spot: false, target: [0, 30, 0], theta: 40, phi: 0.72, radius: 540, fov: 36 },
];
const TOD = ["Day", "Golden", "Dusk", "Night"];

export async function renderModel({ root, url }: RouteContext): Promise<void> {
  const first = PLACES.find((p) => p.id === url.searchParams.get("view")) ?? PLACES[0];
  root.innerHTML = `
  <main class="model" aria-label="3D model of the tower">
    <canvas class="model-gl" tabindex="0" role="img" aria-label="3D model of Shivalik CURV. Drag to turn, pinch to zoom. Arrow keys also turn it."></canvas>
    <div class="model-spots" data-spots></div>
    <a class="model-back" href="/" data-exit>Back</a>
    <a class="model-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">&copy; OpenStreetMap</a>
    <div class="model-load" data-load role="status">
      <img src="${asset("media/stills/silhouette.webp")}" alt="" />
      <p data-load-text>Loading the 3D model</p>
      <div class="model-bar" aria-hidden="true"><span data-bar></span></div>
    </div>
    <div class="model-fail" data-fail role="alert" hidden>
      <p data-fail-text></p>
      <button class="btn btn-primary" type="button" data-retry>Try again</button>
      <a class="btn btn-ghost" href="/walk?stop=arrival" data-link>Use the photo walkthrough</a>
    </div>
    <p class="model-hint" data-hint hidden>Drag to turn. Pinch to zoom. Tap a dot to go there.</p>
    <section class="sheet" data-sheet aria-label="Location">
      <button class="sheet-head" type="button" data-toggle aria-expanded="false" aria-controls="sheet-more">
        <span class="sheet-text"><strong data-name></strong><span data-line></span></span>
        <span class="sheet-more-label" data-more-label>More</span>
      </button>
      <a class="sheet-inside" data-inside data-link hidden></a>
      <div class="sheet-more" id="sheet-more" hidden>
        <ul class="sheet-places" aria-label="Places">
          ${PLACES.map((p) => `<li><button type="button" data-place="${p.id}">${esc(p.name)}</button></li>`).join("")}
        </ul>
        <div class="sheet-tod" role="radiogroup" aria-label="Time of day">
          ${TOD.map((t, i) => `<button type="button" role="radio" aria-checked="${i === 0}" data-tod="${i}">${t}</button>`).join("")}
        </div>
        <div class="sheet-actions">
          <button type="button" data-tour aria-pressed="false">Play tour</button>
          <a href="/walk?stop=arrival" data-link>Photo walkthrough</a>
        </div>
        <details><summary>About this visualisation</summary><p>${esc(DISCLAIMER)}</p></details>
      </div>
    </section>
  </main>`;

  const q = <T extends Element = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const canvas = q<HTMLCanvasElement>(".model-gl");
  const sheet = q<HTMLElement>("[data-sheet]");
  const toggle = q<HTMLButtonElement>("[data-toggle]");
  const hint = q<HTMLElement>("[data-hint]");

  q<HTMLAnchorElement>("[data-exit]").addEventListener("click", (e) => {
    e.preventDefault();
    if (history.state?.app) history.back();
    else navigate("/");
  });

  const fail = (msg: string, retry: boolean) => {
    q("[data-load]").hidden = true;
    q("[data-fail]").hidden = false;
    hint.hidden = true;
    q("[data-sheet]").hidden = true;
    q("[data-spots]").hidden = true;
    q("[data-fail-text]").textContent = msg;
    q("[data-retry]").hidden = !retry;
  };
  q("[data-retry]").addEventListener("click", () => navigate(location.href, { replace: true }));

  let scene: ModelScene;
  try {
    scene = new ModelScene(canvas, first);
  } catch (e) {
    if (!(e instanceof WebGLUnavailable)) throw e;
    fail("This browser cannot show 3D. The photo walkthrough still works.", false);
    return;
  }
  let tourTimer = 0;
  let disposed = false;
  onLeave(() => {
    disposed = true;
    clearInterval(tourTimer);
    scene.dispose();
  });
  scene.onContextLost = () => fail("The 3D view stopped, usually because the phone ran short of memory.", true);

  let current = first;
  const setOpen = (open: boolean) => {
    q("#sheet-more").hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    q("[data-more-label]").textContent = open ? "Close" : "More";
    sheet.classList.toggle("is-open", open);
  };
  const show = (p: Place) => {
    current = p;
    q("[data-name]").textContent = p.name;
    q("[data-line]").textContent = p.line;
    const inside = q<HTMLAnchorElement>("[data-inside]");
    inside.hidden = !p.inside;
    if (p.inside) {
      inside.textContent = p.inside.label;
      inside.href = `/walk?stop=${p.inside.stop}`;
    }
    root.querySelectorAll<HTMLElement>("[data-place]").forEach((b) => b.setAttribute("aria-current", String(b.dataset.place === p.id)));
  };
  const goto = (p: Place) => {
    show(p);
    scene.flyTo(p);
    history.replaceState(history.state, "", `/explore?view=${p.id}`);
  };
  const stopTour = () => {
    clearInterval(tourTimer);
    tourTimer = 0;
    q("[data-tour]").setAttribute("aria-pressed", "false");
    q("[data-tour]").textContent = "Play tour";
  };
  const dismissHint = () => {
    if (hint.hidden) return;
    hint.hidden = true;
    try { localStorage.setItem(HINT_KEY, "1"); } catch { /* private mode */ }
  };
  scene.onInteract = () => {
    dismissHint();
    stopTour();
    setOpen(false);
  };
  show(first);

  toggle.addEventListener("click", () => setOpen(q("#sheet-more").hidden !== false));
  sheet.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { setOpen(false); toggle.focus(); }
  });
  root.querySelectorAll<HTMLButtonElement>("[data-place]").forEach((b) => b.addEventListener("click", () => {
    stopTour();
    dismissHint();
    setOpen(false);
    goto(PLACES.find((p) => p.id === b.dataset.place)!);
  }));
  root.querySelectorAll<HTMLButtonElement>("[data-tod]").forEach((b) => b.addEventListener("click", () => {
    scene.setTod(Number(b.dataset.tod));
    root.querySelectorAll("[data-tod]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
  }));
  q("[data-tour]").addEventListener("click", () => {
    if (tourTimer) return stopTour();
    const step = () => goto(PLACES[(PLACES.indexOf(current) + 1) % PLACES.length]);
    setOpen(false);
    dismissHint();
    step();
    tourTimer = window.setInterval(step, TOUR_MS);
    q("[data-tour]").setAttribute("aria-pressed", "true");
    q("[data-tour]").textContent = "Stop tour";
  });

  const bar = q<HTMLElement>("[data-bar]");
  try {
    await scene.load(
      (f) => { bar.style.transform = `scaleX(${f})`; },
      () => {
        if (disposed) return;
        q("[data-load]").classList.add("gone");
        placeSpots();
        try { hint.hidden = Boolean(localStorage.getItem(HINT_KEY)); } catch { hint.hidden = false; }
      },
    );
  } catch (e) {
    if (disposed) return;
    console.warn(e);
    fail("The model did not load. Check the connection and try again.", true);
  }
  if (url.searchParams.has("debug")) (window as unknown as { __model: unknown }).__model = scene.stats;

  function placeSpots(): void {
    const box = q<HTMLElement>("[data-spots]");
    const spots = PLACES.filter((p) => p.spot).map((p) => {
      const anchor = scene.anchor(p);
      if (!anchor) return null;
      const el = document.createElement("button");
      el.type = "button";
      el.className = "spot";
      el.dataset.spot = p.id;
      el.innerHTML = `<i aria-hidden="true"></i><span>${esc(p.name)}</span>`;
      el.addEventListener("click", () => { stopTour(); dismissHint(); setOpen(false); goto(p); });
      box.append(el);
      return { p, anchor, el };
    }).filter((s) => s !== null);
    scene.onFrame = () => {
      const limit = sheet.getBoundingClientRect().top - 28;
      for (const s of spots) {
        const at = s.p === current ? null : scene.project(s.anchor);
        const visible = at !== null && at.y < limit && at.y > 64;
        s.el.hidden = !visible;
        if (visible) s.el.style.transform = `translate(${at.x}px, ${at.y}px)`;
      }
    };
  }
}
