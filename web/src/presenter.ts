/**
 * Presenter: an automatic, scripted tour through the six camera stops (D-PRES).
 *
 * Pure state machine. No DOM, no CSS and no three.js, so it runs under plain Node in
 * tests/unit/presenter.spec.ts. The caller supplies the clock (`now`, milliseconds) and the
 * observed scroll progress (`p`, 0..1) on every tick, and applies the commands it returns.
 * The presenter never touches the camera rig: it only proposes scroll progress and TOD changes.
 */

/** Number of camera stops. Stop i sits at scroll progress i / (STOP_COUNT - 1), matching rig.ts KEYS. */
export const STOP_COUNT = 6;
export const stopProgress = (i: number) => i / (STOP_COUNT - 1);

export type Step =
  | { kind: 'tod'; to: number }
  | { kind: 'move'; to: number; ms: number }
  | { kind: 'hold'; ms: number };

/** A command for the caller. `scrollTo` is scroll progress 0..1; `tod` is a preset index. */
export interface Cmd { scrollTo?: number; tod?: number }

export type PresenterState = 'off' | 'playing' | 'paused';

export interface PresenterOpts {
  script: readonly Step[];
  /** Reduced motion: moves become cuts and holds are 1.5x longer. */
  reduced: boolean;
  /** Idle time after the last input before a paused presenter resumes. */
  resumeIdleMs?: number;
}

/**
 * The tour, as data. Day tour through stops 0..5, then the hero under golden, dusk and night,
 * a hold on the night aerial, and a loop back to the day hero. Stop indices are validated by
 * the caller; TOD indices follow the radio order in index.html (0 Day, 1 Golden, 2 Dusk, 3 Night).
 */
export const DEFAULT_SCRIPT: readonly Step[] = [
  { kind: 'tod', to: 0 },
  { kind: 'move', to: stopProgress(0), ms: 1800 },
  { kind: 'hold', ms: 6000 },
  ...[1, 2, 3, 4, 5].flatMap((i): Step[] => [
    { kind: 'move', to: stopProgress(i), ms: 5000 },
    { kind: 'hold', ms: 6000 },
  ]),
  { kind: 'move', to: stopProgress(0), ms: 6000 },
  { kind: 'tod', to: 1 },
  { kind: 'hold', ms: 6000 },
  { kind: 'tod', to: 2 },
  { kind: 'hold', ms: 6000 },
  { kind: 'tod', to: 3 },
  { kind: 'hold', ms: 6000 },
  { kind: 'move', to: stopProgress(5), ms: 7000 },
  { kind: 'hold', ms: 12000 },
  { kind: 'tod', to: 0 },
  { kind: 'move', to: stopProgress(0), ms: 8000 },
];

const smooth = (k: number) => k * k * (3 - 2 * k);

export class Presenter {
  private script: readonly Step[];
  private reduced: boolean;
  private idleMs: number;
  private _state: PresenterState = 'off';
  private idx = 0;
  private stepStart = 0;
  private startP = 0;
  private lastInput = 0;

  constructor(opts: PresenterOpts) {
    if (opts.script.length === 0) throw new Error('presenter script is empty');
    this.script = opts.script;
    this.reduced = opts.reduced;
    this.idleMs = opts.resumeIdleMs ?? 20000;
  }

  get state(): PresenterState { return this._state; }
  get stepIndex(): number { return this.idx; }

  /** Begin the tour from the first step, starting from observed progress `p`. */
  start(now: number, p: number): void {
    this._state = 'playing';
    this.idx = 0;
    this.stepStart = now;
    this.startP = clamp01(p);
  }

  stop(): void { this._state = 'off'; }

  /** Any user input. A playing presenter pauses; a paused one restarts its idle clock. */
  input(now: number): void {
    if (this._state === 'off') return;
    this._state = 'paused';
    this.lastInput = now;
  }

  /** Advance to `now`. Returns the command for this frame, or null when nothing should change. */
  tick(now: number, p: number): Cmd | null {
    if (this._state === 'off') return null;
    if (this._state === 'paused') {
      if (now - this.lastInput < this.idleMs) return null;
      // resume: restart the current step from wherever the user left the page
      this._state = 'playing';
      this.stepStart = now;
      this.startP = clamp01(p);
    }
    // Skip zero-length steps and emit at most one scroll command per frame.
    for (let guard = 0; guard < this.script.length * 2; guard++) {
      const s = this.script[this.idx];
      if (s.kind === 'tod') {
        this.advance(now, p);
        return { tod: s.to };
      }
      if (s.kind === 'move') {
        const ms = this.reduced ? 0 : s.ms;
        if (ms <= 0) {
          this.advance(now, p);
          return { scrollTo: clamp01(s.to) };
        }
        const k = Math.min(1, (now - this.stepStart) / ms);
        if (k >= 1) this.advance(now, p);
        return { scrollTo: clamp01(this.startP + (s.to - this.startP) * smooth(k)) };
      }
      // hold
      const ms = this.reduced ? s.ms * 1.5 : s.ms;
      if (now - this.stepStart < ms) return null;
      this.advance(now, p);
    }
    return null;
  }

  private advance(now: number, p: number) {
    this.idx = (this.idx + 1) % this.script.length;
    this.stepStart = now;
    this.startP = clamp01(p);
  }
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
