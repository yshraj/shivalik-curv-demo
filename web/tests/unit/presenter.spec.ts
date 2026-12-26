import { test, expect } from '@playwright/test';
import { DEFAULT_SCRIPT, Presenter, STOP_COUNT, stopProgress, type Step } from '../../src/presenter';

/** Run the presenter on a fake clock, feeding back the scroll position it commands (as the real page does). */
function run(script: readonly Step[], opts: { reduced?: boolean; resumeIdleMs?: number } = {}) {
  const pr = new Presenter({ script, reduced: opts.reduced ?? false, resumeIdleMs: opts.resumeIdleMs });
  let p = 0;
  let now = 0;
  const frame = (ms: number) => {
    const out: { t: number; cmd: ReturnType<Presenter['tick']> }[] = [];
    for (let end = now + ms; now < end; now += 16) {
      const cmd = pr.tick(now, p);
      if (cmd?.scrollTo !== undefined) p = cmd.scrollTo;
      if (cmd) out.push({ t: now, cmd });
    }
    return out;
  };
  return { pr, frame, get p() { return p; }, set p(v: number) { p = v; }, get now() { return now; }, set now(v: number) { now = v; } };
}

test('stops are evenly spaced over scroll progress, six of them', () => {
  expect(STOP_COUNT).toBe(6);
  expect([0, 1, 2, 3, 4, 5].map(stopProgress)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
});

test('the default script only names valid stops and TOD presets, and every move has a target in 0..1', () => {
  for (const s of DEFAULT_SCRIPT) {
    if (s.kind === 'tod') expect([0, 1, 2, 3]).toContain(s.to);
    if (s.kind === 'move') {
      expect(s.to).toBeGreaterThanOrEqual(0);
      expect(s.to).toBeLessThanOrEqual(1);
      expect(s.ms).toBeGreaterThan(0);
    }
    if (s.kind === 'hold') expect(s.ms).toBeGreaterThan(0);
  }
  // the day tour visits every stop
  const visited = new Set(DEFAULT_SCRIPT.filter((s) => s.kind === 'move').map((s) => (s as { to: number }).to.toFixed(2)));
  expect(visited.size).toBe(STOP_COUNT);
});

test('off by default: no commands until started', () => {
  const r = run(DEFAULT_SCRIPT);
  expect(r.pr.state).toBe('off');
  expect(r.frame(10000)).toEqual([]);
});

test('eased transit reaches the target exactly, is monotonic, and then holds', () => {
  const r = run([{ kind: 'move', to: 0.4, ms: 1000 }, { kind: 'hold', ms: 500 }]);
  r.pr.start(0, 0);
  const cmds = r.frame(1100); // the last frame at or after 1000 ms lands exactly on the target
  const ps = cmds.map((c) => c.cmd!.scrollTo!);
  expect(ps.length).toBeGreaterThan(40);
  for (let i = 1; i < ps.length; i++) expect(ps[i]).toBeGreaterThanOrEqual(ps[i - 1]);
  expect(ps[ps.length - 1]).toBeCloseTo(0.4, 6);
  // smoothstep: slow at both ends, so the first step is much smaller than a middle one
  const mid = Math.floor(ps.length / 2);
  expect(ps[1] - ps[0]).toBeLessThan((ps[mid + 1] - ps[mid]) / 2);
  // after the transit, a hold emits nothing until its time is up
  expect(r.frame(400)).toEqual([]);
});

test('a TOD step is emitted once and the script moves on', () => {
  const r = run([{ kind: 'tod', to: 2 }, { kind: 'hold', ms: 100 }]);
  r.pr.start(0, 0);
  expect(r.pr.tick(0, 0)).toEqual({ tod: 2 });
  expect(r.pr.tick(16, 0)).toBeNull();
  expect(r.pr.stepIndex).toBe(1);
});

test('the script loops', () => {
  const r = run([{ kind: 'tod', to: 1 }]);
  r.pr.start(0, 0);
  expect(r.pr.tick(0, 0)).toEqual({ tod: 1 });
  expect(r.pr.tick(16, 0)).toEqual({ tod: 1 });
});

test('input pauses at once: no further scroll commands while paused', () => {
  const r = run([{ kind: 'move', to: 1, ms: 4000 }]);
  r.pr.start(0, 0);
  r.frame(1000);
  const before = r.p;
  r.pr.input(r.now);
  expect(r.pr.state).toBe('paused');
  expect(r.pr.tick(r.now + 16, before)).toBeNull();
  expect(r.pr.state).toBe('paused');
});

test('a paused presenter resumes after 20 s of idle, from the position the user left', () => {
  const r = run([{ kind: 'move', to: 1, ms: 4000 }, { kind: 'hold', ms: 200 }]);
  r.pr.start(0, 0);
  r.frame(1000);
  r.pr.input(r.now);
  const left = 0.3;
  r.p = left; // the user scrolled somewhere else
  r.now += 19000;
  expect(r.pr.tick(r.now, left)).toBeNull();
  expect(r.pr.state).toBe('paused');
  r.now += 1000; // 20 s since the last input
  const cmd = r.pr.tick(r.now, left);
  expect(r.pr.state).toBe('playing');
  // the move restarts from the user's position, not from where the tour had got to
  expect(cmd?.scrollTo).toBeCloseTo(left, 6);
});

test('further input restarts the idle clock', () => {
  const r = run([{ kind: 'hold', ms: 100000 }]);
  r.pr.start(0, 0);
  r.pr.input(0);
  r.pr.input(15000);
  expect(r.pr.tick(25000, 0)).toBeNull();
  expect(r.pr.state).toBe('paused');
  r.pr.tick(35000, 0);
  expect(r.pr.state).toBe('playing');
});

test('input while off is ignored and does not start the tour', () => {
  const r = run(DEFAULT_SCRIPT);
  r.pr.input(0);
  expect(r.pr.state).toBe('off');
});

test('stop() ends the tour; start() begins it again from the first step', () => {
  const r = run([{ kind: 'tod', to: 0 }, { kind: 'move', to: 0.2, ms: 1000 }]);
  r.pr.start(0, 0);
  r.pr.tick(0, 0);
  r.pr.tick(16, 0);
  expect(r.pr.stepIndex).toBe(1);
  r.pr.stop();
  expect(r.pr.tick(100, 0)).toBeNull();
  r.pr.start(200, 0.5);
  expect(r.pr.stepIndex).toBe(0);
  expect(r.pr.tick(200, 0.5)).toEqual({ tod: 0 });
});

test('reduced motion: moves are cuts, holds are longer, and no eased intermediate values are emitted', () => {
  const r = run([{ kind: 'move', to: 0.6, ms: 3000 }, { kind: 'hold', ms: 1000 }], { reduced: true });
  r.pr.start(0, 0);
  const first = r.pr.tick(0, 0);
  expect(first).toEqual({ scrollTo: 0.6 });
  // the hold is 1.5 s under reduced motion: nothing at 1.4 s, moves on at 1.5 s
  const cmds = r.frame(1400);
  expect(cmds.filter((c) => c.cmd!.scrollTo !== undefined)).toEqual([]);
  expect(r.pr.stepIndex).toBe(1); // still holding
  r.now = 1500;
  // the hold ends; the script loops to the cut, which lands at 0.6 and moves on to the hold
  expect(r.pr.tick(1500, 0.6)).toEqual({ scrollTo: 0.6 });
  expect(r.pr.stepIndex).toBe(1);
});

test('an empty script is refused', () => {
  expect(() => new Presenter({ script: [], reduced: false })).toThrow();
});
