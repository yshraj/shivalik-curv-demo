/**
 * Loader controller. Touches the DOM only; it must not import three or anything WebGL, so the
 * loading UI can never depend on the thing it is waiting for.
 *
 * Two quantities are kept apart:
 *  - actual: how much of the real start-up work has finished. Moves only when something observable
 *    completes (bytes received, a build step finished, a compile resolved) and never goes backwards.
 *  - shown: what the bar and counter display. It eases toward `actual`, can never run ahead of it,
 *    and reaches 100 only after `finish()` says the scene is interactive.
 *
 * Work runs in parallel (model download and decode overlap with the city build), so the work is
 * split into tracks. The stage label names the first track that is still open, which is what the
 * user is actually waiting for.
 */
export type Track = 'prepare' | 'architecture' | 'environment' | 'rendering' | 'finalize';
export type LoaderState = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Track weights are the measured share of start-up wall time on the reference machine (see
 * deliverables/web/LOADER_PERFORMANCE_AUDIT.md), rounded. Within a track the fraction comes only
 * from observable units: bytes of the model, finished city steps, finished compile steps.
 */
export const TRACKS: { id: Track; label: string; weight: number }[] = [
  { id: 'prepare', label: 'Preparing experience', weight: 0.08 },
  { id: 'architecture', label: 'Loading architecture', weight: 0.1 },
  { id: 'environment', label: 'Building environment', weight: 0.45 },
  { id: 'rendering', label: 'Preparing rendering', weight: 0.27 },
  { id: 'finalize', label: 'Finalizing experience', weight: 0.1 },
];
const READY_LABEL = 'Ready';
const TWEEN_MS = 450, FINISH_MS = 240;
/** The slow notice appears only after this long without any observable progress. */
export const STALL_MS = 8000;

export interface LoaderEvent { t: number; type: string; track?: Track; actual: number; label: string }

const easeOut = (x: number) => 1 - Math.pow(1 - x, 3); // matches cubic-bezier(.33, 1, .68, 1) on #bar

export class Loader {
  private el = {
    veil: document.getElementById('veil')!, bar: document.getElementById('bar')!, num: document.getElementById('ldNum')!,
    stage: document.getElementById('ldStage')!, slow: document.getElementById('ldSlow')!, rule: document.getElementById('ldRule')!,
  };
  private frac = new Map<Track, number>();
  state: LoaderState = 'idle';
  /** Real completed work, 0..1. Monotonic within an attempt. */
  actual = 0;
  /** Displayed value, 0..1. Never greater than `actual`. */
  shown = 0;
  /** Attempt counter. Work from an older attempt is ignored. */
  attempt = 0;
  events: LoaderEvent[] = [];
  private from = 0; private tweenStart = 0; private tweenMs = TWEEN_MS;
  private raf = 0;
  private lastProgress = 0;
  private label = TRACKS[0].label;
  private shownInt = -1;
  private resolveFinish: (() => void) | null = null;
  private tAttempt = 0;

  /** What is being worked on now, in words. */
  get stage(): string { return this.label; }

  /** Start (or restart) an attempt. Restores every piece of loader state, including the veil. */
  begin(): number {
    this.attempt++;
    cancelAnimationFrame(this.raf);
    this.frac.clear();
    this.actual = 0; this.shown = 0; this.from = 0; this.shownInt = -1;
    this.state = 'loading';
    this.events = [];
    this.tAttempt = performance.now();
    this.lastProgress = this.tAttempt;
    const { veil, bar, slow } = this.el;
    veil.classList.remove('gone');
    document.body.classList.remove('revealed');
    veil.dataset.state = 'loading';
    veil.removeAttribute('aria-busy');
    bar.style.transition = 'none';
    bar.style.transform = 'scaleX(0)';
    void bar.offsetWidth; // commit the reset before transitions come back
    bar.style.transition = '';
    slow.hidden = true;
    this.paint(0);
    this.setLabel(TRACKS[0].label, true);
    this.log('begin');
    this.raf = requestAnimationFrame(this.step);
    return this.attempt;
  }

  /** Report observable progress for a track. `fraction` is 0..1 of that track's measurable units. */
  progress(attempt: number, track: Track, fraction: number) {
    if (attempt !== this.attempt || this.state !== 'loading') return;
    const prev = this.frac.get(track) ?? 0;
    const f = Math.min(1, Math.max(prev, fraction));
    if (f === prev && this.frac.has(track)) return;
    this.frac.set(track, f);
    const total = TRACKS.reduce((s, t) => s + t.weight * (this.frac.get(t.id) ?? 0), 0);
    // finish() owns the last unit; real work alone may not display 100
    const next = Math.min(0.995, Math.max(this.actual, total));
    if (next > this.actual) this.retarget(next, TWEEN_MS);
    this.lastProgress = performance.now();
    this.el.slow.hidden = true;
    const open = TRACKS.find((t) => (this.frac.get(t.id) ?? 0) < 1) ?? TRACKS[TRACKS.length - 1];
    if (open.label !== this.label) this.setLabel(open.label);
    this.log('progress', track);
  }

  /** The scene is rendered and interactive: complete the bar, then lift the veil. */
  finish(attempt: number): Promise<void> {
    if (attempt !== this.attempt || this.state !== 'loading') return Promise.resolve();
    this.state = 'ready';
    this.setLabel(READY_LABEL);
    this.retarget(1, FINISH_MS);
    this.log('finish');
    // Completion is time-based, not frame-based: a slow device may render few frames, and the veil must not wait for them.
    return new Promise((res) => {
      this.resolveFinish = res;
      setTimeout(() => this.complete(attempt), FINISH_MS);
    });
  }

  /** Stop and show the failure. The veil stays; the caller shows its own message and retry. */
  fail(attempt: number) {
    if (attempt !== this.attempt) return;
    this.state = 'error';
    cancelAnimationFrame(this.raf);
    this.el.veil.dataset.state = 'error';
    this.log('fail');
  }

  /** Abandon the current attempt (retry in flight, page teardown). */
  cancel() {
    this.attempt++;
    cancelAnimationFrame(this.raf);
    if (this.state === 'loading') this.state = 'idle';
  }

  private retarget(to: number, ms: number) {
    this.from = this.shown;
    this.actual = to;
    this.tweenStart = performance.now();
    this.tweenMs = ms;
    this.el.bar.style.transitionDuration = `${ms}ms`;
    this.el.bar.style.transform = `scaleX(${to})`;
  }

  private step = (now: number) => {
    if (this.state !== 'loading' && this.state !== 'ready') return;
    // rAF timestamps can precede a performance.now() taken earlier in the same frame, so clamp both ends
    const k = Math.min(1, Math.max(0, (now - this.tweenStart) / this.tweenMs));
    this.shown = Math.min(this.actual, this.from + (this.actual - this.from) * easeOut(k));
    this.paint(this.shown);
    if (this.state === 'loading' && now - this.lastProgress > STALL_MS && this.el.slow.hidden) {
      const open = TRACKS.find((t) => (this.frac.get(t.id) ?? 0) < 1);
      this.el.slow.textContent = `Still ${open ? open.label.toLowerCase() : 'working'}. This is taking longer than usual.`;
      this.el.slow.hidden = false;
      this.log('slow');
    }
    this.raf = requestAnimationFrame(this.step);
  };

  private complete(attempt: number) {
    if (attempt !== this.attempt || this.state !== 'ready') return;
    cancelAnimationFrame(this.raf);
    this.shown = 1;
    this.paint(1);
    this.el.veil.dataset.state = 'ready';
    this.el.veil.classList.add('gone');
    document.body.classList.add('revealed');
    this.log('gone');
    this.resolveFinish?.(); this.resolveFinish = null;
  }

  private paint(v: number) {
    const n = Math.round(v * 100);
    if (n === this.shownInt) return;
    this.shownInt = n;
    this.el.num.textContent = String(n).padStart(3, '0');
    if (n % 5 === 0 || n === 100) this.el.rule.setAttribute('aria-valuenow', String(n));
  }

  private setLabel(text: string, instant = false) {
    this.label = text;
    const s = this.el.stage;
    if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches || !s.animate) { s.textContent = text; return; }
    s.textContent = text;
    s.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.16, 1, .3, 1)' });
  }

  private log(type: string, track?: Track) {
    this.events.push({ t: Math.round(performance.now() - this.tAttempt), type, track, actual: +this.actual.toFixed(3), label: this.label });
  }
}
