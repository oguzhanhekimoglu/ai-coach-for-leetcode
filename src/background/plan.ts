/**
 * Gizli soru analizi: model soruyu bir kez kendisi çözer ve öğretim planı çıkarır.
 * Sonraki tüm ipuçları bu plana dayanır (somut ve doğru olsunlar diye). Kullanıcıya gösterilmez.
 */
import { getPlan, savePlan } from '../shared/storage';
import type { PageContext, Plan, Settings } from '../shared/types';
import { type OllamaMessage, streamChat } from './ollama';

const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    approach_name: { type: 'string' },
    key_insight: { type: 'string' },
    naive_approach: { type: 'string' },
    time_complexity: { type: 'string' },
    space_complexity: { type: 'string' },
    pitfalls: { type: 'array', items: { type: 'string' } },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: { goal: { type: 'string' }, code: { type: 'string' } },
        required: ['goal', 'code'],
      },
    },
    solution_code: { type: 'string' },
  },
  required: [
    'approach_name',
    'key_insight',
    'naive_approach',
    'time_complexity',
    'space_complexity',
    'pitfalls',
    'steps',
    'solution_code',
  ],
};

const SYSTEM = `You are an expert competitive programmer and a teacher.
Solve the given LeetCode problem correctly, then produce a teaching plan as JSON.
Think carefully about correctness and edge cases before writing the solution.

Fields:
- approach_name: the optimal technique (e.g. "Hash map of seen values", "Two pointers on sorted array").
- key_insight: the single observation that makes the optimal approach work, explained concretely.
- naive_approach: the obvious brute force and why it is too slow for the constraints.
- time_complexity / space_complexity: of the optimal solution, e.g. "O(n)".
- pitfalls: 2-5 concrete edge cases or common bugs for THIS problem (mention specific inputs).
- steps: 4-8 small incremental steps to write the solution from scratch, in order. Each step has
  "goal" (one sentence, what this step achieves and why) and "code" (the 1-4 lines added in that step).
  Concatenating the steps' code must give the full solution.
- solution_code: the complete, correct solution in the requested language, using the exact
  class/function signature LeetCode provides. No explanations inside, minimal comments.`;

const LANG_NAMES: Record<string, string> = {
  python: 'Python 3',
  cpp: 'C++',
  java: 'Java',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  csharp: 'C#',
  go: 'Go',
  rust: 'Rust',
  kotlin: 'Kotlin',
  swift: 'Swift',
  c: 'C',
};
export const langName = (id: string | null) => (id ? (LANG_NAMES[id] ?? id) : 'Python 3');

function userPrompt(ctx: PageContext, lang: string): string {
  const q = ctx.question!;
  const sig = ctx.code?.trim()
    ? `\n\nThe user's editor currently contains (use the same signature):\n\`\`\`\n${ctx.code.slice(0, 3000)}\n\`\`\``
    : '';
  return `Language: ${langName(lang)}\n\nProblem ${q.id}. ${q.title} (${q.difficulty})\n\n${q.content.slice(0, 6000)}${sig}`;
}

function valid(p: Partial<Plan>): p is Omit<Plan, 'lang' | 'model' | 'createdAt'> {
  return (
    typeof p.solution_code === 'string' &&
    p.solution_code.trim().length > 0 &&
    Array.isArray(p.steps) &&
    p.steps.length > 0 &&
    typeof p.key_insight === 'string'
  );
}

const failedAt = new Map<string, number>();
const RETRY_MS = 10 * 60 * 1000;

/** Kayıtlı planı döner; yoksa (veya dil değiştiyse) üretir. Üretilemezse eski plan ya da null. */
export async function ensurePlan(
  slug: string,
  ctx: PageContext | null,
  s: Settings,
  model: string,
  signal: AbortSignal,
  onProgress: (tokens: number) => void,
  force = false,
): Promise<Plan | null> {
  const lang = ctx?.lang || 'python';
  const existing = await getPlan(slug);
  if (existing && existing.lang === lang) return existing;
  if (!ctx?.question) return existing;
  const failed = failedAt.get(`${slug}:${lang}`);
  if (!force && failed && Date.now() - failed < RETRY_MS) return existing;

  onProgress(0);
  const messages: OllamaMessage[] = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: userPrompt(ctx, lang) },
  ];
  let out = '';
  let n = 0;
  try {
    await streamChat(
      s,
      model,
      messages,
      signal,
      {
        token: (t) => {
          out += t;
          if (++n % 10 === 0) onProgress(n);
        },
        thinking: () => {
          if (++n % 10 === 0) onProgress(n);
        },
      },
      {
        format: PLAN_SCHEMA,
        temperature: 0.2,
        numPredict: s.deepAnalysis ? 12000 : 3000,
        think: s.deepAnalysis,
      },
    );
    if (!out.trim()) throw new Error('Model boş cevap döndü (token sınırı düşünmeye harcanmış olabilir)');
    const parsed = JSON.parse(out) as Partial<Plan>;
    if (!valid(parsed)) throw new Error('Plan eksik alanlar içeriyor');
    const plan: Plan = {
      ...parsed,
      pitfalls: parsed.pitfalls ?? [],
      naive_approach: parsed.naive_approach ?? '',
      approach_name: parsed.approach_name ?? '',
      time_complexity: parsed.time_complexity ?? '',
      space_complexity: parsed.space_complexity ?? '',
      lang,
      model,
      createdAt: Date.now(),
    };
    failedAt.delete(`${slug}:${lang}`);
    await savePlan(slug, plan);
    return plan;
  } catch (e) {
    if (signal.aborted) throw e;
    console.warn('Plan üretilemedi', e);
    failedAt.set(`${slug}:${lang}`, Date.now());
    return existing;
  }
}
