/**
 * Story layer (Phase 3, D-CAP / D-LINK / D-PRES / D-SCRUB / D-MOB).
 *
 * Captions, a six-dot stop rail, deep links (`?stop=0..5`), a presenter tour (`?present=1` or P) and a
 * time-of-day scrubber. The scroll position is the only camera input: the rig keeps its own damped
 * scroll path, and this module only moves the page (or sets the public `rig.prog` once for a deep link).
 *
 * DOM is created here, so index.html is untouched. No three.js import: `rig` is a type-only import.
 * Everything is driven by `update(progress)`, which the caller invokes once per frame. There is no
 * second animation loop.
 */
import './story.css';
import type { CameraRig } from './rig';
import { DEFAULT_SCRIPT, Presenter, STOP_COUNT, stopProgress } from './presenter';
import { TOWER_PARAMS, turnDeg } from './towerParams';

export interface StoryDeps {
  /** Only `prog` (deep link) and `resetOffsets()` are used. */
  rig: Pick<CameraRig, 'resetOffsets'> & { prog: number };
  /** Set a discrete time-of-day preset (0 Day, 1 Golden, 2 Dusk, 3 Night). */
  setTod(i: number): void;
  /** Optional: continuous TOD 0..3. `final` is true on release, so the caller can rebuild once. */
  setTodScalar?(t: number, final: boolean): void;
  /** Optional: current TOD as a fraction 0..3, used to keep the scrubber in step with the radios. */
  getTod?(): number;
  /** Reduced motion: cuts instead of eased scroll, longer holds in the presenter. */
  reduced: boolean;
}

export interface Story {
  /** Call once per frame with the scroll progress 0..1 (the same value main passes to rig.update). */
  update(progress: number): void;
  /** Hide the whole layer (used while the user is inside an office). Also stops the presenter and the shortcuts. */
  setHidden(v: boolean): void;
  /** Stop the guided tour. */
  stop(): void;
  /** Scroll to a stop, counted from 0 (out-of-range values are clamped). */
  go(i: number): void;
  /** The stop nearest the current scroll position. */
  readonly stopIndex: number;
}

/* ------------------------------------------------------------------------------------------------
 * Caption copy. Every number comes from the canonical params (towerParams.ts) or from a sourced
 * constant. Sources: research/project_facts.md, CLAUDE.md ("Key Verified Facts").
 * Commercial-text rule (loader.spec.ts): no area, price, sales or availability wording.
 * Lean is deliberately not quoted: curv_params.json says neither 7.8 m nor 20-25 m may appear unqualified.
 * ---------------------------------------------------------------------------------------------- */
export type Chip = 'corroborated' | 'architect-stated' | 'interpreted';
export interface Caption { title: string; line: string; chip: Chip | null }

const ATRIUM_M = TOWER_PARAMS.atrium.height;                // curv_params atrium.height_m = 107.0 (high)
const TWIST_DEG = Math.round(Math.abs(turnDeg(TOWER_PARAMS.levels))); // total twist, base to crown (interpreted)

export const CAPTIONS: readonly Caption[] = [
  // 0 hero. Location and use (project_facts: verified). The brand mark already shows the name.
  { title: 'A tower in GIFT City', line: 'Gandhinagar, Gujarat. A concept visualization of an office tower.', chip: null },
  // 1 approach. "Ground plus 31 floors" avoids the unresolved 31/32/33 count. Height is the designed range
  //   in published figures (117 to 120 m, project_facts); the model's 121.5 m is a fit and is not shown.
  { title: 'Ground plus 31 floors', line: 'Designed at about 117 to 120 m tall, per published project figures.', chip: 'corroborated' },
  // 2 worm's-eye. Architect-stated: exoskeleton frame around a central service core (project_facts).
  { title: 'A white exoskeleton', line: 'A perimeter frame wraps the floors, around a central service core.', chip: 'architect-stated' },
  // 3 west sweep. Twist is the architect's 38 degrees, read as a total; the per-floor reading is impossible.
  { title: 'A turning form', line: `The floor plates turn about ${TWIST_DEG} degrees in total, base to crown, not per floor.`, chip: 'interpreted' },
  // 4 crown. Atrium height (INI text and plans, 107 m); the 170 m massing label is rejected.
  { title: `A ${ATRIUM_M} m atrium`, line: `The atrium rises ${ATRIUM_M} m from the level 3 green terrace.`, chip: 'architect-stated' },
  // 5 aerial. OpenStreetMap credit is on screen; surroundings are partly illustrative.
  { title: 'In GIFT City', line: 'Roads and plots from OpenStreetMap. Surroundings are partly illustrative.', chip: null },
];

const CHIP_LABEL: Record<Chip, string> = { corroborated: 'Corroborated', 'architect-stated': 'Architect-stated', interpreted: 'Interpreted' };

/** Qualitative names for the scrubber (keyframes are art-directed, not an ephemeris, so no clock times). */
const TOD_NAMES = ['Late morning', 'Golden hour', 'Dusk', 'Night'] as const;
const todName = (t: number) => TOD_NAMES[Math.min(TOD_NAMES.length - 1, Math.max(0, Math.round(t)))];

/** A caption is shown while the scroll is within this distance of its stop (progress units). */
const NEAR = 0.06;

/* ------------------------------------------------------------------------------------------------ */

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const isEditable = (t: EventTarget | null) => {
  const e = t as HTMLElement | null;
  if (!e) return false;
  return e.isContentEditable || e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT';
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function installStory(deps: StoryDeps): Story {
  const params = new URLSearchParams(location.search);
  const reduced = deps.reduced;
  const presenter = new Presenter({ script: DEFAULT_SCRIPT, reduced });

  /* ----- DOM ----- */
  const root = h('div', 'story');
  root.dataset.layer = 'story';

  const capWrap = h('div', 'story-cap');
  const caps = CAPTIONS.map((c, i) => {
    const el = h('div', 'cap');
    el.dataset.stop = String(i);
    el.append(h('p', 'cap-title', c.title), h('p', 'cap-line', c.line));
    if (c.chip) el.append(h('span', 'cap-chip', CHIP_LABEL[c.chip]));
    return el;
  });
  capWrap.append(...caps);

  const rail = h('nav', 'story-rail');
  rail.setAttribute('aria-label', 'Story stops');
  const dots = CAPTIONS.map((c, i) => {
    const b = h('button', 'dot');
    b.type = 'button';
    b.dataset.stop = String(i);
    b.setAttribute('aria-label', `Stop ${i + 1} of ${STOP_COUNT}: ${c.title}`);
    b.dataset.label = c.title;
    b.addEventListener('click', () => goToStop(i));
    rail.append(b);
    return b;
  });

  let scrub: HTMLInputElement | null = null;
  let scrubOut: HTMLOutputElement | null = null;
  let scrubDragging = false;
  if (deps.setTodScalar) {
    const wrap = h('label', 'scrub');
    const tag = h('span', 'scrub-k', 'Time of day');
    scrub = h('input');
    scrub.type = 'range';
    scrub.min = '0'; scrub.max = '3'; scrub.step = '0.01'; scrub.value = String(deps.getTod?.() ?? 0);
    scrub.setAttribute('aria-label', 'Time of day, continuous');
    scrubOut = h('output', 'scrub-v', todName(Number(scrub.value)));
    scrubOut.setAttribute('aria-live', 'off');
    wrap.append(tag, scrub, scrubOut);
    (document.getElementById('panelScrub') ?? root).append(wrap);
    scrub.addEventListener('pointerdown', () => { scrubDragging = true; });
    scrub.addEventListener('input', () => {
      const t = Number(scrub!.value);
      scrubOut!.textContent = todName(t);
      deps.setTodScalar!(t, false);
    });
    // `change` fires on release for mouse, touch and keyboard alike, so it always ends the drag (one final rebuild).
    scrub.addEventListener('change', () => {
      scrubDragging = false;
      deps.setTodScalar!(Number(scrub!.value), true);
    });
    // A drag that ends without a change (pointer cancelled, focus lost) still needs its final rebuild.
    const abort = () => {
      if (!scrubDragging) return;
      scrubDragging = false;
      deps.setTodScalar!(Number(scrub!.value), true);
    };
    scrub.addEventListener('pointercancel', abort);
    scrub.addEventListener('blur', abort);
  }

  root.prepend(capWrap, rail);
  root.dataset.presenter = 'off';
  document.body.append(root);

  /* ----- state ----- */
  let hidden = false;
  let p = 0;
  let shownCap = -1;
  let shownDot = -1;
  let nearDot = -1;
  let lastScrub = '';
  let prevState = presenter.state;

  const now = () => performance.now();
  const resetRig = () => deps.rig.resetOffsets();
  const maxScroll = () => Math.max(1, document.documentElement.scrollHeight - innerHeight);
  const scrollToP = (q: number, behavior: ScrollBehavior) => window.scrollTo({ top: clamp01(q) * maxScroll(), behavior });

  function setPresenting(on: boolean) {
    document.body.classList.toggle('presenting', on);
  }

  function applyCmd(cmd: { scrollTo?: number; tod?: number } | null) {
    if (!cmd) return;
    if (cmd.tod !== undefined) deps.setTod(cmd.tod);
    if (cmd.scrollTo !== undefined) scrollToP(cmd.scrollTo, 'auto');
  }

  function syncPresenterState() {
    if (presenter.state === prevState) return;
    prevState = presenter.state;
    root.dataset.presenter = prevState;
    document.getElementById('tour')?.setAttribute('aria-pressed', String(prevState !== 'off'));
    setPresenting(prevState === 'playing');
  }

  function startPresenter() {
    resetRig();
    presenter.start(now(), p);
    syncPresenterState();
  }
  function stopPresenter() {
    presenter.stop();
    syncPresenterState();
  }
  function togglePresenter() {
    if (presenter.state === 'off') startPresenter(); else stopPresenter();
  }
  

  function goToStop(i: number) {
    if (hidden) return;
    presenter.input(now());
    syncPresenterState();
    resetRig();
    scrollToP(stopProgress(i), reduced ? 'auto' : 'smooth');
  }

  /* ----- per-frame ----- */
  function refresh(q: number) {
    const near = Math.round(q * (STOP_COUNT - 1));
    const capIdx = Math.abs(q - stopProgress(near)) <= NEAR ? near : -1;
    if (capIdx !== shownCap) {
      if (shownCap >= 0) caps[shownCap].classList.remove('on');
      if (capIdx >= 0) caps[capIdx].classList.add('on');
      shownCap = capIdx;
      capWrap.dataset.stop = String(capIdx);
    }
    if (near !== shownDot) {
      if (shownDot >= 0) { dots[shownDot].removeAttribute('aria-current'); }
      dots[near].setAttribute('aria-current', 'step');
      shownDot = near;
    }
    const atStop = capIdx >= 0 ? near : -1;
    if (atStop !== nearDot) {
      if (nearDot >= 0) dots[nearDot].classList.remove('at');
      if (atStop >= 0) dots[atStop].classList.add('at');
      nearDot = atStop;
    }
    if (scrub && deps.getTod && !scrubDragging) {
      const t = deps.getTod();
      const v = t.toFixed(2);
      if (v !== lastScrub) {
        lastScrub = v;
        scrub.value = v;
        const name = todName(t);
        if (scrubOut && scrubOut.textContent !== name) scrubOut.textContent = name;
      }
    }
  }

  function update(progress: number) {
    if (hidden) return;
    p = clamp01(progress);
    if (presenter.state !== 'off') {
      applyCmd(presenter.tick(now(), p));
      syncPresenterState();
    }
    refresh(p);
  }

  function setHidden(v: boolean) {
    hidden = v;
    root.hidden = v;
    if (v) stopPresenter();
  }

  document.getElementById('tour')?.addEventListener('click', togglePresenter);

  /* ----- input: any user input pauses the presenter ----- */
  const pause = () => { presenter.input(now()); syncPresenterState(); };
  const passive = { passive: true } as const;
  window.addEventListener('wheel', pause, passive);
  window.addEventListener('touchstart', pause, passive);
  window.addEventListener('pointerdown', pause, passive);
  window.addEventListener('keydown', (e) => {
    if (hidden) return;
    const k = e.key.toLowerCase();
    const bare = !(e.metaKey || e.ctrlKey || e.altKey);
    // P and F are presenter controls: they never count as input, or toggling would pause itself.
    if (bare && !isEditable(e.target) && (k === 'p' || k === 'f')) {
      e.preventDefault();
      if (k === 'p') togglePresenter();
      else if (document.fullscreenElement) void document.exitFullscreen?.();
      else void document.documentElement.requestFullscreen?.().catch(() => { /* not allowed here */ });
      return;
    }
    pause();
    if (!bare || isEditable(e.target)) return;
    if (e.key === '[' || e.key === ']') {
      const cur = shownDot >= 0 ? shownDot : Math.round(p * (STOP_COUNT - 1));
      const next = Math.max(0, Math.min(STOP_COUNT - 1, cur + (e.key === ']' ? 1 : -1)));
      e.preventDefault();
      goToStop(next);
    }
  });

  /* ----- deep link: ?stop=0..5, validated like ?tod= ----- */
  const s = params.get('stop');
  if (s !== null && /^\d+$/.test(s) && Number(s) < STOP_COUNT) {
    const i = Number(s);
    const q = stopProgress(i);
    // Without this, a reload restores the previous scroll position; the rig would then damp in from the hero.
    try { history.scrollRestoration = 'manual'; } catch { /* not supported */ }
    deps.rig.prog = q;
    scrollToP(q, 'auto');
    p = q;
  }

  /* ----- ?present=1: start once the veil has lifted, never before ----- */
  if (params.get('present') === '1') {
    const go = () => { if (!hidden) startPresenter(); };
    if (document.body.classList.contains('revealed')) go();
    else {
      const mo = new MutationObserver(() => {
        if (document.body.classList.contains('revealed')) { mo.disconnect(); go(); }
      });
      mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
  }

  return {
    update, setHidden,
    stop: stopPresenter,
    go: (i) => goToStop(Math.max(0, Math.min(STOP_COUNT - 1, i))),
    get stopIndex() { return Math.round(p * (STOP_COUNT - 1)); },
  };
}
