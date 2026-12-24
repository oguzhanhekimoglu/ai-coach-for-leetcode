import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPageContext, handleChat, registerChatPort } from '../src/background/chat';
import {
  clearConversation,
  conversationExists,
  emptyConversation,
  getConversation,
  getPlan,
  saveConversation,
  savePlan,
} from '../src/shared/storage';
import type { ChatEnvelope, ChatRequest, PageContext, Plan } from '../src/shared/types';

function createChromeMock() {
  const store = new Map<string, unknown>();
  let tabUrl = 'https://leetcode.com/problems/two-sum/';
  let contextHandler: (tabId: number, msg: unknown) => Promise<PageContext | null> = async () => null;
  const connectListeners: ((port: any) => void)[] = [];

  const chromeMock = {
    storage: {
      local: {
        get: vi.fn(async (keys?: string | string[] | Record<string, unknown> | null) => {
          const out: Record<string, unknown> = {};
          if (keys == null) {
            for (const [k, v] of store) out[k] = structuredClone(v);
            return out;
          }
          if (typeof keys === 'string') {
            if (store.has(keys)) out[keys] = structuredClone(store.get(keys));
            return out;
          }
          if (Array.isArray(keys)) {
            for (const k of keys) {
              if (store.has(k)) out[k] = structuredClone(store.get(k));
            }
            return out;
          }
          for (const [k, def] of Object.entries(keys)) {
            out[k] = store.has(k) ? structuredClone(store.get(k)) : def;
          }
          return out;
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(items)) store.set(k, structuredClone(v));
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
        }),
      },
    },
    tabs: {
      get: vi.fn(async (tabId: number) => ({ id: tabId, url: tabUrl })),
      sendMessage: vi.fn(async (tabId: number, msg: unknown) => contextHandler(tabId, msg)),
    },
    runtime: {
      onConnect: {
        addListener: vi.fn((fn: (port: any) => void) => {
          connectListeners.push(fn);
        }),
      },
    },
  };

  function connectPort(name = 'chat') {
    const msgListeners: ((req: ChatRequest) => void)[] = [];
    const discListeners: (() => void)[] = [];
    const posted: ChatEnvelope[] = [];
    const port = {
      name,
      postMessage: vi.fn((e: ChatEnvelope) => {
        posted.push(e);
      }),
      onMessage: {
        addListener: (fn: (req: ChatRequest) => void) => msgListeners.push(fn),
      },
      onDisconnect: {
        addListener: (fn: () => void) => discListeners.push(fn),
      },
    };
    for (const fn of connectListeners) fn(port);
    return {
      port,
      posted,
      send: (req: ChatRequest) => {
        for (const fn of msgListeners) fn(req);
      },
      disconnect: () => {
        for (const fn of discListeners) fn();
      },
    };
  }

  return {
    chromeMock,
    store,
    setTabUrl: (url: string) => {
      tabUrl = url;
    },
    setContext: (ctx: PageContext | null) => {
      contextHandler = async () => ctx;
    },
    setContextHandler: (fn: (tabId: number, msg: unknown) => Promise<PageContext | null>) => {
      contextHandler = fn;
    },
    connectPort,
  };
}

const makeCtx = (slug = 'two-sum', code = 'def twoSum(nums, target):\n    return []'): PageContext => ({
  slug,
  question: { id: '1', title: 'Two Sum', difficulty: 'Easy', content: 'Find two numbers.' },
  code,
  lang: 'python',
  lastResult: null,
});

const samplePlan: Plan = {
  lang: 'python',
  approach_name: 'hash map',
  key_insight: 'store seen values',
  naive_approach: 'double loop',
  time_complexity: 'O(n)',
  space_complexity: 'O(n)',
  pitfalls: ['same index twice'],
  steps: [
    { goal: 'Create map', code: 'seen = {}' },
    { goal: 'Return answer', code: 'return []' },
  ],
  solution_code: 'seen = {}\nreturn []',
  model: 'gemma4:12b',
  createdAt: 1,
};

function ndjsonResponse(lines: object[]): Response {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        for (const line of lines) c.enqueue(enc.encode(`${JSON.stringify(line)}\n`));
        c.close();
      },
    }),
  );
}

function abortableFetch(signal?: AbortSignal | null): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function abortableStreamResponse(signal?: AbortSignal | null, firstText?: string): Response {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        if (firstText) c.enqueue(enc.encode(`${JSON.stringify({ message: { content: firstText } })}\n`));
        const onAbort = () => c.error(new DOMException('Aborted', 'AbortError'));
        if (signal?.aborted) onAbort();
        else signal?.addEventListener('abort', onAbort, { once: true });
      },
    }),
  );
}

function defaultOllamaFetch(answer = 'Somut bir ipucu.') {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/tags')) {
      return new Response(JSON.stringify({ models: [{ name: 'gemma4:12b' }] }));
    }
    const body = JSON.parse(String(init?.body ?? '{}'));
    const props = body.format?.properties;
    if (props?.solution_code) {
      return ndjsonResponse([{ message: { content: JSON.stringify(samplePlan) }, done: true }]);
    }
    if (props?.steps) {
      return ndjsonResponse([
        {
          message: {
            content: JSON.stringify({
              steps: [
                { goal: 'Create map', end_line: 1 },
                { goal: 'Return answer', end_line: 2 },
              ],
            }),
          },
          done: true,
        },
      ]);
    }
    if (props?.track) {
      return ndjsonResponse([{ message: { content: JSON.stringify({ track: 'approach' }) }, done: true }]);
    }
    if (props?.evidence_line) {
      return ndjsonResponse([
        { message: { content: JSON.stringify({ evidence_line: '', done: false }) }, done: true },
      ]);
    }
    return ndjsonResponse([{ message: { content: answer } }, { done: true }]);
  });
}

let env: ReturnType<typeof createChromeMock>;

beforeEach(() => {
  env = createChromeMock();
  vi.stubGlobal('chrome', env.chromeMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('getPageContext (h)', () => {
  it('returns null when tabId is null, sendMessage fails, or returned slug differs', async () => {
    expect(await getPageContext(null, 'two-sum')).toBeNull();

    env.setContext(makeCtx('other-problem'));
    expect(await getPageContext(1, 'two-sum')).toBeNull();

    env.setContext(makeCtx('two-sum'));
    expect((await getPageContext(1, 'two-sum'))?.slug).toBe('two-sum');

    env.setContextHandler(async () => {
      throw new Error('no receiver');
    });
    expect(await getPageContext(1, 'two-sum')).toBeNull();
  });
});

describe('registerChatPort and ChatEnvelope (a, e)', () => {
  it('wraps every posted event on the port with the request slug', async () => {
    env.setContext(makeCtx('two-sum'));
    vi.stubGlobal('fetch', defaultOllamaFetch('Merhaba koç'));
    registerChatPort();

    const { posted, send } = env.connectPort('chat');
    send({ type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'Yardım' });

    await vi.waitFor(() => expect(posted.at(-1)).toEqual({ type: 'done', slug: 'two-sum' }));
    expect(posted.every((e) => e.slug === 'two-sum')).toBe(true);
    expect(posted.map((e) => e.type)).toEqual(['preparing', 'start', 'token', 'done']);
  });

  it('enforces the contest lock and tags the error envelope with slug', async () => {
    env.setTabUrl('https://leetcode.com/contest/weekly-contest-400/problems/two-sum/');
    const fetchMock = defaultOllamaFetch();
    vi.stubGlobal('fetch', fetchMock);
    registerChatPort();

    const { posted, send } = env.connectPort('chat');
    send({ type: 'chat', tabId: 1, slug: 'two-sum', kind: 'hint' });

    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({
      type: 'error',
      message: 'Yarışma sayfalarında koç kapalıdır.',
      slug: 'two-sum',
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await conversationExists('two-sum')).toBe(false);
  });

  it('stops an active request via port stop message without posting an error', async () => {
    env.setContext(makeCtx('two-sum'));
    let onTagsCalled!: () => void;
    const tagsStarted = new Promise<void>((r) => {
      onTagsCalled = r;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        onTagsCalled();
        return abortableFetch(init?.signal);
      }),
    );
    registerChatPort();

    const { posted, send } = env.connectPort('chat');
    send({ type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'Durdur' });
    await tagsStarted;
    send({ type: 'stop' });

    await vi.waitFor(() => expect(posted).toEqual([{ type: 'done', slug: 'two-sum' }]));
  });

  it('discards streamed partial text on stop with discard:true and posts done', async () => {
    env.setContext(makeCtx('two-sum'));
    await savePlan('two-sum', samplePlan);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/api/tags')) {
          return new Response(JSON.stringify({ models: [{ name: 'gemma4:12b' }] }));
        }
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (body.format?.properties?.track) {
          return ndjsonResponse([
            { message: { content: JSON.stringify({ track: 'approach' }) }, done: true },
          ]);
        }
        return abortableStreamResponse(init?.signal, 'Kısmi cevap');
      }),
    );
    registerChatPort();

    const { posted, send } = env.connectPort('chat');
    send({ type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'Sorum' });
    await vi.waitFor(() => expect(posted.some((e) => e.type === 'token')).toBe(true));
    send({ type: 'stop', discard: true });

    await vi.waitFor(() => expect(posted.at(-1)).toEqual({ type: 'done', slug: 'two-sum' }));
    expect(posted.some((e) => e.type === 'error')).toBe(false);
    const conv = await getConversation('two-sum');
    expect(conv.messages).toHaveLength(1);
    expect(conv.messages[0].role).toBe('user');
  });

  it('keeps saving streamed partial text on a normal stop without discard', async () => {
    env.setContext(makeCtx('two-sum'));
    await savePlan('two-sum', samplePlan);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/api/tags')) {
          return new Response(JSON.stringify({ models: [{ name: 'gemma4:12b' }] }));
        }
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (body.format?.properties?.track) {
          return ndjsonResponse([
            { message: { content: JSON.stringify({ track: 'approach' }) }, done: true },
          ]);
        }
        return abortableStreamResponse(init?.signal, 'Kısmi cevap');
      }),
    );
    registerChatPort();

    const { posted, send } = env.connectPort('chat');
    send({ type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'Sorum' });
    await vi.waitFor(() => expect(posted.some((e) => e.type === 'token')).toBe(true));
    send({ type: 'stop' });

    await vi.waitFor(() => expect(posted.at(-1)).toEqual({ type: 'done', slug: 'two-sum' }));
    expect(posted.some((e) => e.type === 'error')).toBe(false);
    const conv = await getConversation('two-sum');
    expect(conv.messages.at(-1)).toMatchObject({ role: 'assistant', content: 'Kısmi cevap', stopped: true });
  });
});

describe('aborting during any phase (b)', () => {
  it('ends with done (never error) when aborted while listing models', async () => {
    env.setContext(makeCtx('two-sum'));
    const controller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        controller.abort();
        return abortableFetch(init?.signal);
      }),
    );

    const events: ChatEnvelope[] = [];
    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'test' },
      (e) => events.push(e),
      controller.signal,
    );
    expect(events).toEqual([{ type: 'done', slug: 'two-sum' }]);
  });

  it('ends with done (never error) when aborted during plan generation', async () => {
    env.setContext(makeCtx('two-sum'));
    const controller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/api/tags')) {
          return new Response(JSON.stringify({ models: [{ name: 'gemma4:12b' }] }));
        }
        controller.abort();
        return abortableFetch(init?.signal);
      }),
    );

    const events: ChatEnvelope[] = [];
    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'test' },
      (e) => events.push(e),
      controller.signal,
    );
    expect(events.at(-1)).toEqual({ type: 'done', slug: 'two-sum' });
    expect(events.some((e) => e.type === 'error')).toBe(false);
  });

  it('ends with done (never error) when aborted during diagnosis', async () => {
    env.setContext(makeCtx('two-sum'));
    await savePlan('two-sum', samplePlan);
    const controller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/api/tags')) {
          return new Response(JSON.stringify({ models: [{ name: 'gemma4:12b' }] }));
        }
        controller.abort();
        return abortableFetch(init?.signal);
      }),
    );

    const events: ChatEnvelope[] = [];
    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'test' },
      (e) => events.push(e),
      controller.signal,
    );
    expect(events).toEqual([{ type: 'done', slug: 'two-sum' }]);
  });

  it('ends with done (never error) when aborted during streaming and saves partial text', async () => {
    env.setContext(makeCtx('two-sum'));
    await savePlan('two-sum', samplePlan);
    const controller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/api/tags')) {
          return new Response(JSON.stringify({ models: [{ name: 'gemma4:12b' }] }));
        }
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (body.format?.properties?.track) {
          return ndjsonResponse([
            { message: { content: JSON.stringify({ track: 'approach' }) }, done: true },
          ]);
        }
        return abortableStreamResponse(init?.signal, 'Kısmi cevap');
      }),
    );

    const events: ChatEnvelope[] = [];
    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'test' },
      (e) => {
        events.push(e);
        if (e.type === 'token') controller.abort();
      },
      controller.signal,
    );
    expect(events.at(-1)).toEqual({ type: 'done', slug: 'two-sum' });
    expect(events.some((e) => e.type === 'error')).toBe(false);
    const conv = await getConversation('two-sum');
    expect(conv.messages.at(-1)).toMatchObject({ role: 'assistant', content: 'Kısmi cevap', stopped: true });
  });
});

describe('clear and concurrent storage changes (c)', () => {
  it('does not resurrect a conversation cleared while the reply is streaming', async () => {
    env.setContext(makeCtx('two-sum'));
    await savePlan('two-sum', samplePlan);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/api/tags')) {
          return new Response(JSON.stringify({ models: [{ name: 'gemma4:12b' }] }));
        }
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (body.format?.properties?.track) {
          return ndjsonResponse([
            { message: { content: JSON.stringify({ track: 'approach' }) }, done: true },
          ]);
        }
        await clearConversation('two-sum');
        return ndjsonResponse([{ message: { content: 'Son cevap' } }, { done: true }]);
      }),
    );

    const events: ChatEnvelope[] = [];
    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'Sorum' },
      (e) => events.push(e),
      new AbortController().signal,
    );
    expect(events.at(-1)).toEqual({ type: 'done', slug: 'two-sum' });
    expect(await conversationExists('two-sum')).toBe(false);
  });

  it('preserves concurrent storage updates made while the reply is running', async () => {
    env.setContext(makeCtx('two-sum'));
    await savePlan('two-sum', samplePlan);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/api/tags')) {
          return new Response(JSON.stringify({ models: [{ name: 'gemma4:12b' }] }));
        }
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (body.format?.properties?.track) {
          return ndjsonResponse([
            { message: { content: JSON.stringify({ track: 'approach' }) }, done: true },
          ]);
        }
        const c = await getConversation('two-sum');
        c.solutionShown = true;
        c.levels.debug = 2;
        await saveConversation('two-sum', c);
        return ndjsonResponse([{ message: { content: 'Yeni cevap' } }, { done: true }]);
      }),
    );

    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'Sorum' },
      () => {},
      new AbortController().signal,
    );
    const conv = await getConversation('two-sum');
    expect(conv.solutionShown).toBe(true);
    expect(conv.levels.debug).toBe(2);
    expect(conv.messages.at(-1)?.content).toBe('Yeni cevap');
  });
});

describe('retry handling (d)', () => {
  it('deduplicates an unanswered user message and reuses its content when ask text is missing', async () => {
    env.setContext(makeCtx('two-sum'));
    await savePlan('two-sum', samplePlan);
    vi.stubGlobal('fetch', defaultOllamaFetch('İşte cevap'));

    const conv = emptyConversation();
    conv.messages.push({ role: 'user', kind: 'ask', content: 'Neden TLE?', level: 0, ts: 10 });
    await saveConversation('two-sum', conv);

    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', retry: true },
      () => {},
      new AbortController().signal,
    );

    const saved = await getConversation('two-sum');
    expect(saved.messages).toHaveLength(2);
    expect(saved.messages[0]).toMatchObject({ role: 'user', content: 'Neden TLE?' });
    expect(saved.messages[1]).toMatchObject({ role: 'assistant', content: 'İşte cevap' });
  });

  it('uses req.text on retry when provided and keeps answered history intact', async () => {
    env.setContext(makeCtx('two-sum'));
    await savePlan('two-sum', samplePlan);
    vi.stubGlobal('fetch', defaultOllamaFetch('Cevap 2'));

    const conv = emptyConversation();
    conv.messages.push({ role: 'user', kind: 'ask', content: 'Eski soru', level: 0, ts: 10 });
    await saveConversation('two-sum', conv);

    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'Yeni soru', retry: true },
      () => {},
      new AbortController().signal,
    );

    const after1 = await getConversation('two-sum');
    expect(after1.messages).toHaveLength(2);
    expect(after1.messages[0].content).toBe('Yeni soru');

    // Son mesaj asistansa retry bunu silmez.
    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'Üçüncü', retry: true },
      () => {},
      new AbortController().signal,
    );
    const after2 = await getConversation('two-sum');
    expect(after2.messages).toHaveLength(4);
  });

  it('passes force=true to ensurePlan on retry to bypass plan cooldown', async () => {
    const slug = 'retry-plan-force';
    env.setContext(makeCtx(slug));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    let planCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/api/tags')) {
          return new Response(JSON.stringify({ models: [{ name: 'gemma4:12b' }] }));
        }
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (body.format?.properties?.solution_code) {
          planCalls++;
          if (planCalls === 1) return ndjsonResponse([{ message: { content: 'invalid' }, done: true }]);
          return ndjsonResponse([{ message: { content: JSON.stringify(samplePlan) }, done: true }]);
        }
        if (body.format?.properties?.steps) {
          return ndjsonResponse([
            {
              message: {
                content: JSON.stringify({
                  steps: [
                    { goal: 'Create map', end_line: 1 },
                    { goal: 'Return answer', end_line: 2 },
                  ],
                }),
              },
              done: true,
            },
          ]);
        }
        if (body.format?.properties?.track) {
          return ndjsonResponse([
            { message: { content: JSON.stringify({ track: 'approach' }) }, done: true },
          ]);
        }
        return ndjsonResponse([{ message: { content: 'Tamam' } }, { done: true }]);
      }),
    );

    await handleChat(
      { type: 'chat', tabId: 1, slug, kind: 'ask', text: 'İlk' },
      () => {},
      new AbortController().signal,
    );
    expect(await getPlan(slug)).toBeNull();
    expect(planCalls).toBe(1);

    await handleChat(
      { type: 'chat', tabId: 1, slug, kind: 'ask', text: 'Tekrar', retry: true },
      () => {},
      new AbortController().signal,
    );
    expect(planCalls).toBe(2);
    expect(await getPlan(slug)).not.toBeNull();
    warnSpy.mockRestore();
  });
});

describe('build_check persistence (f)', () => {
  const setupBuild = async () => {
    env.setContext(makeCtx('two-sum', 'def f():\n    seen = {}'));
    await savePlan('two-sum', samplePlan);
    const conv = emptyConversation();
    conv.build = { step: 0, total: 2 };
    await saveConversation('two-sum', conv);
  };

  it('does not persist an advanced build step when generation fails', async () => {
    await setupBuild();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/api/tags')) {
          return new Response(JSON.stringify({ models: [{ name: 'gemma4:12b' }] }));
        }
        return ndjsonResponse([{ error: 'model çöktü' }]);
      }),
    );

    await expect(
      handleChat(
        { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'build_check' },
        () => {},
        new AbortController().signal,
      ),
    ).rejects.toThrow('model çöktü');

    expect((await getConversation('two-sum')).build).toEqual({ step: 0, total: 2 });
  });

  it('does not persist an advanced build step when stopped with no answer', async () => {
    await setupBuild();
    const controller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/api/tags')) {
          return new Response(JSON.stringify({ models: [{ name: 'gemma4:12b' }] }));
        }
        return abortableStreamResponse(init?.signal);
      }),
    );

    const events: ChatEnvelope[] = [];
    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'build_check' },
      (e) => {
        events.push(e);
        if (e.type === 'start') controller.abort();
      },
      controller.signal,
    );

    expect(events.at(-1)).toEqual({ type: 'done', slug: 'two-sum' });
    expect((await getConversation('two-sum')).build).toEqual({ step: 0, total: 2 });
  });

  it('persists the advanced build step when generation succeeds', async () => {
    await setupBuild();
    vi.stubGlobal('fetch', defaultOllamaFetch('Harika, şimdi 2. adım!'));

    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'build_check' },
      () => {},
      new AbortController().signal,
    );

    expect((await getConversation('two-sum')).build).toEqual({ step: 1, total: 2 });
  });
});

describe('re-reading page context after plan generation (g)', () => {
  it('uses fresh code read after a newly generated plan', async () => {
    let calls = 0;
    env.setContextHandler(async () => {
      calls++;
      return makeCtx('two-sum', calls === 1 ? 'def f():\n    old_code()' : 'def f():\n    fresh_code()');
    });
    const fetchMock = defaultOllamaFetch('Cevap');
    vi.stubGlobal('fetch', fetchMock);

    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'Kontrol et' },
      () => {},
      new AbortController().signal,
    );

    expect(calls).toBe(2);
    const lastChatCall = fetchMock.mock.calls.at(-1)!;
    const body = JSON.parse(String(lastChatCall[1]?.body));
    const lastMsg: string = body.messages.at(-1).content;
    expect(lastMsg).toContain('fresh_code()');
    expect(lastMsg).not.toContain('old_code()');
  });

  it('keeps the earlier ctx if the user navigated to a different slug during plan generation', async () => {
    let calls = 0;
    env.setContextHandler(async () => {
      calls++;
      return calls === 1
        ? makeCtx('two-sum', 'def f():\n    original_code()')
        : makeCtx('other-problem', 'def g():\n    unrelated_code()');
    });
    const fetchMock = defaultOllamaFetch('Cevap');
    vi.stubGlobal('fetch', fetchMock);

    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'Kontrol et' },
      () => {},
      new AbortController().signal,
    );

    expect(calls).toBe(2);
    const lastChatCall = fetchMock.mock.calls.at(-1)!;
    const body = JSON.parse(String(lastChatCall[1]?.body));
    const lastMsg: string = body.messages.at(-1).content;
    expect(lastMsg).toContain('original_code()');
    expect(lastMsg).not.toContain('unrelated_code()');
  });

  it('does not re-read context when the plan was already cached', async () => {
    await savePlan('two-sum', samplePlan);
    let calls = 0;
    env.setContextHandler(async () => {
      calls++;
      return makeCtx('two-sum');
    });
    vi.stubGlobal('fetch', defaultOllamaFetch('Cevap'));

    await handleChat(
      { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'Test' },
      () => {},
      new AbortController().signal,
    );

    expect(calls).toBe(1);
  });
});

describe('empty answer handling', () => {
  it('throws when the model returns an empty answer without abort', async () => {
    env.setContext(makeCtx('two-sum'));
    await savePlan('two-sum', samplePlan);
    vi.stubGlobal('fetch', defaultOllamaFetch('   '));

    const events: ChatEnvelope[] = [];
    await expect(
      handleChat(
        { type: 'chat', tabId: 1, slug: 'two-sum', kind: 'ask', text: 'Sorum' },
        (e) => {
          events.push(e);
        },
        new AbortController().signal,
      ),
    ).rejects.toThrow('Model boş cevap verdi. Tekrar dene.');

    expect(events.some((e) => e.type === 'done')).toBe(false);
    const conv = await getConversation('two-sum');
    expect(conv.messages).toHaveLength(1);
    expect(conv.messages[0].role).toBe('user');
  });
});
