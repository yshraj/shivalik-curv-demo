/** The hero text leaves as fine dust: sample the rendered glyphs, then let each grain drift and fade. */
export function dissolve(canvas: HTMLCanvasElement, nodes: Element[], ms = 1100): Promise<void> {
  const box = canvas.getBoundingClientRect();
  const dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(box.width * dpr);
  canvas.height = Math.round(box.height * dpr);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || !box.width) return Promise.resolve();
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'alphabetic';

  // Draw glyph by glyph at the positions the browser laid them out, so grains start exactly on the text.
  const range = document.createRange();
  for (const el of nodes) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      const st = getComputedStyle(n.parentElement!);
      ctx.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
      for (let i = 0; i < n.length; i++) {
        const ch = n.data[i];
        if (!ch.trim()) continue;
        range.setStart(n, i);
        range.setEnd(n, i + 1);
        const r = range.getBoundingClientRect();
        ctx.fillText(ch, r.left - box.left, r.top - box.top + r.height * 0.79);
      }
    }
  }

  const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const step = Math.max(2, Math.round(1.6 * dpr));
  const grains: number[] = [];
  for (let y = 0; y < canvas.height; y += step) {
    for (let x = 0; x < canvas.width; x += step) {
      if (px[(y * canvas.width + x) * 4 + 3] > 110) {
        // x, y, drift x, drift y, delay (grains on the left leave first)
        grains.push(x / dpr, y / dpr, 18 + Math.random() * 62, -(8 + Math.random() * 54), (x / canvas.width) * 0.3 + Math.random() * 0.15);
      }
    }
  }
  const size = step / dpr;

  return new Promise((done) => {
    const t0 = performance.now();
    const frame = () => {
      const t = (performance.now() - t0) / ms;
      ctx.clearRect(0, 0, box.width, box.height);
      for (let i = 0; i < grains.length; i += 5) {
        const k = Math.min(1, Math.max(0, (t - grains[i + 4]) / 0.55));
        if (k >= 1) continue;
        ctx.globalAlpha = 1 - k;
        const e = k * k;
        ctx.fillRect(grains[i] + grains[i + 2] * e, grains[i + 1] + grains[i + 3] * e, size * (1 - k * 0.6), size * (1 - k * 0.6));
      }
      if (t < 1) requestAnimationFrame(frame);
      else { ctx.clearRect(0, 0, box.width, box.height); done(); }
    };
    frame();
  });
}
