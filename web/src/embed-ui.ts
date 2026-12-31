/**
 * The walkthrough's own interface when it runs inside the website (`?embed=1`): one first-visit hint,
 * stop keys and the look of the control bar. DOM only.
 */
import './embed-ui.css';
import type { Quality } from './config';
import { STOP_COUNT } from './presenter';
import type { Story } from './story';

const SEEN = 'curv:tour-hints';

export interface TourUi {
  /** The view is on screen: start hints and take the keyboard. */
  begin(): void;
  end(): void;
}

export function installTourUi(d: { q: Quality; story: Story | null; canvas: HTMLCanvasElement }): TourUi {
  const $ = (id: string) => document.getElementById(id)!;
  const { story, canvas } = d;
  const touch = matchMedia('(pointer: coarse)').matches;
  const ui = $('ui'), opts = $('opts'), hint = $('hint');
  if (d.q.mobile) document.documentElement.classList.add('lite');

  // the light button names the light that is on
  const label = () => {
    const name = document.querySelector('#tod [aria-checked="true"]')?.textContent ?? 'Light';
    if (opts.textContent !== name) opts.textContent = name;
    opts.setAttribute('aria-label', `Time of day: ${name}`);
  };
  new MutationObserver(label).observe(ui, { subtree: true, attributes: true, attributeFilter: ['aria-checked'] });
  label();

  // one hint, on the first visit only
  let seen = false;
  try { seen = localStorage.getItem(SEEN) === '1'; } catch { /* private mode */ }
  let timer = 0, active = false;

  function dismiss() {
    if (hint.hidden || hint.classList.contains('out')) return;
    clearTimeout(timer);
    hint.classList.add('out');
  }
  ui.addEventListener('click', dismiss);
  canvas.addEventListener('pointerdown', dismiss);
  addEventListener('scroll', () => { if (active && scrollY > 40) dismiss(); }, { passive: true });

  // Arrow, page, Home and End keys step between stops wherever the focus is, except on a control that uses them.
  addEventListener('keydown', (e) => {
    if (!active || !story || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.body.dataset.interior || (e.target as HTMLElement).closest?.('#ui, input, #floorPanel')) return;
    const forward = e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ';
    const back = e.key === 'ArrowUp' || e.key === 'PageUp';
    if (!forward && !back && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    e.stopImmediatePropagation(); // the canvas would otherwise read the arrows as a camera drag
    if (forward || back) story.step(forward ? 1 : -1);
    else story.go(e.key === 'Home' ? 0 : STOP_COUNT - 1);
  }, { capture: true });

  return {
    begin() {
      active = true;
      canvas.focus({ preventScroll: true });
      if (seen) return;
      seen = true;
      try { localStorage.setItem(SEEN, '1'); } catch { /* not stored */ }
      hint.textContent = touch ? 'Swipe up to travel \u00b7 drag to turn' : 'Scroll to travel \u00b7 drag to turn';
      hint.hidden = false;
      hint.classList.remove('out');
      timer = window.setTimeout(dismiss, 4500);
    },
    end() {
      active = false;
      clearTimeout(timer);
      hint.hidden = true;
    },
  };
}
