import { expect, test } from '@playwright/test';
import { httpProvider } from '../src/www/chat/http';
import { ChatError, createProvider } from '../src/www/chat/provider';
import { chatStore, type ChatState } from '../src/www/chat/store';

// Logic only: no page is opened and no network is used, so one project is enough.
test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'no browser needed'));

const real = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = real; });

type Call = { url: string; init: RequestInit; body: Record<string, unknown> };
function backend(...answers: (() => Response | Promise<Response>)[]) {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init, body: JSON.parse(String(init.body)) as Record<string, unknown> });
    return answers[Math.min(calls.length, answers.length) - 1]();
  }) as typeof fetch;
  return calls;
}
const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status });
const ok = json({ session_id: 's-1', answer: 'It has **32** floors.', language: 'en', sources: [], requires_clarification: false, lead_offer: null, suggestions: ['Where is it?', 7, ''] });
const signal = () => new AbortController().signal;
const failure = async (promise: Promise<unknown>) => promise.then(() => 'answered', (e: unknown) => (e instanceof ChatError ? e.kind : 'other'));

test('posts the documented request and carries the session into the next question', async () => {
  const calls = backend(ok);
  const provider = httpProvider('https://api.example');
  const reply = await provider.reply('How many floors?', signal());
  await provider.reply('And the atrium?', signal());
  expect(calls[0].url).toBe('https://api.example/chat');
  expect(calls[0].init.method).toBe('POST');
  expect(calls[0].init.headers).toEqual({ 'Content-Type': 'application/json' });
  expect(calls[0].init.credentials).toBeUndefined();
  expect(calls[0].body).toEqual({ session_id: null, message: 'How many floors?' });
  expect(calls[1].body).toEqual({ session_id: 's-1', message: 'And the atrium?' });
  expect(reply).toEqual({ text: 'It has 32 floors.', suggestions: ['Where is it?'] });
  provider.reset();
  await provider.reply('Again', signal());
  expect(calls[2].body.session_id).toBeNull();
});

test('shows no suggestions when the backend sends none', async () => {
  backend(json({ session_id: 's', answer: 'Yes.', suggestions: null }));
  expect((await httpProvider('x').reply('q', signal())).suggestions).toEqual([]);
});

test('names each kind of failure', async () => {
  const provider = () => httpProvider('x', 50);
  globalThis.fetch = (async () => { throw new TypeError('offline'); }) as typeof fetch;
  expect(await failure(provider().reply('q', signal()))).toBe('network');
  backend(json({ detail: 'secret upstream trace' }, 500));
  expect(await failure(provider().reply('q', signal()))).toBe('server');
  backend(json({}, 429));
  expect(await failure(provider().reply('q', signal()))).toBe('busy');
  for (const bad of [() => new Response('<html>'), json({}), json({ answer: '' }), json(null)]) {
    backend(bad);
    expect(await failure(provider().reply('q', signal()))).toBe('malformed');
  }
  globalThis.fetch = ((_: string, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal!.addEventListener('abort', () => reject(new Error('aborted')));
  })) as typeof fetch;
  expect(await failure(provider().reply('q', signal()))).toBe('timeout');
});

test('an unreachable backend is admitted, never answered by the mock, and can be retried', async () => {
  const calls = backend(json({}, 500), ok);
  const seen: ChatState[] = [];
  const store = chatStore(await createProvider('https://api.example/'), (s) => seen.push(s));
  expect(store.send('How many floors?')).toBe(true);
  expect(store.send('twice')).toBe(false);
  await expect.poll(() => store.state.pending).toBe(false);
  expect(store.state.messages.at(-1)).toMatchObject({ failed: true, text: expect.stringContaining('having trouble') });
  expect(store.state.messages.at(-1)!.text).not.toContain('500');
  expect(store.state.suggestions).toEqual([]);
  expect(store.retry()).toBe(true);
  await expect.poll(() => store.state.pending).toBe(false);
  expect(store.state.messages.map((m) => m.role)).toEqual(['assistant', 'user', 'assistant']);
  expect(store.state.messages.at(-1)!.text).toBe('It has 32 floors.');
  expect(calls.map((c) => c.url)).toEqual(['https://api.example/chat', 'https://api.example/chat']);
  expect(store.retry()).toBe(false);
});

test('a cleared conversation ignores the answer still on its way', async () => {
  let release!: (r: Response) => void;
  const calls = backend(() => new Promise<Response>((r) => { release = r; }), ok);
  const store = chatStore(httpProvider('x'), () => {});
  store.send('first');
  store.reset();
  release(new Response(JSON.stringify({ session_id: 'old', answer: 'late' })));
  await new Promise((r) => setTimeout(r, 20));
  expect(store.state.messages).toHaveLength(1);
  store.send('second');
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1].body.session_id).toBeNull();
});

test('the backend answers when its address is configured, the mock only when it is not', async () => {
  expect((await createProvider('https://api.example')).notice).toContain('AI');
  for (const none of [undefined, '', '   ']) expect((await createProvider(none)).notice).toBe('Prepared answers, not live AI');
});
