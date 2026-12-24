import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagnose, hasBody, isStepDone } from '../src/background/judge';
import { pickModel, streamChat } from '../src/background/ollama';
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
    async () => new Response(JSON.stringify({ message: { content: JSON.stringify(o) }, done: true }) + '\n'),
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
            chunks.forEach((x) => c.enqueue(enc.encode(x)));
            c.close();
          },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    let out = '';
    await streamChat(DEFAULT_SETTINGS, 'm', [], new AbortController().signal, {
      token: (t) => (out += t),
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
});
