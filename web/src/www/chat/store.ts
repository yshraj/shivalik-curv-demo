/** The conversation. It lives apart from the window, so closing or hiding the window keeps it. */
import { ChatError, OPENING, type ChatFailure, type ChatLink, type ChatProvider } from './provider';

export interface Message { role: 'user' | 'assistant'; text: string; at: number; link?: ChatLink; failed?: boolean }
export interface ChatState { messages: Message[]; suggestions: string[]; pending: boolean }

const SORRY: Record<ChatFailure, string> = {
  network: 'I could not reach the CURV assistant. Please check your connection and try again.',
  timeout: 'The assistant is taking too long to answer. Please try again.',
  busy: 'Too many questions in a short time. Please wait a minute and try again.',
  server: 'The assistant is having trouble right now. Please try again in a moment.',
  malformed: 'I received an answer I could not read. Please try again.',
};

export function chatStore(provider: ChatProvider, onChange: (s: ChatState) => void) {
  const fresh = (): ChatState => ({
    messages: [{ role: 'assistant', text: OPENING.text, at: Date.now() }],
    suggestions: OPENING.suggestions,
    pending: false,
  });
  let state = fresh();
  let request: AbortController | null = null;

  const set = (next: Partial<ChatState>) => { state = { ...state, ...next }; onChange(state); };

  async function ask(message: string, messages: Message[]) {
    const mine = (request = new AbortController());
    set({ messages, suggestions: [], pending: true });
    try {
      const reply = await provider.reply(message, mine.signal);
      if (mine.signal.aborted) return;
      set({ messages: [...state.messages, { role: 'assistant', text: reply.text, at: Date.now(), link: reply.link }], suggestions: reply.suggestions, pending: false });
    } catch (error) {
      if (mine.signal.aborted) return;
      const kind = error instanceof ChatError ? error.kind : 'server';
      set({ messages: [...state.messages, { role: 'assistant', text: SORRY[kind], at: Date.now(), failed: true }], pending: false });
    }
  }

  return {
    get state() { return state; },
    /** Takes the message straight away; the answer arrives through onChange. */
    send(raw: string) {
      const message = raw.trim();
      if (!message || state.pending) return false;
      void ask(message, [...state.messages, { role: 'user', text: message, at: Date.now() }]);
      return true;
    },
    /** Asks the unanswered question again, without writing it into the conversation twice. */
    retry() {
      const failed = state.messages.at(-1);
      const question = state.messages.at(-2);
      if (state.pending || !failed?.failed || question?.role !== 'user') return false;
      void ask(question.text, state.messages.slice(0, -1));
      return true;
    },
    reset() { request?.abort(); provider.reset(); state = fresh(); onChange(state); },
  };
}
