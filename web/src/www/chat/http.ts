/**
 * The CURV backend, as described in the chatbot project's docs/frontend-backend-connection.md:
 * POST {base}/chat with { session_id, message }. The server keeps the conversation under `session_id`
 * (30 minutes), so no history is sent. No key or credential is involved on this side.
 */
import { ChatError, type ChatProvider, type ChatReply } from './provider';

export const TIMEOUT_MS = 30_000;

/** Only what the window shows is read. `sources` and `lead_offer` are ignored for now. */
function parse(body: unknown): { session: string | null; reply: ChatReply } {
  const data = (body ?? {}) as { session_id?: unknown; answer?: unknown; suggestions?: unknown };
  if (typeof data.answer !== 'string' || !data.answer.trim()) throw new ChatError('malformed');
  const suggestions = Array.isArray(data.suggestions)
    ? data.suggestions.filter((s): s is string => typeof s === 'string' && !!s.trim())
    : []; // null means none: nothing is made up here
  return {
    session: typeof data.session_id === 'string' ? data.session_id : null,
    // the window shows plain text, so markdown emphasis would be read as stray asterisks
    reply: { text: data.answer.replace(/\*\*(.+?)\*\*/g, '$1').trim(), suggestions },
  };
}

export function httpProvider(base: string, timeoutMs = TIMEOUT_MS): ChatProvider {
  let session: string | null = null;
  let conversation = 0;

  return {
    notice: 'AI answers. Please verify details.',
    reset() { session = null; conversation++; },
    async reply(message, signal) {
      const mine = conversation;
      const stop = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; stop.abort(); }, timeoutMs);
      const cancel = () => stop.abort();
      signal.addEventListener('abort', cancel, { once: true });
      try {
        const response = await fetch(`${base}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: session, message }),
          signal: stop.signal,
        });
        if (!response.ok) throw new ChatError(response.status === 429 ? 'busy' : 'server');
        const parsed = parse(await response.json().catch(() => {
          if (stop.signal.aborted) throw new ChatError('network');
          throw new ChatError('malformed');
        }));
        if (mine === conversation && !signal.aborted) session = parsed.session ?? session;
        return parsed.reply;
      } catch (error) {
        if (timedOut) throw new ChatError('timeout');
        throw error instanceof ChatError ? error : new ChatError('network');
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
      }
    },
  };
}
