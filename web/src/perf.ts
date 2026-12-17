/** Start-up timeline. Marks go to the Performance timeline (visible in DevTools) and to `window.__curv.timings`. */
export const timings: Record<string, number> = {};
export function mark(name: string) {
  const t = performance.now();
  if (!(name in timings)) timings[name] = Math.round(t * 10) / 10;
  performance.mark(`curv:${name}`);
}
/** Duration of a synchronous block, recorded as a measure so long tasks can be attributed. */
export function span<T>(name: string, fn: () => T): T {
  const t0 = performance.now();
  try { return fn(); } finally {
    const d = performance.now() - t0;
    timings[`${name}-ms`] = Math.round(d * 10) / 10;
    performance.measure(`curv:${name}`, { start: t0, end: t0 + d });
  }
}
/**
 * Give the browser a chance to paint and handle input, without waiting for the next animation frame.
 * Waiting for a frame costs up to 16 ms per call and, if the page is rendering, a whole frame of work;
 * a task boundary is enough for the browser to run its next rendering opportunity.
 */
export function yieldMain(): Promise<void> {
  const sch = (globalThis as unknown as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (sch?.yield) return sch.yield();
  return new Promise((resolve) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => { c.port1.close(); resolve(); };
    c.port2.postMessage(0);
  });
}
