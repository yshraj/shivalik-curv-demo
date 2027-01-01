/**
 * First-visit guide to the walkthrough controls: a spotlight that glides from control to control with a
 * card beside it. Rebuilt in plain DOM from the public preview of 21st.dev's "Product Tour"
 * (@laziekiki/product-tour); its source was not available. Runs in the walkthrough iframe, but the Exit
 * button it explains belongs to the page around it.
 */
const SEEN = 'curv:guide-done';

interface Step {
  title: string;
  body: string;
  /** The control being explained; none for the introduction. */
  target?: () => HTMLElement | null;
}

export interface Guide {
  /** Open on the first visit only. */
  auto(): void;
  open(): void;
  /** Close without remembering (the walkthrough is going away). */
  hide(): void;
  /** Close as the visitor asked to. False when it was not open. */
  dismiss(): boolean;
}

const q = (s: string) => () => document.querySelector<HTMLElement>(s);
const outer = (s: string) => () => (window.frameElement ? window.parent.document.querySelector<HTMLElement>(s) : null);

function steps(touch: boolean, lite: boolean): Step[] {
  return [
    {
      title: 'Move around the tower',
      body: touch
        ? 'Swipe up to travel along the path. Drag sideways to turn the view; Reset view then appears to put it back.'
        : 'Scroll to travel along the path. Drag to turn the view; Reset view then appears to put it back. Click a floor to inspect it.',
    },
    { title: 'Previous viewpoint', body: 'The left arrow flies back one viewpoint.', target: q('.nv-prev') },
    { title: 'Viewpoints', body: 'Six dots, one per viewpoint. The name above shows where you are; pick a dot to fly there.', target: q('.nv-mid') },
    { title: 'Next viewpoint', body: 'The right arrow flies to the next viewpoint. During the camera tour it also finishes the tour.', target: q('.nv-next') },
    { title: 'Light', body: lite ? 'Names the light that is on. Open it to choose by name.' : 'Names the light that is on. Open it to choose by name, slide through the day, or read about the visualisation.', target: q('#opts') },
    { title: 'Start tour', body: 'A guided flight through five viewpoints. Use the arrows to move on; press End tour to stop.', target: q('#tour') },
    { title: 'Time of day', body: lite ? 'Day, dusk or night: tap an icon to relight the scene.' : 'Day, golden hour, dusk or night: pick an icon to relight the scene.', target: q('#daynight') },
    { title: 'Guide', body: 'Opens these tips again whenever you need them.', target: q('#guideBtn') },
    {
      title: 'Exit',
      body: touch ? 'Leaves the walkthrough and returns to the page.' : 'Leaves the walkthrough and returns to the page. Esc does the same.',
      target: outer('#exit'),
    },
  ];
}

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = '') => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};
const button = (cls: string, text: string) => {
  const b = h('button', cls, text);
  b.type = 'button';
  return b;
};

export function createGuide(opts: { touch: boolean; lite: boolean; onClose(): void }): Guide {
  const root = h('div', 'guide');
  root.hidden = true;
  const spot = h('div', 'guide-spot');
  const card = h('div', 'guide-card');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'guideTitle');
  card.setAttribute('aria-describedby', 'guideBody');
  const title = h('h2', 'guide-title');
  title.id = 'guideTitle';
  const body = h('p', 'guide-body');
  body.id = 'guideBody';
  const close = button('guide-x', '×');
  close.setAttribute('aria-label', 'Close guide');
  const dots = h('div', 'guide-dots');
  dots.setAttribute('aria-hidden', 'true');
  const skip = button('guide-skip', 'Skip'), back = button('guide-back', 'Back'), next = button('guide-next', 'Next');
  const foot = h('div', 'guide-foot');
  foot.append(dots, skip, back, next);
  card.append(title, close, body, foot);
  root.append(spot, card);
  document.body.append(root);

  let list: Step[] = [];
  let at = 0;

  /** Where the control is on this document's screen, including one that belongs to the page around the iframe. */
  function rectOf(el: HTMLElement) {
    const r = el.getBoundingClientRect();
    if (el.ownerDocument === document) return r;
    const f = window.frameElement!.getBoundingClientRect();
    return new DOMRect(r.x - f.x, r.y - f.y, r.width, r.height);
  }

  function place() {
    if (root.hidden) return;
    const target = list[at].target?.() ?? null;
    const vw = document.documentElement.clientWidth, vh = innerHeight;
    const w = card.offsetWidth, ch = card.offsetHeight, gap = 14, edge = 12;
    let x = (vw - w) / 2, y = vh - ch - 128; // the introduction sits low, clear of the tower's upper floors
    let r = new DOMRect(vw / 2, y + ch / 2, 0, 0);
    if (target) {
      r = rectOf(target);
      x = r.x + r.width / 2 - w / 2;
      y = r.y + r.height / 2 > vh / 2 ? r.y - gap - ch : r.bottom + gap;
    }
    const pad = target ? 6 : 0;
    Object.assign(spot.style, { left: `${r.x - pad}px`, top: `${r.y - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px` });
    spot.classList.toggle('none', !target);
    card.style.left = `${Math.max(edge, Math.min(x, vw - w - edge))}px`;
    card.style.top = `${Math.max(edge, Math.min(y, vh - ch - edge))}px`;
  }

  function show(i: number) {
    at = i;
    const s = list[i];
    title.textContent = s.title;
    body.textContent = s.body;
    back.hidden = i === 0;
    next.textContent = i === list.length - 1 ? 'Done' : 'Next';
    [...dots.children].forEach((d, k) => d.classList.toggle('on', k === i));
    place();
  }

  function open() {
    // only controls that are on screen get a step
    list = steps(opts.touch, opts.lite).filter((s) => !s.target || !!s.target()?.getClientRects().length);
    dots.replaceChildren(...list.map(() => h('i', '')));
    root.hidden = false;
    document.documentElement.classList.add('guiding');
    show(0);
    next.focus({ preventScroll: true });
  }

  function hide() {
    root.hidden = true;
    document.documentElement.classList.remove('guiding');
  }

  function dismiss() {
    if (root.hidden) return false;
    try { localStorage.setItem(SEEN, '1'); } catch { /* private mode: it will offer itself again */ }
    hide();
    opts.onClose();
    return true;
  }

  next.addEventListener('click', () => (at === list.length - 1 ? dismiss() : show(at + 1)));
  back.addEventListener('click', () => { show(at - 1); if (back.hidden) next.focus(); });
  skip.addEventListener('click', dismiss);
  close.addEventListener('click', dismiss);
  addEventListener('resize', place);

  // Registered before the walkthrough's own key handlers, so none of them acts while the guide is open.
  addEventListener('keydown', (e) => {
    if (root.hidden) return;
    e.stopImmediatePropagation(); // Enter and Space still press the focused button
    if (e.key === 'Escape') { e.preventDefault(); dismiss(); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); if (at < list.length - 1) show(at + 1); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); if (at > 0) show(at - 1); return; }
    if (e.key === 'Tab') {
      e.preventDefault();
      const f = [close, skip, back, next].filter((b) => !b.hidden);
      const i = f.indexOf(document.activeElement as HTMLButtonElement);
      f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  }, { capture: true });

  return {
    auto() {
      let seen = false;
      try { seen = localStorage.getItem(SEEN) === '1'; } catch { /* private mode */ }
      if (!seen) open();
    },
    open,
    hide,
    dismiss,
  };
}
