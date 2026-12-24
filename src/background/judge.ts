/** Kısa, yapılandırılmış ön kararlar. Küçük model tek işe odaklanınca çok daha güvenilir. */
import { type PageContext, type Plan, type Settings, TRACK_IDS, type Track } from '../shared/types';
import { type OllamaMessage, streamChat } from './ollama';
import { suggestTrack } from './prompts';

async function askJson<T>(
  s: Settings,
  model: string,
  messages: OllamaMessage[],
  format: object,
  signal: AbortSignal,
): Promise<T | null> {
  let out = '';
  await streamChat(
    s,
    model,
    messages,
    signal,
    { token: (t) => (out += t), thinking: () => {} },
    {
      format,
      temperature: 0,
      numPredict: 200,
    },
  );
  try {
    return JSON.parse(out) as T;
  } catch {
    return null;
  }
}

const squash = (s: string) => s.replace(/\s+/g, '');

/** Kod satırının sınıf/fonksiyon imzası ya da bildirim olup olmadığını tanır. */
export const SIGNATURE_RE =
  /^(class|public:|private:|def|func|fn|impl|public|private|var \w+ = function|function|struct|import|from|#include|using|package|object|@)/;

/** Kod imzadan ibaretse (gövde yok) yaklaşım aşamasındayız; modele sormaya gerek yok. */
export function hasBody(code: string | null | undefined): boolean {
  if (!code) return false;
  const lines = code
    .replace(/\/\*[\s\S]*?\*\/|"""[\s\S]*?"""/g, '')
    .split('\n')
    .map((l) => l.replace(/(\/\/|#(?!include)).*$/, '').trim())
    .filter((l) => l && !/^[{}()[\];]+$/.test(l) && l !== 'pass');
  return lines.some((l) => !SIGNATURE_RE.test(l));
}

export async function diagnose(
  ctx: PageContext | null,
  plan: Plan | null,
  s: Settings,
  model: string,
  signal: AbortSignal,
): Promise<Track> {
  const suggested = suggestTrack(ctx);
  // Kesin durumlar
  if (!hasBody(ctx?.code)) return 'approach';
  if (suggested === 'optimize') return 'optimize';
  if (/compile|runtime/i.test(ctx?.lastResult?.status ?? '')) return 'debug';

  const r = await askJson<{ track: Track }>(
    s,
    model,
    [
      {
        role: 'system',
        content: `Classify where a student is stuck on a coding problem.
- approach: the code is barely started, or its overall idea cannot solve the problem even if small bugs are fixed.
- debug: the overall idea can produce correct answers (even if slow, even if different from the reference) but the code has a bug or is unfinished.
- optimize: the code gives correct answers but is too slow for the constraints.
When the last result is Wrong Answer and the code is a complete attempt that returns a value, choose debug unless the idea cannot be repaired by changing a few lines.`,
      },
      {
        role: 'user',
        content: `Problem: ${ctx?.question?.title ?? ctx?.slug}\n${ctx?.question?.content.slice(0, 2500) ?? ''}

Reference idea: ${plan?.approach_name ?? 'unknown'} (${plan?.time_complexity ?? '?'}). Brute force: ${plan?.naive_approach ?? 'unknown'}

Student code:\n${ctx?.code?.slice(0, s.maxCodeChars)}

Last result: ${ctx?.lastResult?.status ?? 'none'}`,
      },
    ],
    { type: 'object', properties: { track: { type: 'string', enum: TRACK_IDS } }, required: ['track'] },
    signal,
  );
  return r && TRACK_IDS.includes(r.track) ? r.track : suggested;
}

/**
 * Birlikte yazma: adım kullanıcının kodunda var mı? Model kanıt olarak koddan satır
 * göstermek zorunda; o satır kodda yoksa karar "yapılmadı" sayılır.
 */
export async function isStepDone(
  code: string | null | undefined,
  step: Plan['steps'][number],
  s: Settings,
  model: string,
  signal: AbortSignal,
): Promise<boolean> {
  if (!hasBody(code)) return false;
  const have = new Set(code!.split('\n').map(squash));
  const want = step.code.split('\n').map(squash).filter(Boolean);
  if (want.length && want.every((l) => have.has(l))) return true;

  const r = await askJson<{ evidence_line: string; done: boolean }>(
    s,
    model,
    [
      {
        role: 'system',
        content: `Check whether a student's code already contains one specific step. Different names or an equivalent form are fine; later steps may be missing.
evidence_line: copy the exact line of the student's code that implements the step, or "" if there is none.
done: true only if that line exists and is correct for this step.`,
      },
      {
        role: 'user',
        content: `Step: ${step.goal}\nExample of the step:\n${step.code}\n\nStudent code:\n${code!.slice(0, s.maxCodeChars)}`,
      },
    ],
    {
      type: 'object',
      properties: { evidence_line: { type: 'string' }, done: { type: 'boolean' } },
      required: ['evidence_line', 'done'],
    },
    signal,
  );
  const evidence = squash(r?.evidence_line ?? '');
  return !!r?.done && evidence.length > 0 && squash(code!).includes(evidence);
}
