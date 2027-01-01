/**
 * One invitation beside the orb, after the opening film. Once per visit, gone by itself after a few
 * seconds unless the pointer or the keyboard is on it. It never takes focus.
 */
const SEEN = 'curv:chat-teaser';
const SHOWN_MS = 5000;

export function teaser(root: HTMLElement, onAccept: () => void) {
  // the word "AI" is only true when a model is behind the window
  const who = import.meta.env.VITE_CHAT_API_URL?.trim() ? 'our AI assistant' : 'the CURV assistant';
  let card: HTMLElement | null = null;
  let timer = 0;
  let done = false;
  try { done = sessionStorage.getItem(SEEN) === '1'; } catch { /* private mode */ }

  function dismiss() {
    done = true;
    clearTimeout(timer);
    card?.remove();
    card = null;
  }

  const wait = () => { timer = window.setTimeout(dismiss, SHOWN_MS); };
  const hold = () => clearTimeout(timer);

  function show() {
    try { sessionStorage.setItem(SEEN, '1'); } catch { /* not stored */ }
    card = document.createElement('div');
    card.className = 'chat-teaser';
    card.setAttribute('role', 'status');
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'chat-teaser-open';
    const title = document.createElement('strong');
    title.textContent = 'Curious about CURV?';
    const line = document.createElement('span');
    line.textContent = `Ask ${who} how it twists, what is inside and where it stands.`;
    open.append(title, line);
    open.addEventListener('click', onAccept);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'chat-icon-btn chat-teaser-close';
    close.setAttribute('aria-label', 'Dismiss the invitation');
    close.setAttribute('title', 'Dismiss');
    close.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    close.addEventListener('click', dismiss);
    card.append(open, close);
    card.addEventListener('pointerenter', hold);
    card.addEventListener('pointerleave', () => { hold(); wait(); });
    card.addEventListener('focusin', hold);
    card.addEventListener('focusout', () => { hold(); wait(); });
    root.prepend(card);
    wait();
  }

  return {
    offer() {
      if (done || card) return;
      clearTimeout(timer);
      timer = window.setTimeout(show, 700); // let the last frame settle first
    },
    dismiss,
  };
}
