/**
 * Floor panel (eager) and the interior overlay (eager DOM, so the lazy chunk only adds behaviour).
 * DOM is created here, not in index.html. Text avoids price, area and sales words (see loader.spec.ts).
 */
import './interior.css';
import { enterable, whyNotEnterable, slabY, turnDeg, TOP_LEVEL } from './interior/levels';

export const DISCLAIMER = 'Illustrative fit-out. Interior layout, finishes and furniture are not from Shivalik Group or INI Design Studio.';

export interface FloorPanelHandlers {
  onEnter(level: number): void;
  onStep(delta: number): void;
  onClose(): void;
}
export interface FloorPanel {
  readonly el: HTMLElement;
  show(level: number, focusTitle: boolean): void;
  hide(): void;
  readonly open: boolean;
  readonly level: number;
  /** Dispose listeners and DOM. */
  dispose(): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export function createFloorPanel(h: FloorPanelHandlers): FloorPanel {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const root = el('section', '');
  root.id = 'floorPanel';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-labelledby', 'fpTitle');
  root.hidden = true;
  if (coarse) root.dataset.coarse = '1';

  const head = el('header');
  const title = el('h2');
  title.id = 'fpTitle';
  title.tabIndex = -1;
  title.setAttribute('aria-live', 'polite');
  const close = el('button', 'fpX', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close floor panel');
  head.append(title, close);
  const sub = el('p', 'fpSub');
  const dl = el('dl');
  const rowFloor = el('div'), rowTurn = el('div');
  const dtFloor = el('dt', '', 'Floor'), ddFloor = el('dd');
  const dtTurn = el('dt', '', 'Plate turn'), ddTurn = el('dd');
  rowFloor.append(dtFloor, ddFloor); rowTurn.append(dtTurn, ddTurn);
  dl.append(rowFloor, rowTurn);
  const note = el('p', 'fpNote', 'Plate turn is interpreted from the drawings, not measured per floor. The model uses a 7.8 m lean (a drawing fit).');
  const row = el('div', 'fpRow');
  const down = el('button', '', 'Level down');
  down.type = 'button';
  const up = el('button', '', 'Level up');
  up.type = 'button';
  row.append(down, up);
  const enter = el('button', 'fpPrimary', 'Enter floor');
  enter.type = 'button';
  const coarseNote = el('p', 'fpCoarse', 'Touch controls: joystick to move, drag to look.');
  const disc = el('p', 'fpDisc', DISCLAIMER);
  root.append(head, sub, dl, note, row, enter, coarseNote, disc);
  document.body.appendChild(root);

  let level = 14;
  const paint = () => {
    title.textContent = `Level ${level}`;
    const why = whyNotEnterable(level);
    sub.textContent = enterable(level) ? 'Open floor: you can walk through it.' : why;
    ddFloor.textContent = `${slabY(level).toFixed(1)} m above ground`;
    ddTurn.textContent = `${turnDeg(level).toFixed(1)}° from the ground floor (interpreted)`;
    down.disabled = level <= 1;
    up.disabled = level >= TOP_LEVEL;
    const canEnter = enterable(level);
    // Show Enter button on both desktop and mobile now that touch controls are supported
    enter.hidden = !canEnter;
    // Show coarse note with touch control instructions on mobile
    coarseNote.hidden = !coarse || !canEnter;
  };
  const onClick = (e: Event) => {
    const t = e.currentTarget;
    if (t === close) h.onClose();
    else if (t === down) h.onStep(-1);
    else if (t === up) h.onStep(1);
    else if (t === enter) h.onEnter(level);
  };
  for (const b of [close, down, up, enter]) b.addEventListener('click', onClick);
  // keyboard: Escape closes the panel from anywhere except inside the walkthrough (handled there)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !root.hidden) { e.preventDefault(); h.onClose(); }
  };
  addEventListener('keydown', onKey);

  return {
    el: root,
    show(l, focusTitle) {
      level = l;
      paint();
      root.hidden = false;
      if (focusTitle) title.focus({ preventScroll: true });
    },
    hide() { root.hidden = true; },
    get open() { return !root.hidden; },
    get level() { return level; },
    dispose() {
      removeEventListener('keydown', onKey);
      for (const b of [close, down, up, enter]) b.removeEventListener('click', onClick);
      root.remove();
    },
  };
}

export interface InteriorUi {
  readonly fade: HTMLElement;
  readonly bar: HTMLElement;
  readonly hint: HTMLElement;
  readonly levelLabel: HTMLElement;
  readonly back: HTMLButtonElement;
  dispose(): void;
}
/** Overlay for the walkthrough: a fade layer, a level label with "Back to tower", and a short control hint. */
export function createInteriorUi(onBack: () => void): InteriorUi {
  const fade = el('div');
  fade.id = 'ifade';
  fade.hidden = true;
  fade.setAttribute('aria-hidden', 'true');
  const bar = el('div');
  bar.id = 'ibar';
  bar.hidden = true;
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Walkthrough controls');
  const levelLabel = el('div', 'ilevel', '');
  levelLabel.setAttribute('aria-live', 'polite');
  const back = el('button', '', 'Back to tower');
  back.type = 'button';
  const disc = el('div', 'idisc', DISCLAIMER);
  bar.append(levelLabel, back, disc);
  const hint = el('p', '');
  hint.id = 'ihint';
  hint.hidden = true;
  hint.textContent = 'WASD walk · Mouse look · Shift run · E door · Esc frees the mouse, Esc again leaves';
  document.body.append(fade, bar, hint);
  const onBackClick = () => onBack();
  back.addEventListener('click', onBackClick);
  return {
    fade, bar, hint, levelLabel, back,
    dispose() { back.removeEventListener('click', onBackClick); fade.remove(); bar.remove(); hint.remove(); },
  };
}
