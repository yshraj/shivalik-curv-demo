/** Scroll-snap carousel: native swiping, plus arrows, dots and a polite autoplay. */
export function carousel(root: HTMLElement, reduceMotion: boolean) {
  const track = root.querySelector<HTMLElement>('.track')!;
  const slides = [...track.children] as HTMLElement[];
  const label = root.dataset.label ?? 'Slides';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-roledescription', 'carousel');
  root.setAttribute('aria-label', label);
  track.tabIndex = 0;

  const pager = document.createElement('div');
  pager.className = 'pager';
  const button = (cls: string, name: string, text: string, click: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.setAttribute('aria-label', name);
    b.textContent = text;
    b.addEventListener('click', click);
    return b;
  };

  const maxScroll = () => track.scrollWidth - track.clientWidth;
  const offset = (i: number) => Math.min(maxScroll(), slides[i].offsetLeft - slides[0].offsetLeft);
  const current = () => {
    let best = 0;
    for (let i = 1; i < slides.length; i++) if (Math.abs(offset(i) - track.scrollLeft) < Math.abs(offset(best) - track.scrollLeft) - 1) best = i;
    return best;
  };
  const go = (i: number) => track.scrollTo({ left: offset(i), behavior: reduceMotion ? 'auto' : 'smooth' });
  const step = (d: number) => {
    const atEnd = track.scrollLeft >= maxScroll() - 2;
    if (d > 0 && atEnd) go(0);
    else if (d < 0 && track.scrollLeft <= 2) go(slides.length - 1);
    else go(Math.max(0, Math.min(slides.length - 1, current() + d)));
  };

  const dots = slides.map((_, i) => button('dot', `Show item ${i + 1} of ${slides.length}`, '', () => go(i)));
  pager.append(button('arrow', 'Previous', '←', () => step(-1)), ...dots, button('arrow', 'Next', '→', () => step(1)));
  root.append(pager);

  const mark = () => {
    const c = current();
    dots.forEach((d, i) => d.setAttribute('aria-current', String(i === c)));
    pager.hidden = maxScroll() <= 2;
  };
  track.addEventListener('scroll', () => requestAnimationFrame(mark), { passive: true });
  new ResizeObserver(mark).observe(track);

  if (reduceMotion) return;
  let visible = false;
  let held = false;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0.6 }).observe(track);
  root.addEventListener('pointerenter', () => { held = true; });
  root.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') held = false; });
  root.addEventListener('focusin', () => { held = true; });
  root.addEventListener('focusout', () => { held = false; });
  // A touch means the reader has taken over: stop advancing for good.
  let taken = false;
  // An explicit control, for anyone who cannot hover or keep focus on the carousel.
  const pause = button('pause', `Pause ${label} autoplay`, 'Pause', () => {
    taken = !taken;
    paint();
  });
  const paint = () => {
    pause.textContent = taken ? 'Play' : 'Pause';
    pause.setAttribute('aria-label', `${taken ? 'Start' : 'Pause'} ${label} autoplay`);
  };
  pager.append(pause);
  track.addEventListener('touchstart', () => { taken = true; paint(); }, { passive: true });
  setInterval(() => { if (visible && !held && !taken && !document.hidden) step(1); }, 3000);
}
