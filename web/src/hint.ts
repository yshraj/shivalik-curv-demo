/**
 * One first-use hint. It says how to move, fades on the first real interaction, and is not shown again.
 * DOM only; no three.js import.
 */
const KEY = 'curv:hint-seen';

export function installHint(): void {
  const el = document.getElementById('hint');
  if (!el) return;
  try { if (localStorage.getItem(KEY)) return; } catch { /* private mode: show it */ }
  const touch = matchMedia('(pointer: coarse)').matches;
  el.textContent = touch
    ? 'Swipe up to travel around the tower. Drag sideways to turn it.'
    : 'Scroll to travel around the tower. Drag to look. Ctrl + scroll to zoom.';

  const events = ['wheel', 'pointerdown', 'keydown', 'touchstart', 'scroll'] as const;
  const dismiss = () => {
    for (const e of events) removeEventListener(e, dismiss);
    try { localStorage.setItem(KEY, '1'); } catch { /* not stored */ }
    el.classList.add('out');
    setTimeout(() => { el.hidden = true; }, 600);
  };
  // Listen only once the scene is on screen, so input during loading does not consume the hint.
  const show = () => {
    el.hidden = false;
    for (const e of events) addEventListener(e, dismiss, { passive: true });
  };
  if (document.body.classList.contains('revealed')) return show();
  const mo = new MutationObserver(() => {
    if (document.body.classList.contains('revealed')) { mo.disconnect(); show(); }
  });
  mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
}
