/** The chat window: liquid-glass header, conversation log, compact suggestions, composer. */
import type { Orb } from './orb';
import { createProvider } from './provider';
import { chatSound } from './sound';
import { chatStore, type ChatState, type Message } from './store';

export interface ChatWindow { open(): void; close(): void }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

// Crisp 1.65px-stroke inline icons (zero icon-library dependency, matches site SVG style).
const ICONS = {
  clear: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
  soundOn: '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.8a9 9 0 0 1 0 12.4"/>',
  soundOff: '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m22 9-6 6M16 9l6 6"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  send: '<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  ext: '<path d="M7 17 17 7M9 7h8v8"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  retry: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
} as const;

const icon = (name: keyof typeof ICONS, size = 16) => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name];
  return svg;
};

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const stamp = (at: number) => timeFmt.format(new Date(at));

function buildCopyButton(text: string): HTMLButtonElement {
  const btn = el('button', 'chat-copy');
  btn.type = 'button';
  btn.setAttribute('aria-label', 'Copy response');
  btn.setAttribute('title', 'Copy response');
  btn.append(icon('copy', 12));
  let resetTimer = 0;
  btn.addEventListener('click', () => {
    const done = () => {
      btn.classList.add('copied');
      btn.replaceChildren(icon('check', 12));
      btn.setAttribute('aria-label', 'Copied');
      btn.setAttribute('title', 'Copied');
      clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        btn.classList.remove('copied');
        btn.replaceChildren(icon('copy', 12));
        btn.setAttribute('aria-label', 'Copy response');
        btn.setAttribute('title', 'Copy response');
      }, 1500);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(done).catch(() => {});
    }
  });
  return btn;
}

function buildMessage(message: Message, index: number): HTMLElement {
  const row = el('div', `chat-msg ${message.role}${message.failed ? ' failed' : ''}${index === 0 ? ' welcome' : ''}`);
  row.append(el('span', 'sr', message.role === 'user' ? 'You: ' : 'Assistant: '));

  const body = el('div', 'chat-bubble');
  if (index === 0 && message.role === 'assistant') {
    const split = message.text.indexOf('\n');
    if (split > 0) {
      body.append(el('p', 'chat-lead', message.text.slice(0, split)), el('p', '', message.text.slice(split + 1)));
    } else {
      body.append(el('p', '', message.text));
    }
  } else {
    body.append(el('p', '', message.text));
  }

  if (message.link) {
    const link = el('a', 'chat-link');
    link.href = message.link.href;
    link.target = '_blank';
    link.rel = 'noopener';
    link.append(el('span', '', message.link.label), icon('ext', 12));
    body.append(link);
  }

  const meta = el('div', 'chat-meta');
  if (message.role === 'assistant') {
    meta.append(el('span', 'chat-author', 'CURV'));
    meta.append(el('span', 'chat-dot', '·'));
  }
  const time = el('time', 'chat-time', stamp(message.at));
  time.dateTime = new Date(message.at).toISOString();
  meta.append(time);
  if (message.role === 'assistant' && !message.failed && index > 0) {
    meta.append(buildCopyButton(message.text));
  }

  if (message.role === 'assistant') {
    row.append(meta, body);
  } else {
    row.append(body, meta);
  }
  return row;
}

export async function chatWindow(
  root: HTMLElement, sphere: Orb, onClose: () => void, onPending: (pending: boolean) => void,
): Promise<ChatWindow> {
  const provider = await createProvider(import.meta.env.VITE_CHAT_API_URL);
  const sound = chatSound();

  const panel = el('div', 'chat-panel');
  panel.id = 'chat-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'chat-title');
  panel.dataset.pending = 'false';
  panel.dataset.atTop = 'true';
  panel.dataset.atBottom = 'true';
  panel.hidden = true;

  // Mobile sheet drag-handle cue (hidden on desktop).
  const grab = el('div', 'chat-grab');
  grab.setAttribute('aria-hidden', 'true');

  const head = el('div', 'chat-head');
  const orbWrap = el('div', 'chat-status-wrap');
  const status = el('canvas', 'chat-status');
  status.setAttribute('aria-hidden', 'true');
  orbWrap.append(status);

  const names = el('div', 'chat-names');
  const title = el('p', 'chat-title', 'CURV Assistant');
  title.id = 'chat-title';
  const notice = el('p', 'chat-notice', provider.notice);
  notice.title = provider.notice;
  names.append(title, notice);

  const actions = el('div', 'chat-head-actions');

  const clear = el('button', 'chat-icon-btn chat-tip');
  clear.type = 'button';
  clear.setAttribute('aria-label', 'Clear');
  clear.setAttribute('title', 'Clear conversation');
  clear.dataset.tip = 'Clear chat';
  clear.append(icon('clear', 15));

  const mute = el('button', 'chat-icon-btn chat-tip');
  mute.type = 'button';
  const labelMute = () => {
    const label = sound.muted ? 'Sound off, message sounds' : 'Sound on, message sounds';
    const tip = sound.muted ? 'Unmute sounds' : 'Mute sounds';
    mute.setAttribute('aria-label', label);
    mute.setAttribute('title', tip);
    mute.dataset.tip = tip;
    mute.classList.toggle('is-muted', sound.muted);
    mute.replaceChildren(icon(sound.muted ? 'soundOff' : 'soundOn', 16));
  };
  labelMute();
  mute.addEventListener('click', () => { sound.toggle(); labelMute(); sound.prime(); });

  const close = el('button', 'chat-icon-btn chat-close chat-tip');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.setAttribute('title', 'Close (Esc)');
  close.dataset.tip = 'Close';
  close.append(icon('close', 16));

  actions.append(clear, mute, close);
  head.append(orbWrap, names, actions);

  const bodyWrap = el('div', 'chat-body');
  const scroll = el('div', 'chat-scroll');
  const log = el('div', 'chat-log');
  log.setAttribute('role', 'log');
  log.setAttribute('aria-label', 'Conversation');

  const typing = el('div', 'chat-typing');
  typing.setAttribute('role', 'status');
  typing.setAttribute('aria-label', 'Writing a reply');
  typing.hidden = true;
  const typingHead = el('div', 'chat-typing-head');
  typingHead.append(el('span', 'chat-pulse'), el('span', 'chat-shimmer', 'Thinking…'));
  const typingLines = el('div', 'chat-skeleton');
  typingLines.setAttribute('aria-hidden', 'true');
  typingLines.append(el('i'), el('i'));
  typing.append(typingHead, typingLines);

  const retry = el('button', 'chat-retry');
  retry.type = 'button';
  retry.hidden = true;
  retry.append(icon('retry', 13), el('span', '', 'Try again'));

  const chips = el('div', 'chat-chips');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', 'Suggested questions');

  scroll.append(log, typing, retry, chips);

  const jump = el('button', 'chat-jump');
  jump.type = 'button';
  jump.hidden = true;
  jump.setAttribute('aria-label', 'Jump to latest message');
  jump.append(icon('down', 13), el('span', '', 'Latest'));

  bodyWrap.append(scroll, jump);

  const form = el('form', 'chat-form');
  const field = el('div', 'chat-field');
  const input = el('textarea', 'chat-input');
  input.rows = 1;
  input.maxLength = 600;
  input.placeholder = 'Ask about CURV';
  input.setAttribute('aria-label', 'Your question');
  input.setAttribute('enterkeyhint', 'send');
  const send = el('button', 'chat-send');
  send.type = 'submit';
  send.setAttribute('aria-label', 'Send');
  send.setAttribute('title', 'Send message');
  send.append(icon('send', 16));
  field.append(input, send);
  form.append(field);

  panel.append(grab, head, bodyWrap, form);
  root.append(panel);
  root.querySelector('.chat-orb')!.setAttribute('aria-controls', panel.id);

  const store = chatStore(provider, render);
  let shown = 0;
  let detach: (() => void) | null = null;
  let closing = 0;
  let pinned = true;

  function syncScroll() {
    const gap = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight;
    pinned = gap < 48;
    panel.dataset.atTop = String(scroll.scrollTop < 6);
    panel.dataset.atBottom = String(gap < 6);
    jump.hidden = gap < 96 || store.state.messages.length < 2;
  }

  function syncSend() {
    send.disabled = store.state.pending || !input.value.trim();
  }

  function fit() {
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }

  function render(state: ChatState) {
    const prevShown = shown;
    // Fewer messages: a cleared conversation, or a failed one being asked again.
    if (state.messages.length < shown) { log.replaceChildren(); shown = 0; }
    let added: HTMLElement | null = null;
    for (let i = shown; i < state.messages.length; i++) {
      added = buildMessage(state.messages[i], i);
      log.append(added);
    }
    shown = state.messages.length;
    const last = state.messages.at(-1)!;
    // Play receive sound only for a new answer while the window is open and visible.
    if (added && last.role === 'assistant' && !last.failed && state.messages.length > 1 && !panel.hidden && !root.hidden) {
      sound.play('receive');
    }
    panel.dataset.pending = String(state.pending);
    retry.hidden = !last.failed || state.pending;
    typing.hidden = !state.pending;
    chips.replaceChildren(...state.suggestions.map((text, idx) => {
      const chip = el('button', 'chat-chip', text);
      chip.type = 'button';
      chip.style.setProperty('--i', String(idx));
      chip.addEventListener('click', () => {
        if (store.send(text)) sound.play('send');
        input.focus({ preventScroll: true }); // chip is removed; keep focus inside dialog
      });
      return chip;
    }));
    clear.hidden = state.messages.length < 2;
    onPending(state.pending);
    syncSend();

    const cleared = state.messages.length < prevShown || state.messages.length < 2;
    if (cleared) {
      scroll.scrollTop = 0;
      pinned = true;
    } else if (added && (pinned || last.role === 'user')) {
      toNewest();
    } else if (state.pending && pinned) {
      scroll.scrollTop = scroll.scrollHeight;
    }
    syncScroll();
  }

  /** Greeting starts from the top; conversation lands on the latest turn without cutting off tall replies. */
  function toNewest() {
    const newest = log.lastElementChild;
    if (store.state.messages.length < 2 || !newest) { scroll.scrollTop = 0; return; }
    const avail = scroll.clientHeight;
    const msgH = newest.getBoundingClientRect().height;
    if (msgH > avail - 56) {
      const top = newest.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop;
      scroll.scrollTop = Math.max(0, top - 12);
    } else {
      scroll.scrollTop = scroll.scrollHeight;
    }
  }

  render(store.state);

  scroll.addEventListener('scroll', syncScroll, { passive: true });
  jump.addEventListener('click', () => {
    pinned = true;
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    scroll.scrollTo({ top: scroll.scrollHeight, behavior });
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!store.send(input.value)) return;
    sound.play('send');
    input.value = '';
    fit();
    syncSend();
  });
  input.addEventListener('input', () => { fit(); syncSend(); });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    form.requestSubmit();
  });
  clear.addEventListener('click', () => { store.reset(); input.focus({ preventScroll: true }); });
  retry.addEventListener('click', () => {
    if (store.retry()) sound.play('send');
    input.focus({ preventScroll: true });
  });
  close.addEventListener('click', onClose);

  // Mobile sheet mode: lock background page and stay above the software keyboard.
  const phone = matchMedia('(max-width: 640px)');
  const main = document.querySelector('main');
  const viewport = window.visualViewport;
  function place() {
    const isSheet = phone.matches && !panel.hidden;
    panel.setAttribute('aria-modal', String(isSheet));
    if (main) main.inert = isSheet;
    document.documentElement.classList.toggle('chat-sheet', isSheet);
    if (!viewport) return;
    panel.style.setProperty('--vvh', `${viewport.height}px`);
    panel.style.setProperty('--kb', `${Math.max(0, innerHeight - viewport.height - viewport.offsetTop)}px`);
  }

  return {
    open() {
      clearTimeout(closing);
      panel.hidden = false;
      panel.classList.remove('leaving');
      detach ??= sphere.attach(status);
      phone.addEventListener('change', place);
      viewport?.addEventListener('resize', place);
      viewport?.addEventListener('scroll', place);
      place();
      sound.prime();
      toNewest();
      syncScroll();
      // Avoid auto-focusing the text input on touch devices so the keyboard does not cover the greeting.
      (matchMedia('(pointer: fine)').matches ? input : close).focus({ preventScroll: true });
    },
    close() {
      if (panel.hidden) return;
      phone.removeEventListener('change', place);
      viewport?.removeEventListener('resize', place);
      viewport?.removeEventListener('scroll', place);
      if (main) main.inert = false;
      document.documentElement.classList.remove('chat-sheet');
      panel.classList.add('leaving');
      closing = window.setTimeout(() => { panel.hidden = true; detach?.(); detach = null; }, 200);
    },
  };
}
