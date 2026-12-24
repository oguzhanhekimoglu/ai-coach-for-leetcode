// chrome.storage mock
import { readFileSync } from 'node:fs';

// PLAN_FILE verilirse kayıtlı plan kullanılır, analiz atlanır (hızlı tekrar için)
const mem: Record<string, unknown> = process.env.PLAN_FILE
  ? { 'plan:two-sum': JSON.parse(readFileSync(process.env.PLAN_FILE, 'utf8')) }
  : {};
(globalThis as any).chrome = {
  storage: {
    local: {
      get: async (k: string | string[]) =>
        Object.fromEntries((Array.isArray(k) ? k : [k]).map((x) => [x, mem[x]])),
      set: async (o: Record<string, unknown>) => Object.assign(mem, o),
      remove: async () => {},
    },
  },
};

import { streamChat } from '../../src/background/ollama';
import { ensurePlan } from '../../src/background/plan';
import { prepareTurn } from '../../src/background/turn';
import { emptyConversation } from '../../src/shared/storage';
import { cleanAnswer } from '../../src/shared/tags';
import { DEFAULT_SETTINGS, type PageContext, type RequestKind, type Skill } from '../../src/shared/types';

const MODEL = process.env.MODEL ?? 'gemma4:12b';
const question = {
  id: '1',
  title: 'Two Sum',
  difficulty: 'Easy',
  content: `Input: an integer list nums and an integer target. Exactly one pair of different positions i, j satisfies nums[i] + nums[j] == target. Return those two positions in any order.
Sample: nums = [3,2,4], target = 6 gives [1,2]
Limits: up to 10^4 numbers, values between -10^9 and 10^9.`,
};
const STARTER = 'class Solution:\n    def twoSum(self, nums: List[int], target: int) -> List[int]:\n        ';
const BUGGY =
  STARTER.trimEnd() +
  '\n        for i in range(len(nums)):\n            for j in range(len(nums)):\n                if nums[i] + nums[j] == target:\n                    return [i, j]';
const SLOW =
  STARTER.trimEnd() +
  '\n        for i in range(len(nums)):\n            for j in range(i + 1, len(nums)):\n                if nums[i] + nums[j] == target:\n                    return [i, j]';

const ctx = (code: string, lastResult: any = null): PageContext => ({
  slug: 'two-sum',
  question,
  code,
  lang: 'python',
  lastResult,
});

async function turn(
  label: string,
  c: PageContext,
  conv: any,
  kind: RequestKind,
  skill: Skill,
  text?: string,
) {
  const settings = { ...DEFAULT_SETTINGS, skill };
  const ac = new AbortController();
  const t0 = Date.now();
  const plan = await ensurePlan('two-sum', c, settings, MODEL, ac.signal, () => {});
  conv.messages.push({ role: 'user', content: text ?? kind, kind, level: 0, ts: 0 });
  const { messages, track, level, inBuild } = await prepareTurn({
    conv,
    kind,
    ctx: c,
    plan,
    settings,
    model: MODEL,
    signal: ac.signal,
  });
  let raw = '';
  await streamChat(settings, MODEL, messages, ac.signal, { token: (x) => (raw += x), thinking: () => {} });
  if (kind === 'hint') conv.levels[track] = level;
  conv.track = track;
  conv.messages.push({ role: 'assistant', content: cleanAnswer(raw), level, track, build: inBuild, ts: 0 });
  console.log(
    `\n========== ${label} [${skill}, ${kind}] ${((Date.now() - t0) / 1000).toFixed(0)}s → ${track} ${level} build=${JSON.stringify(conv.build)}\n${cleanAnswer(raw)}`,
  );
}

const t0 = Date.now();
const plan = await ensurePlan(
  'two-sum',
  ctx(STARTER),
  DEFAULT_SETTINGS,
  MODEL,
  new AbortController().signal,
  () => {},
);
console.log(`PLAN (${((Date.now() - t0) / 1000).toFixed(0)}s):`, JSON.stringify(plan, null, 1));

// 1) Yeni başlayan, boş kod, iki ipucu
let conv: any = emptyConversation();
await turn('S1a boş kod', ctx(STARTER), conv, 'hint', 'beginner');
await turn('S1b boş kod', ctx(STARTER), conv, 'hint', 'beginner');

// 2) Orta, hatalı kod + Wrong Answer
conv = emptyConversation();
const wa = {
  kind: 'run',
  status: 'Wrong Answer',
  input: '[3,2,4]\n6',
  output: '[0,0]',
  expected: '[1,2]',
  ts: Date.now(),
};
await turn('S2a bug', ctx(BUGGY, wa), conv, 'hint', 'intermediate');
await turn('S2b bug', ctx(BUGGY, wa), conv, 'hint', 'intermediate');

// 3) Orta, O(n^2) + TLE
conv = emptyConversation();
const tle = { kind: 'submit', status: 'Time Limit Exceeded', passed: 57, total: 63, ts: Date.now() };
await turn('S3a TLE', ctx(SLOW, tle), conv, 'hint', 'intermediate');
await turn('S3b TLE', ctx(SLOW, tle), conv, 'hint', 'intermediate');

// 4) Yeni başlayan, birlikte yazma
conv = emptyConversation();
await turn('S4a build start', ctx(STARTER), conv, 'build_start', 'beginner');
if (!plan) throw new Error('plan yok');
const code1 = plan.steps[0].code;
const step1 = code1.includes('class ')
  ? code1
  : STARTER.trimEnd() + '\n        ' + code1.split('\n').join('\n        ');
console.log('S4 kod:\n' + step1);
await turn('S4b adım yazılmadı (eksik beklenir)', ctx(STARTER), conv, 'build_check', 'beginner');
await turn('S4c adım yazıldı (tamam beklenir)', ctx(step1), conv, 'build_check', 'beginner');
const other = STARTER.trimEnd() + '\n        gorulenler = dict()';
conv.build = { step: 0, total: plan.steps.length };
await turn('S4d farklı isimle yazıldı (ilerlemeli)', ctx(other), conv, 'build_check', 'beginner');
