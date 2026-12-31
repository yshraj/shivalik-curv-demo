/**
 * Loading figure: the tower as 32 floor plates (ground plus 31), each turned a little further, 38
 * degrees in all. Plates light from the ground up as real start-up progress arrives. SVG only.
 */
const FLOORS = 32, TWIST = 38;
const NS = 'http://www.w3.org/2000/svg';

export function plates(svg: SVGSVGElement): (progress: number) => void {
  const floors = Array.from({ length: FLOORS }, (_, i) => {
    const path = document.createElementNS(NS, 'path');
    const k = i / (FLOORS - 1);
    // a soft lens, a touch narrower towards the crown
    const w = 62 - 12 * k * k, d = 36 - 7 * k * k;
    path.setAttribute('d', `M${-w} 0C${-w * 0.55} ${-d} ${w * 0.55} ${-d} ${w} 0C${w * 0.55} ${d} ${-w * 0.55} ${d} ${-w} 0Z`);
    path.setAttribute('transform', `translate(70 ${262 - i * 7.6}) scale(1 .42) rotate(${-20 + TWIST * k})`);
    svg.append(path);
    return path;
  });
  let lit = -1;
  return (progress) => {
    const n = Math.round(Math.min(1, Math.max(0, progress)) * FLOORS);
    if (n === lit) return;
    lit = n;
    floors.forEach((f, i) => f.classList.toggle('on', i < n));
  };
}
