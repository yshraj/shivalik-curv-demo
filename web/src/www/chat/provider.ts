/**
 * The only boundary between the chat UI and whatever answers it.
 *
 * With `VITE_CHAT_API_URL` set, answers come from the CURV backend (./http.ts). Without it they come
 * from the development mock (./mock.ts). There is no fallback from one to the other: when the backend
 * fails, the visitor is told it failed.
 */

export interface ChatLink { label: string; href: string }
export interface ChatReply { text: string; suggestions: string[]; link?: ChatLink }

export interface ChatProvider {
  /** Shown in the chat header, so a visitor knows what is answering. */
  readonly notice: string;
  /** Keeps whatever context the answers need; `message` is the newest question only. */
  reply(message: string, signal: AbortSignal): Promise<ChatReply>;
  /** A new conversation: forget the context. */
  reset(): void;
}

export type ChatFailure = 'network' | 'timeout' | 'busy' | 'server' | 'malformed';
export class ChatError extends Error {
  constructor(readonly kind: ChatFailure) { super(kind); }
}

/** Written here, not by either provider: it is on screen before anything has been asked. */
export const OPENING: ChatReply = {
  text: "Hello! Welcome to CURV.\nI'm here to help you explore CURV, understand its architecture, discover its features and learn more about the project.\n\nWhat would you like to know?",
  suggestions: ['Tell me about CURV.', 'Explore the architecture.', 'What makes this project unique?', 'Tell me about the design and materials.'],
};

export async function createProvider(apiUrl: string | undefined): Promise<ChatProvider> {
  const base = (apiUrl ?? '').trim().replace(/\/+$/, '');
  if (base) return (await import('./http')).httpProvider(base);
  return (await import('./mock')).mockProvider;
}
