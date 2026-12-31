/**
 * The hero: film, then (on request) the live 3D view painted in over the film's last frame.
 *
 *   film -> held -> loading -> revealing -> live -> held
 *
 * The 3D app runs in a same-origin iframe (walkthrough.html?embed=1) that is created on first entry and
 * kept, paused, after exit, so coming back costs nothing and the renderer is never thrown away.
 */
import type { CurvEmbed } from '../embed';
import { dissolve } from './dust';
import { plates } from './plates';

type State = 'film' | 'held' | 'loading' | 'revealing' | 'live';

const BOOT_TIMEOUT = 60_000;

export function hero(reduceMotion: boolean, onState: (state: State) => void) {
  const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
  const root = $('hero'), stage = $('stage'), film = $<HTMLVideoElement>('film');
  const copy = $('copy'), dust = $<HTMLCanvasElement>('dust');
  const enter = $<HTMLButtonElement>('enter'), skip = $('skip');
  const loading = $('loading'), rule = $('rule'), fill = $('fill'), stageText = $('loading-text');
  const floors = plates($<SVGSVGElement>('plates'));
  const paint = (v: number, label = 'Opening') => {
    floors(v);
    fill.style.transform = `scaleX(${v})`;
    rule.setAttribute('aria-valuenow', String(Math.round(v * 100)));
    if (stageText.textContent !== label) stageText.textContent = label;
  };
  const problem = $('problem'), controls = $('controls'), osm = $('osm');
  const portrait = matchMedia('(max-aspect-ratio: 619/1000)');
  // whichever plate the browser picked for the still, so the reveal paints over the same pixels
  const plate = () => $<HTMLImageElement>('still').querySelector('img')!.currentSrc;

  let state: State = 'held';
  let frame: HTMLIFrameElement | null = null;
  let app: CurvEmbed | null = null;
  let attempt = 0;
  let poll = 0;
  let leaveTimer = 0;
  let leaving: Promise<void> | null = null;

  const to = (next: State) => {
    state = next;
    root.dataset.state = next;
    root.classList.toggle('playing', next === 'film');
    root.classList.toggle('entered', next === 'revealing' || next === 'live');
    // the hero fills the dynamic viewport while the walkthrough is in it; set before the reveal so nothing resizes during it
    root.classList.toggle('full', next === 'loading' || next === 'revealing' || next === 'live');
    skip.hidden = next !== 'film';
    loading.hidden = next !== 'loading';
    controls.hidden = next !== 'live';
    osm.hidden = next !== 'revealing' && next !== 'live';
    document.body.classList.toggle('locked', next === 'loading' || next === 'revealing' || next === 'live');
    if (frame) frame.inert = next !== 'live'; // a hidden or paused view must not take focus
    onState(next);
  };

  // ---------------------------------------------------------------- film

  function endFilm() {
    if (state !== 'film') return;
    to('held');
    film.pause();
    film.classList.remove('on'); // the still underneath is the same frame
  }

  function playFilm() {
    const save = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (reduceMotion || save || scrollY > innerHeight * 0.5) return to('held');
    const shape = portrait.matches ? 'portrait' : 'wide';
    film.poster = `./media/first-${shape}.jpg`;
    // the 4K film only where the screen can show it
    const uhd = shape === 'wide' && Math.max(innerWidth, innerHeight * (1920 / 818)) * devicePixelRatio > 2560;
    film.src = `./media/hero-${shape}${uhd ? '-4k' : ''}.mp4`;
    film.classList.add('on');
    film.addEventListener('ended', endFilm, { once: true });
    film.addEventListener('error', endFilm, { once: true });
    to('film');
    film.play().catch(endFilm); // autoplay refused (low power mode, policy): show the final frame
    // A stalled connection must never hold the page hostage.
    setTimeout(() => { if (state === 'film' && film.currentTime === 0) endFilm(); }, 6000);
  }

  // A different film is needed if the screen changes shape mid-play; the final frame is correct for both.
  portrait.addEventListener('change', () => endFilm());
  skip.addEventListener('click', () => { endFilm(); enter.focus({ preventScroll: true }); });

  // ---------------------------------------------------------------- 3D

  /** Throws the 3D app away; the next entry boots a new one. */
  function discard() {
    clearInterval(poll);
    attempt++;
    frame?.remove();
    frame = null;
    app = null;
  }

  function fail(message: string) {
    discard();
    stage.classList.remove('gone');
    root.classList.remove('dusting');
    to('held');
    $('problem-text').textContent = message;
    problem.hidden = false;
    $('retry').focus();
  }

  function boot(): Promise<CurvEmbed> {
    const f = document.createElement('iframe');
    f.title = 'Interactive 3D view of the CURV tower. Drag to look around.';
    f.src = './walkthrough.html?embed=1';
    f.inert = true;
    root.insertBefore(f, stage);
    frame = f;
    return new Promise((resolve, reject) => {
      const t0 = performance.now();
      const wait = window.setInterval(() => {
        if (frame !== f) return clearInterval(wait);
        const api = (f.contentWindow as (Window & { curvEmbed?: CurvEmbed }) | null)?.curvEmbed;
        if (api) {
          clearInterval(wait);
          poll = window.setInterval(() => paint(Math.min(1, api.progress()), api.stage()), 120);
          f.contentWindow!.addEventListener('keydown', onKey);
          f.contentDocument!.getElementById('gl')?.addEventListener('webglcontextlost', () => {
            // Lost while the visitor is reading the page: say nothing, rebuild on the next entry.
            if (state === 'held') discard();
            else fail('The graphics context was lost. Try again to restart the 3D view.');
          });
          api.ready.then(() => resolve(api), reject);
        } else if (performance.now() - t0 > BOOT_TIMEOUT) {
          clearInterval(wait);
          reject(new Error('timeout'));
        }
      }, 60);
      setTimeout(() => { if (frame === f && !app) reject(new Error('timeout')); }, BOOT_TIMEOUT);
    });
  }

  async function enter3d() {
    if (state !== 'held' && state !== 'film') return;
    endFilm();
    problem.hidden = true;
    if (!document.createElement('canvas').getContext('webgl2')) return fail('This browser cannot show 3D graphics (WebGL 2 is unavailable).');
    const mine = ++attempt;
    scrollTo({ top: root.offsetTop, behavior: 'auto' });
    paint(app ? 1 : 0, app ? 'Returning' : 'Opening');
    to('loading');
    $('cancel').focus({ preventScroll: true });
    try {
      if (!app) {
        // start-up stalls the page for a moment: let the loading view finish fading in first
        await new Promise((r) => setTimeout(r, reduceMotion ? 0 : 520));
        if (mine !== attempt) return;
        app = await boot();
      }
      else {
        if (leaveTimer) settle(); // came back before the last visit was tidied away
        await leaving;
        app.resume();
      }
      if (mine !== attempt) return;
      clearInterval(poll);
      paint(1, 'Ready');
      to('revealing');
      if (!reduceMotion) {
        root.classList.add('dusting');
        await dissolve(dust, [...copy.querySelectorAll('[data-dust]')]);
        if (mine !== attempt) return;
      }
      await app.reveal(new URL(plate(), location.href).href, reduceMotion ? 1 : 2400, () => { if (mine === attempt) stage.classList.add('gone'); });
      if (mine !== attempt) return;
      to('live');
      frame!.focus({ preventScroll: true });
      app.start();
    } catch {
      if (mine === attempt) fail('The 3D view could not start on this device or connection.');
    }
  }

  /** Resets the walkthrough for the next visit. Runs once the still covers it again. */
  function settle() {
    clearTimeout(leaveTimer);
    leaveTimer = 0;
    leaving = app?.leave() ?? null;
  }

  function exit3d() {
    if (state === 'held' || state === 'film') return;
    attempt++;
    clearInterval(poll);
    // Leaving mid-load discards the half-booted frame; a finished one is kept for the next visit.
    if (!app) { frame?.remove(); frame = null; }
    stage.classList.remove('gone');
    root.classList.remove('dusting');
    to('held');
    clearTimeout(leaveTimer);
    leaveTimer = app ? window.setTimeout(settle, 550) : 0;
    enter.focus({ preventScroll: true });
  }

  function onKey(e: KeyboardEvent) {
    // Escape closes the innermost layer first: a panel inside the walkthrough, then the walkthrough itself
    if (e.key !== 'Escape' || e.defaultPrevented || (state === 'live' && app?.escape())) return;
    exit3d();
  }

  enter.addEventListener('click', enter3d);
  $('cancel').addEventListener('click', exit3d);
  $('exit').addEventListener('click', exit3d);
  $('retry').addEventListener('click', enter3d);
  $('dismiss').addEventListener('click', () => { problem.hidden = true; enter.focus(); });
  addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', () => {
    if (state === 'live') document.hidden ? app?.pause() : app?.resume();
    if (state === 'film') document.hidden ? film.pause() : film.play().catch(endFilm);
  });

  playFilm();
}
