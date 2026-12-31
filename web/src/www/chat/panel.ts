/** The chat window: header, conversation, suggestions, composer. */
import type { Orb } from './orb';
import { createProvider } from './provider';
import { chatSound } from './sound';
import { chatStore, type ChatState } from './store';

export interface ChatWindow { open(): void; close(): void }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

export async function chatWindow(
  root: HTMLElement, sphere: Orb, onClose: () => void, onPending: (pending: boolean) => void,
): Promise<ChatWindow> {
  const provider = await createProvider(import.meta.env.VITE_CHAT_API_URL);
  const sound = chatSound();

  const panel = el('div', 'chat-panel');
  panel.id = 'chat-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'chat-title');
  panel.hidden = true;

  const head = el('div', 'chat-head');
  const status = el('canvas', 'chat-status');
  status.setAttribute('aria-hidden', 'true');
  const names = el('div', 'chat-names');
  const title = el('p', 'chat-title', 'CURV Assistant');
  title.id = 'chat-title';
  names.append(title, el('p', 'chat-notice', provider.notice));
  const clear = el('button', 'chat-clear', 'Clear');
  clear.type = 'button';
  const mute = el('button', 'chat-clear');
  mute.type = 'button';
  const labelMute = () => {
    mute.textContent = sound.muted ? 'Sound off' : 'Sound on';
    mute.setAttribute('aria-label', `${mute.textContent}, message sounds`); // the name contains the visible words
  };
  labelMute();
  mute.addEventListener('click', () => { sound.toggle(); labelMute(); sound.prime(); });
  const close = el('button', 'chat-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  head.append(status, names, clear, mute, close);

  const scroll = el('div', 'chat-scroll');
  const log = el('div', 'chat-log');
  log.setAttribute('role', 'log');
  log.setAttribute('aria-label', 'Conversation');
  const typing = el('div', 'chat-typing');
  typing.setAttribute('role', 'status');
  typing.setAttribute('aria-label', 'Writing a reply');
  typing.append(el('i'), el('i'), el('i'));
  const chips = el('div', 'chat-chips');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', 'Suggested questions');
  const retry = el('button', 'chat-retry', 'Try again');
  retry.type = 'button';
  scroll.append(log, typing, retry, chips);

  const form = el('form', 'chat-form');
  const input = el('textarea', 'chat-input');
  input.rows = 1;
  input.maxLength = 600;
  input.placeholder = 'Ask about CURV';
  input.setAttribute('aria-label', 'Your question');
  input.setAttribute('enterkeyhint', 'send');
  const send = el('button', 'chat-send', 'Send');
  send.type = 'submit';
  form.append(input, send);

  panel.append(head, scroll, form);
  root.append(panel);
  root.querySelector('.chat-orb')!.setAttribute('aria-controls', panel.id);

  const store = chatStore(provider, render);
  let shown = 0;
  let detach: (() => void) | null = null;
  let closing = 0;

  function syncSend() {
    send.disabled = store.state.pending || !input.value.trim();
  }

  function fit() {
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }

  function render(state: ChatState) {
    // fewer messages: a cleared conversation, or a failed one being asked again
    if (state.messages.length < shown) { log.replaceChildren(); shown = 0; }
    let added: HTMLElement | null = null;
    for (const message of state.messages.slice(shown)) {
      added = el('div', `chat-msg ${message.role}${message.failed ? ' failed' : ''}`);
      added.append(el('span', 'sr', message.role === 'user' ? 'You: ' : 'Assistant: '), el('p', '', message.text));
      if (message.link) {
        const link = el('a', '', message.link.label);
        link.href = message.link.href;
        link.target = '_blank';
        link.rel = 'noopener';
        added.append(link);
      }
      log.append(added);
    }
    shown = state.messages.length;
    const last = state.messages.at(-1)!;
    // only an answer that is new, and only while the window is there to be read
    if (added && last.role === 'assistant' && !last.failed && state.messages.length > 1 && !panel.hidden && !root.hidden) sound.play('receive');
    retry.hidden = !last.failed || state.pending;
    typing.hidden = !state.pending;
    chips.replaceChildren(...state.suggestions.map((text) => {
      const chip = el('button', 'chat-chip', text);
      chip.type = 'button';
      chip.addEventListener('click', () => {
        if (store.send(text)) sound.play('send');
        input.focus({ preventScroll: true }); // the chip is gone; keep focus inside the window
      });
      return chip;
    }));
    clear.hidden = state.messages.length < 2;
    onPending(state.pending);
    syncSend();
    if (added) toNewest();
  }
  /** The greeting alone is read from the top; a conversation from its newest message,
      and from the start of that message when it is taller than the window. */
  function toNewest() {
    const newest = log.lastElementChild;
    if (store.state.messages.length < 2 || !newest) { scroll.scrollTop = 0; return; }
    const top = newest.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop;
    scroll.scrollTop = Math.min(scroll.scrollHeight, top - 12); // the browser stops at the bottom
  }
  render(store.state);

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

  // On a phone the window is a sheet: the page behind is out of reach, and the sheet stays above the keyboard.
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
      // no auto-focus into the field on touch screens: it would throw the keyboard over the greeting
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
      closing = window.setTimeout(() => { panel.hidden = true; detach?.(); detach = null; }, 180);
    },
  };
}
