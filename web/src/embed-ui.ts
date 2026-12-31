/**
 * The walkthrough's own interface when it runs inside the website (`?embed=1`): one hint at a time,
 * a way back to the page at the last stop, stop keys, and a compact control row. DOM only.
 */
import './embed-ui.css';
import type { Quality } from './config';
import type { CameraRig } from './rig';
import { STOP_COUNT } from './presenter';
import type { Story } from './story';

const SEEN = 'curv:tour-hints';
type Hint = 'scroll' | 'drag' | 'light' | 'floor' | 'zoom' | 'help';

export interface TourUi {
  /** The view is on screen: start hints and take the keyboard. */
  begin(onContinue: () => void): void;
  end(): void;
}

export function installTourUi(d: { q: Quality; story: Story | null; rig: CameraRig; canvas: HTMLCanvasElement; floors: boolean }): TourUi {
  const $ = (id: string) => document.getElementById(id)!;
  const { story, canvas } = d;
  const touch = matchMedia('(pointer: coarse)').matches;
  const ui = $('ui'), opts = $('opts'), tour = $('tour'), hint = $('hint');
  if (d.q.mobile) document.documentElement.classList.add('lite');

  // Light, tour and reset sit side by side; the panel keeps the light choices only.
  ui.insertBefore(tour, $('reset'));
  const label = () => {
    const name = document.querySelector('#tod [aria-checked="true"]')?.textContent ?? 'Light';
    if (opts.textContent !== name) opts.textContent = name;
    opts.setAttribute('aria-label', `Time of day: ${name}`);
    const on = tour.getAttribute('aria-pressed') === 'true';
    const t = on ? 'Stop tour' : 'Tour';
    if (tour.textContent !== t) tour.textContent = t;
  };
  new MutationObserver(label).observe(ui, { subtree: true, attributes: true, attributeFilter: ['aria-checked', 'aria-pressed'] });
  label();

  const next = document.createElement('button');
  next.type = 'button'; next.id = 'continue'; next.textContent = 'Continue to the site'; next.hidden = true;
  const help = document.createElement('button');
  help.type = 'button'; help.id = 'help'; help.textContent = '?'; help.setAttribute('aria-label', 'Show controls help');
  document.body.append(next);
  ui.append(help);

  const text: Record<Hint, string> = {
    scroll: touch ? 'Swipe up to travel. Drag sideways to turn.' : 'Scroll to explore',
    drag: 'Drag to look around',
    light: 'Change the light',
    floor: `${touch ? 'Tap' : 'Click'} a floor to step inside`,
    zoom: `Hold ${/Mac/.test(navigator.platform) ? '\u2318' : 'Ctrl'} and scroll to zoom`,
    help: '',
  };
  // everything at once, for whoever asks
  text.help = (touch
    ? ['Swipe up to travel', 'Drag sideways to turn', 'Pinch to zoom', ...(d.floors ? [text.floor] : []), 'Change the light below']
    : ['Scroll or arrow keys to travel', 'Drag to look around', text.zoom, ...(d.floors ? [text.floor] : []), 'Esc to leave']
  ).join('\n');
  let seen: Partial<Record<Hint, 1>> = {};
  try { seen = JSON.parse(localStorage.getItem(SEEN) ?? '{}') as typeof seen; } catch { /* private mode */ }
  let current: Hint | null = null, timer = 0, active = false, onContinue = () => {};

  function dismiss() {
    if (!current) return;
    seen[current] = 1;
    try { localStorage.setItem(SEEN, JSON.stringify(seen)); } catch { /* not stored */ }
    current = null;
    clearTimeout(timer);
    hint.classList.add('out');
  }
  function show(h: Hint, ms = 0) {
    if (!active || seen[h] || current === h) return;
    dismiss();
    current = h;
    hint.textContent = text[h];
    hint.hidden = false;
    hint.classList.remove('out');
    if (ms) timer = window.setTimeout(dismiss, ms);
  }

  next.addEventListener('click', () => onContinue());
  help.addEventListener('click', () => {
    const shown = current === 'help';
    dismiss();
    delete seen.help;
    if (!shown) show('help', 9000);
  });
  tour.addEventListener('click', dismiss);
  opts.addEventListener('click', () => { if (current === 'light') dismiss(); });
  canvas.addEventListener('pointerup', () => { if (current === 'drag') dismiss(); });

  addEventListener('scroll', () => {
    if (!active) return;
    if (current === 'scroll' && scrollY > 40) dismiss();
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    const stop = Math.round((scrollY / max) * (STOP_COUNT - 1));
    next.hidden = stop !== STOP_COUNT - 1;
    if (!next.hidden) { dismiss(); return; }
    // on touch the first hint already covers dragging
    if (stop === 1 && !touch) show('drag', 6000);
    if (stop === 2) show('light', 6000);
    if (stop === 3 && d.floors) show('floor', 6000);
    if (stop === 4 && !touch) show('zoom', 6000);
  }, { passive: true });

  // Arrow, page, Home and End keys step between stops wherever the focus is, except on a control that uses them.
  addEventListener('keydown', (e) => {
    if (!active || !story || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.body.dataset.interior || (e.target as HTMLElement).closest?.('#ui, input, #floorPanel')) return;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? STOP_COUNT - 1
      : e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ' ? story.stopIndex + 1
      : e.key === 'ArrowUp' || e.key === 'PageUp' ? story.stopIndex - 1 : null;
    if (to === null || (e.key === ' ' && (e.target as HTMLElement).tagName === 'BUTTON')) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // the canvas would otherwise read the arrows as a camera drag
    story.go(to);
  }, { capture: true });

  return {
    begin(cont) {
      active = true;
      onContinue = cont;
      next.hidden = true;
      canvas.focus({ preventScroll: true });
      show('scroll', touch ? 6000 : 0); // on touch it borrows the caption's place, so it gives it back
    },
    end() {
      active = false;
      current = null;
      clearTimeout(timer);
      hint.hidden = true;
      next.hidden = true;
    },
  };
}
