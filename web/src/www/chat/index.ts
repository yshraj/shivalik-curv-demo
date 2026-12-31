/** The assistant's one entry point: the orb. The window is downloaded and built when first asked for. */
import './chat.css';
import { orb } from './orb';
import type { ChatWindow } from './panel';
import { teaser } from './teaser';

export function chat(reduceMotion: boolean) {
  const root = document.createElement('aside');
  root.className = 'chat';
  root.setAttribute('aria-label', 'CURV assistant');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chat-orb';
  button.setAttribute('aria-label', 'Open the CURV assistant');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-haspopup', 'dialog');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  button.append(canvas);
  root.append(button);
  document.body.append(root);

  const sphere = orb(reduceMotion);
  let detach: (() => void) | null = sphere.attach(canvas);

  let view: Promise<ChatWindow> | null = null;
  let ready: ChatWindow | null = null;
  let open = false;
  let hover = false;
  let answering = false;
  const energy = () => sphere.setEnergy(answering ? 3.4 : open || hover ? 1.9 : 1);
  const pending = (value: boolean) => { answering = value; energy(); };
  const load = () => (view ??= import('./panel')
    .then((m) => m.chatWindow(root, sphere, () => void toggle(false), pending))
    .then((window) => (ready = window))
    .catch((error) => {
      view = null; // a dropped connection: try again on the next click
      throw error;
    }));

  function mark(next: boolean) {
    open = next;
    button.setAttribute('aria-expanded', String(next));
    button.setAttribute('aria-label', next ? 'Close the CURV assistant' : 'Open the CURV assistant');
    energy();
  }

  async function toggle(next: boolean) {
    mark(next);
    if (next) invite.dismiss();
    try {
      const chatView = await load();
      if (open !== next) return;
      next ? chatView.open() : chatView.close();
      if (!next) button.focus({ preventScroll: true });
    } catch {
      mark(false);
    }
  }

  const invite = teaser(root, () => void toggle(true));

  button.addEventListener('click', () => void toggle(!open));
  button.addEventListener('pointerenter', () => { hover = true; energy(); void load().catch(() => {}); });
  button.addEventListener('pointerleave', () => { hover = false; energy(); });
  // Capture phase, ahead of the hero's handler: Escape closes the chat and not the page behind it.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault();
    e.stopPropagation();
    void toggle(false);
  }, true);

  return {
    /**
     * Follows the hero. From the moment the walkthrough is asked for until the visitor is back, the
     * assistant is not there at all: not drawn, not focusable, not listening for Escape.
     */
    hero(state: 'film' | 'held' | 'loading' | 'revealing' | 'live') {
      const inside = state === 'loading' || state === 'revealing' || state === 'live';
      if (inside) {
        invite.dismiss();
        hover = false;
        mark(false);
        ready?.close(); // focus stays with the walkthrough
        root.hidden = true;
        detach?.();
        detach = null;
        return;
      }
      root.hidden = false;
      detach ??= sphere.attach(canvas);
      if (state === 'held') invite.offer();
    },
  };
}
