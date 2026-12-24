// Senaryoların ortak altyapısı: sahte chrome.storage ve tek tur çalıştırma
import { readFileSync } from 'node:fs';

// PLAN_FILE verilirse kayıtlı plan kullanılır, analiz atlanır (hızlı tekrar için)
const mem: Record<string, unknown> = process.env.PLAN_FILE
  ? {
      [`plan:${process.env.PLAN_SLUG ?? 'two-sum'}`]: JSON.parse(readFileSync(process.env.PLAN_FILE, 'utf8')),
    }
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
import { cleanAnswer } from '../../src/shared/tags';
import { DEFAULT_SETTINGS, type PageContext, type RequestKind, type Skill } from '../../src/shared/types';

export const MODEL = process.env.MODEL ?? 'gemma4:12b';

export async function turn(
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
  const plan = await ensurePlan(c.slug, c, settings, MODEL, ac.signal, () => {});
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

export async function makePlan(c: PageContext) {
  const t0 = Date.now();
  const plan = await ensurePlan(c.slug, c, DEFAULT_SETTINGS, MODEL, new AbortController().signal, () => {});
  console.log(`PLAN (${((Date.now() - t0) / 1000).toFixed(0)}s):`, JSON.stringify(plan, null, 1));
  return plan;
}
