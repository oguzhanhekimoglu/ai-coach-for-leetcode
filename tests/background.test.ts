import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagnose, hasBody, isStepDone } from '../src/background/judge';
import { pickModel, streamChat } from '../src/background/ollama';
import { ensurePlan } from '../src/background/plan';
import { buildMessages, planNotes, suggestTrack } from '../src/background/prompts';
import { prepareTurn } from '../src/background/turn';
import { emptyConversation } from '../src/shared/storage';
import { DEFAULT_SETTINGS, type PageContext, type Plan } from '../src/shared/types';

const ctx: PageContext = {
  slug: 'sample',
  question: { id: '0', title: 'Sample', difficulty: 'Easy', content: 'Find a pair.' },
  code: 'for i in nums:\n    pass',
  lang: 'python',
  lastResult: null,
};
const result = (status: string): PageContext => ({
  ...ctx,
  lastResult: { kind: 'run', status, ts: Date.now() },
});
const plan: Plan = {
  lang: 'python',
  approach_name: 'hash map',
  key_insight: 'complement',
  naive_approach: 'pairs',
  time_complexity: 'O(n)',
  space_complexity: 'O(n)',
  pitfalls: [],
  steps: [
    { goal: 'FIRST GOAL', code: 'seen = {}' },
    { goal: 'SECOND GOAL', code: 'return []' },
  ],
  solution_code: 'pass',
  model: 'm',
  createdAt: 0,
};

afterEach(() => vi.unstubAllGlobals());

describe('pickModel', () => {
  it('prefers the newest local gemma and never auto-picks a cloud model', () => {
    expect(pickModel(DEFAULT_SETTINGS, ['gemma3:12b', 'gemma4:12b', 'gemma9:cloud'])).toBe('gemma4:12b');
    expect(pickModel(DEFAULT_SETTINGS, ['big:675b-cloud', 'nomic-embed-text'])).toBeNull();
    expect(pickModel({ ...DEFAULT_SETTINGS, model: 'mine' }, [])).toBe('mine');
  });
});

describe('suggestTrack', () => {
  it('uses code and the last result', () => {
    expect(suggestTrack({ ...ctx, code: '' })).toBe('approach');
    expect(suggestTrack(result('Wrong Answer'))).toBe('debug');
    expect(suggestTrack(result('Time Limit Exceeded'))).toBe('optimize');
  });
});

const signal = new AbortController().signal;
/** Ollama'nın tek parça JSON cevabını taklit eder */
const reply = (o: object) => {
  const f = vi.fn(
    async () => new Response(`${JSON.stringify({ message: { content: JSON.stringify(o) }, done: true })}\n`),
  );
  vi.stubGlobal('fetch', f);
  return f;
};
const withRequest = (kind: 'hint' | 'build_check') => {
  const conv = emptyConversation();
  conv.messages.push({ role: 'user', kind, content: 'x', level: 0, ts: 0 });
  return conv;
};

describe('prompts', () => {
  it('sends numbered code and the level rule', () => {
    const m = buildMessages({
      conv: withRequest('hint'),
      kind: 'hint',
      ctx,
      plan,
      settings: DEFAULT_SETTINGS,
      track: 'approach',
      level: 1,
      inBuild: false,
    });
    expect(m.at(-1)!.content).toContain('1| for i in nums:');
    expect(m.at(-1)!.content).toContain('Seviye 1 (Yön)');
  });

  it('reveals the plan only as the level allows', () => {
    expect(planNotes(plan, 'approach', 0)).toBe('');
    expect(planNotes(plan, 'optimize', 1)).toContain('complement');
    expect(planNotes(plan, 'optimize', 1)).not.toContain('hash map');
    expect(planNotes(plan, 'approach', 2)).toContain('hash map');
    expect(planNotes(plan, 'approach', 2)).not.toContain('Referans çözüm');
  });
});

describe('judge', () => {
  it('detects starter code in several languages', () => {
    expect(hasBody('class Solution:\n    def f(self, a: List[int]) -> int:\n        ')).toBe(false);
    expect(hasBody('class Solution {\npublic:\n    int f(vector<int>& a) {\n        \n    }\n};')).toBe(true); // C++ imzası belirsiz: modele sorulur
    expect(hasBody('class Solution:\n    def f(self):\n        x = 1')).toBe(true);
  });

  it('skips the model when the situation is certain', async () => {
    const f = reply({ track: 'debug' });
    expect(await diagnose({ ...ctx, code: '' }, plan, DEFAULT_SETTINGS, 'm', signal)).toBe('approach');
    expect(await diagnose(result('Time Limit Exceeded'), plan, DEFAULT_SETTINGS, 'm', signal)).toBe(
      'optimize',
    );
    expect(f).not.toHaveBeenCalled();
  });

  it('rejects a step whose evidence is not in the code', async () => {
    reply({ evidence_line: 'seen = dict()', done: true });
    expect(await isStepDone('def f():\n    x = 1', plan.steps[0], DEFAULT_SETTINGS, 'm', signal)).toBe(false);
    expect(
      await isStepDone('def f():\n    seen = dict()', plan.steps[0], DEFAULT_SETTINGS, 'm', signal),
    ).toBe(true);
  });
});

describe('build mode', () => {
  const check = async (code: string, step: number) => {
    reply({ evidence_line: '', done: false });
    const conv = withRequest('build_check');
    conv.build = { step, total: 2 };
    const turn = await prepareTurn({
      conv,
      kind: 'build_check',
      ctx: { ...ctx, code },
      plan,
      settings: DEFAULT_SETTINGS,
      model: 'm',
      signal,
    });
    return { conv, text: turn.messages.at(-1)!.content };
  };

  it('stays on a missing step', async () => {
    const { conv, text } = await check('def f():\n    ', 0);
    expect(conv.build!.step).toBe(0);
    expect(text).toContain('henüz YOK');
  });
  it('advances on a finished step', async () => {
    const { conv, text } = await check('def f():\n    seen = {}', 0);
    expect(conv.build!.step).toBe(1);
    expect(text).toContain('SECOND GOAL');
  });
  it('closes after the last step', async () => {
    const { conv, text } = await check('def f():\n    return []', 1);
    expect(conv.build).toBeNull();
    expect(text).toContain('Tüm adımlar tamamlandı');
  });
});

describe('streamChat', () => {
  const run = async (chunks: string[]) => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => {
      const enc = new TextEncoder();
      return new Response(
        new ReadableStream({
          start(c) {
            for (const x of chunks) c.enqueue(enc.encode(x));
            c.close();
          },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    let out = '';
    await streamChat(DEFAULT_SETTINGS, 'm', [], new AbortController().signal, {
      token: (t) => {
        out += t;
      },
      thinking: () => {},
    });
    return { out, body: JSON.parse(fetchMock.mock.calls[0][1].body as string) };
  };

  it('joins NDJSON split across chunks, with thinking off', async () => {
    const { out, body } = await run([
      '{"message":{"content":"Mer',
      'haba"}}\n{"message":{"content":"!"}}\n',
      '{"done":true}\n',
    ]);
    expect(out).toBe('Merhaba!');
    expect(body.think).toBe(false);
  });

  it('surfaces errors sent mid-stream', async () => {
    await expect(run(['{"error":"boom"}\n'])).rejects.toThrow('boom');
  });

  it('processes a final line without a trailing newline', async () => {
    const { out } = await run(['{"message":{"content":"Selam"}}\n{"message":{"content":"!"},"done":true}']);
    expect(out).toBe('Selam!');
  });

  it('fails when the stream ends without a done:true line', async () => {
    await expect(run(['{"message":{"content":"Yarım"}}\n'])).rejects.toThrow('Bağlantı yarıda kesildi');
    await expect(run(['{"message":{"content":"Yarım"}}'])).rejects.toThrow('Bağlantı yarıda kesildi');
    await expect(run([])).rejects.toThrow('Bağlantı yarıda kesildi');
  });
});

describe('ensurePlan cooldown', () => {
  it('respects failure cooldown unless force is true', async () => {
    const store = new Map<string, unknown>();
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async (k: string) => (store.has(k) ? { [k]: store.get(k) } : {}),
          set: async (items: Record<string, unknown>) => {
            for (const [k, v] of Object.entries(items)) store.set(k, v);
          },
          remove: async () => {},
        },
      },
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const planReply = {
      ...plan,
      steps: undefined,
      solution_code: 'class Solution:\n    def f(self):\n        seen = {}\n        return []',
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"message":{"content":"not-json"},"done":true}\n'))
      .mockResolvedValueOnce(
        new Response(`${JSON.stringify({ message: { content: JSON.stringify(planReply) }, done: true })}\n`),
      )
      .mockResolvedValueOnce(
        new Response(
          `${JSON.stringify({
            message: {
              content: JSON.stringify({
                steps: [
                  { goal: 'Sözlük kur', end_line: 3 },
                  { goal: 'Sonucu döndür', end_line: 4 },
                ],
              }),
            },
            done: true,
          })}\n`,
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const slug = 'plan-cooldown-test';
    const first = await ensurePlan(slug, ctx, DEFAULT_SETTINGS, 'm', signal, () => {});
    expect(first).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Bekleme süresinde tekrar çağırmak ağa gitmez.
    const cooled = await ensurePlan(slug, ctx, DEFAULT_SETTINGS, 'm', signal, () => {});
    expect(cooled).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // force=true bekleme süresini atlar ve iki çağrıda (plan + adım bölme) planı üretir.
    const forced = await ensurePlan(slug, ctx, DEFAULT_SETTINGS, 'm', signal, () => {}, true);
    expect(forced).not.toBeNull();
    expect(forced!.approach_name).toBe('hash map');
    expect(forced!.steps).toEqual([
      { goal: 'Sözlük kur', code: 'seen = {}' },
      { goal: 'Sonucu döndür', code: 'return []' },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    warnSpy.mockRestore();
  });

  it('still yields full step coverage when splitSteps returns unparseable JSON', async () => {
    const store = new Map<string, unknown>();
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async (k: string) => (store.has(k) ? { [k]: store.get(k) } : {}),
          set: async (items: Record<string, unknown>) => {
            for (const [k, v] of Object.entries(items)) store.set(k, v);
          },
          remove: async () => {},
        },
      },
    });
    const solution = [
      'class Solution:',
      '    def twoSum(self, nums, target):',
      '        seen = {}',
      '        for i, x in enumerate(nums):',
      '            if target - x in seen:',
      '                return [seen[target - x], i]',
      '            seen[x] = i',
      '        return []',
    ].join('\n');
    const planReply = { ...plan, steps: undefined, solution_code: solution };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(`${JSON.stringify({ message: { content: JSON.stringify(planReply) }, done: true })}\n`),
      )
      .mockResolvedValueOnce(new Response('{"message":{"content":"bozuk-json"},"done":true}\n'));
    vi.stubGlobal('fetch', fetchMock);

    const res = await ensurePlan('plan-split-fallback', ctx, DEFAULT_SETTINGS, 'm', signal, () => {});
    expect(res).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const joined = res!.steps.flatMap((s) => s.code.split('\n')).filter((l) => l.trim());
    expect(joined).toEqual([
      'seen = {}',
      'for i, x in enumerate(nums):',
      '    if target - x in seen:',
      '        return [seen[target - x], i]',
      '    seen[x] = i',
      'return []',
    ]);
  });
});

describe('ensurePlan abort', () => {
  it('does not save a plan if signal is aborted before splitSteps', async () => {
    const store = new Map<string, unknown>();
    const setMock = vi.fn(async (items: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(items)) store.set(k, v);
    });
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async (k: string) => (store.has(k) ? { [k]: store.get(k) } : {}),
          set: setMock,
          remove: async () => {},
        },
      },
    });

    const controller = new AbortController();
    const fetchMock = vi.fn(async () => {
      // Yanıt tamamlanırken (ör. sohbet silinince) istek iptal edilmiş olsun.
      controller.abort('discard');
      const body = `${JSON.stringify({ message: { content: JSON.stringify(plan) }, done: true })}\n`;
      return new Response(body);
    });
    vi.stubGlobal('fetch', fetchMock);

    const slug = 'plan-aborted';
    const res = await ensurePlan(slug, ctx, DEFAULT_SETTINGS, 'm', controller.signal, () => {});
    expect(res).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(setMock).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });

  it('does not save a plan if signal is aborted during splitSteps', async () => {
    const store = new Map<string, unknown>();
    const setMock = vi.fn(async (items: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(items)) store.set(k, v);
    });
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async (k: string) => (store.has(k) ? { [k]: store.get(k) } : {}),
          set: setMock,
          remove: async () => {},
        },
      },
    });

    const controller = new AbortController();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(`${JSON.stringify({ message: { content: JSON.stringify(plan) }, done: true })}\n`),
      )
      .mockImplementationOnce(async () => {
        controller.abort('discard');
        const content = JSON.stringify({ steps: [{ goal: 'a', end_line: 1 }] });
        return new Response(`${JSON.stringify({ message: { content }, done: true })}\n`);
      });
    vi.stubGlobal('fetch', fetchMock);

    const slug = 'plan-aborted-split';
    const res = await ensurePlan(slug, ctx, DEFAULT_SETTINGS, 'm', controller.signal, () => {});
    expect(res).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(setMock).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });
});
