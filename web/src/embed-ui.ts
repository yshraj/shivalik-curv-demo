/**
 * The walkthrough's own interface when it runs inside the website (`?embed=1`): the time-of-day switch,
 * the first-visit guide, stop keys and the look of the controls. DOM only.
 */
import './embed-ui.css';
import type { Quality } from './config';
import { createGuide } from './guide';
import { STOP_COUNT } from './presenter';
import type { Story } from './story';

export interface TourUi {
  /** The view is on screen: offer the guide and take the keyboard. */
  begin(): void;
  end(): void;
  /** Close the guide. False when it was not open. */
  escape(): boolean;
}

// lucide "sun", "moon" and "circle-question-mark" (ISC), the icon set the 21st.dev Theme Switcher uses
const icon = (paths: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const SUN = icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>');
const MOON = icon('<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>');
const SUNSET = icon('<path d="M12 10V2M4.93 10.93l1.41 1.41M2 18h2M20 18h2M19.07 10.93l-1.41 1.41M22 22H2M16 6l-4 4-4-4M16 18a4 4 0 0 0-8 0"/>');
const CLOUD_MOON = icon('<path d="M13 16a3 3 0 1 1 0 6H7a5 5 0 1 1 4.9-6z"/><path d="M10.1 9A6 6 0 0 1 16 4a4.24 4.24 0 0 0 6 6 6 6 0 0 1-3 5.197"/>');
const HELP = icon('<path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>');

/**
 * Time of day, always on screen: a port of 21st.dev's Theme Switcher (@haydenbleasel) carrying the light
 * panel's own choices. It presses those radios, so the scene has one source of truth.
 */
function timeSwitch(lite: boolean) {
  const modes = [['Day', SUN], ['Golden', SUNSET], ['Dusk', CLOUD_MOON], ['Night', MOON]]
    .map(([name, svg], t) => ({ name, svg, t }))
    .filter((m) => !(lite && m.t === 1)); // as in the panel: phones have no golden hour
  const radio = (t: number) => document.querySelector<HTMLButtonElement>(`#tod [data-t="${t}"]`)!;
  const box = document.createElement('div');
  box.id = 'daynight';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Time of day');
  box.innerHTML = '<i aria-hidden="true"></i>' + modes.map((m) => `<button type="button" aria-label="${m.name}" title="${m.name}">${m.svg}</button>`).join('');
  const buttons = [...box.querySelectorAll('button')];
  buttons.forEach((b, k) => b.addEventListener('click', () => radio(modes[k].t).click()));
  const sync = () => {
    const t = Number(document.querySelector<HTMLElement>('#tod [aria-checked="true"]')?.dataset.t ?? 0);
    const on = modes.findIndex((m) => m.t === t);
    buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(k === on)));
    box.style.setProperty('--on', String(Math.max(0, on)));
    box.classList.toggle('night', t >= 2);
  };
  new MutationObserver(sync).observe(document.getElementById('tod')!, { subtree: true, attributes: true, attributeFilter: ['aria-checked'] });
  sync();
  return box;
}

export function installTourUi(d: { q: Quality; story: Story | null; canvas: HTMLCanvasElement }): TourUi {
  const $ = (id: string) => document.getElementById(id)!;
  const { story, canvas } = d;
  const touch = matchMedia('(pointer: coarse)').matches;
  const ui = $('ui'), opts = $('opts');
  if (d.q.mobile) document.documentElement.classList.add('lite');

  // the light button names the light that is on
  const label = () => {
    const name = document.querySelector('#tod [aria-checked="true"]')?.textContent ?? 'Light';
    if (opts.textContent !== name) opts.textContent = name;
    opts.setAttribute('aria-label', `Time of day: ${name}`);
  };
  new MutationObserver(label).observe(ui, { subtree: true, attributes: true, attributeFilter: ['aria-checked'] });
  label();

  const top = document.createElement('div');
  top.id = 'topctl';
  const guideBtn = document.createElement('button');
  guideBtn.type = 'button';
  guideBtn.id = 'guideBtn';
  guideBtn.setAttribute('aria-label', 'Guide to the controls');
  guideBtn.title = 'Guide';
  guideBtn.innerHTML = HELP;
  top.append(guideBtn, timeSwitch(d.q.mobile));
  document.body.append(top);

  let active = false;
  // created before the key handler below, so an open guide hears keys first
  const guide = createGuide({ touch, lite: d.q.mobile, onClose: () => canvas.focus({ preventScroll: true }) });
  guideBtn.addEventListener('click', () => {
    if (!$('panel').hidden) opts.click(); // an open light panel would sit under the spotlight
    guide.open();
  });

  // Arrow, page, Home and End keys step between stops wherever the focus is, except on a control that uses them.
  addEventListener('keydown', (e) => {
    if (!active || !story || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.body.dataset.interior || (e.target as HTMLElement).closest?.('#ui, #topctl, input, #floorPanel')) return;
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
      guide.auto();
    },
    end() {
      active = false;
      guide.hide();
    },
    escape: () => guide.dismiss(),
  };
}
