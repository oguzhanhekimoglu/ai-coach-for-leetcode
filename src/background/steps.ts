/**
 * Referans çözümün gövdesini kesin satır sınırlarıyla adımlara böler.
 * Adım kodları doğrudan solution_code'dan kesildiği için birleşince daima geçerli gövdeyi verir.
 */
import type { Plan, Settings } from '../shared/types';
import { SIGNATURE_RE } from './judge';
import { type OllamaMessage, streamChat } from './ollama';

export interface StepCut {
  goal: string;
  end_line: number;
}

const BRACKETS_ONLY_RE = /^[{}()[\];]+$/;
// judge.ts'teki SIGNATURE_RE C++ dönüş tiplerini ve Rust/Kotlin yöntem başlıklarını kapsamaz.
const EXTRA_SIG_RE = /^(?:pub\s+fn\b|fun\s+\w+\s*\(|protected:)/;
const CPP_SIG_RE =
  /^(?!return\b|if\b|else\b|for\b|while\b|switch\b|catch\b|do\b)[\w:<>,[\]*&\s]+[\s*&](?!(?:if|for|while|switch|catch)\b)\w+\s*\([^;]*\)\s*(?:const\s*)?\{$/;

const SPLIT_SCHEMA = {
  type: 'object',
  properties: {
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          goal: { type: 'string' },
          end_line: { type: 'integer' },
        },
        required: ['goal', 'end_line'],
      },
    },
  },
  required: ['steps'],
};

const SYSTEM = `You are a coding teacher preparing a step-by-step walkthrough.
You will be given a solution with 1-based line numbers and the line range of its function body.
Split the function body into 3-8 small consecutive steps that a beginner can write one at a time in this order.
Rules:
- Each step is 1-4 lines and must not cut a single statement.
- Return JSON with a "steps" array. Each item has:
  - "goal": one sentence explaining what these lines do and why.
  - "end_line": the 1-based line number of the last line of this step.
- Stay within the stated body line range and cover up to the body's last line.`;

const normalizeLines = (solution: string): string[] => solution.replace(/\r\n?/g, '\n').split('\n');
const indentOf = (line: string): number => line.match(/^[ \t]*/)?.[0].length ?? 0;

function isSignature(code: string): boolean {
  return SIGNATURE_RE.test(code) || EXTRA_SIG_RE.test(code) || (code.endsWith('{') && CPP_SIG_RE.test(code));
}

function isTrivialStep(lines: string[]): boolean {
  return lines.every((l) => {
    const t = l.trim();
    return !t || BRACKETS_ONLY_RE.test(t);
  });
}

function trimBlankLines(lines: string[]): string[] {
  let a = 0;
  let b = lines.length;
  while (a < b && !lines[a].trim()) a++;
  while (b > a && !lines[b - 1].trim()) b--;
  return lines.slice(a, b);
}

/** Çözümdeki fonksiyon gövdesinin 0 tabanlı kapsayıcı [start, end] satır aralığını bulur. */
export function bodyRange(solution: string): { start: number; end: number } | null {
  const lines = normalizeLines(solution);
  let start = -1;
  let inBlock = false;
  let inDocstring: '"""' | "'''" | null = null;

  for (let i = 0; i < lines.length; i++) {
    let trimmed = lines[i].trim();
    if (!trimmed) continue;

    if (inBlock) {
      const close = trimmed.indexOf('*/');
      if (close < 0) continue;
      inBlock = false;
      trimmed = trimmed.slice(close + 2).trim();
      if (!trimmed) continue;
    }

    if (inDocstring) {
      const close = trimmed.indexOf(inDocstring);
      if (close < 0) continue;
      inDocstring = null;
      trimmed = trimmed.slice(close + 3).trim();
      if (!trimmed) continue;
    }

    trimmed = trimmed.replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (!trimmed) continue;

    if (trimmed.startsWith('/*')) {
      inBlock = true;
      continue;
    }

    if (trimmed.startsWith('"""') || trimmed.startsWith("'''")) {
      const q = trimmed.startsWith('"""') ? '"""' : "'''";
      const rest = trimmed.slice(3);
      const close = rest.indexOf(q);
      if (close < 0) {
        inDocstring = q;
        continue;
      }
      trimmed = rest.slice(close + 3).trim();
      if (!trimmed) continue;
    }

    if (trimmed.startsWith('//') || (trimmed.startsWith('#') && !trimmed.startsWith('#include'))) {
      continue;
    }

    const code = trimmed.replace(/(\/\/|#(?!include)).*$/, '').trim();
    if (!code || BRACKETS_ONLY_RE.test(code) || isSignature(code)) continue;

    start = i;
    break;
  }

  if (start < 0) return null;

  const startIndent = indentOf(lines[start]);
  let end = start;
  for (let i = lines.length - 1; i >= start; i--) {
    if (lines[i].trim() && indentOf(lines[i]) >= startIndent) {
      end = i;
      break;
    }
  }
  return { start, end };
}

/** 1 tabanlı satır kesimlerini gövdeye hizalar, girintiyi temizler ve boş/parantez adımları birleştirir. */
export function cutSteps(solution: string, cuts: StepCut[]): Plan['steps'] {
  const range = bodyRange(solution);
  if (!range) return [];

  const lines = normalizeLines(solution);
  const bodyLines = lines.slice(range.start, range.end + 1);
  const nonBlankIndents = bodyLines.filter((l) => l.trim().length > 0).map(indentOf);
  const commonIndent = nonBlankIndents.length ? Math.min(...nonBlankIndents) : 0;
  const dedented = bodyLines.map((l) => (l.trim().length > 0 ? l.slice(commonIndent) : ''));

  const firstLine = range.start + 1;
  const lastLine = range.end + 1;

  const sorted = cuts
    .filter((c) => Number.isInteger(c.end_line) && c.end_line >= firstLine && c.end_line <= lastLine)
    .sort((a, b) => a.end_line - b.end_line);

  const unique: StepCut[] = [];
  for (const c of sorted) {
    if (unique.length && unique[unique.length - 1].end_line === c.end_line) continue;
    unique.push({ goal: c.goal.trim() || 'Sıradaki satırları ekle', end_line: c.end_line });
  }

  if (!unique.length) {
    unique.push({ goal: 'Çözümü yaz', end_line: lastLine });
  } else {
    unique[unique.length - 1] = { ...unique[unique.length - 1], end_line: lastLine };
  }

  const raw: { goal: string; lines: string[] }[] = [];
  let prev = 0;
  for (const c of unique) {
    const to = c.end_line - range.start;
    raw.push({ goal: c.goal, lines: dedented.slice(prev, to) });
    prev = to;
  }

  // Sadece parantez/noktalı virgül/boş satırdan oluşan adımları komşuya birleştir.
  const merged: { goal: string; lines: string[] }[] = [];
  let leading: string[] = [];
  for (const step of raw) {
    if (isTrivialStep(step.lines)) {
      if (merged.length) {
        merged[merged.length - 1].lines.push(...step.lines);
      } else {
        leading.push(...step.lines);
      }
    } else if (leading.length) {
      merged.push({ goal: step.goal, lines: [...leading, ...step.lines] });
      leading = [];
    } else {
      merged.push({ goal: step.goal, lines: [...step.lines] });
    }
  }
  if (!merged.length && leading.length) {
    merged.push({ goal: raw[0].goal, lines: leading });
  }

  return merged.map((s) => ({
    goal: s.goal,
    code: trimBlankLines(s.lines).join('\n'),
  }));
}

function fallbackCuts(start: number, end: number): StepCut[] {
  const cuts: StepCut[] = [];
  const lastLine = end + 1;
  for (let line = start + 3; line <= lastLine; line += 3) {
    cuts.push({ goal: 'Sıradaki satırları ekle', end_line: line });
  }
  if (!cuts.length || cuts[cuts.length - 1].end_line < lastLine) {
    cuts.push({ goal: 'Sıradaki satırları ekle', end_line: lastLine });
  }
  return cuts;
}

/** Çözümü modelle satır numaralarına göre adımlara böler; bozuk JSON gelirse 3 satırlık yedeğe düşer. */
export async function splitSteps(
  solution: string,
  lang: string,
  s: Settings,
  model: string,
  signal: AbortSignal,
): Promise<Plan['steps']> {
  const range = bodyRange(solution);
  if (!range) return [];

  const numbered = normalizeLines(solution)
    .map((l, i) => `${String(i + 1).padStart(3)}| ${l}`)
    .join('\n');
  const user = [
    `Language: ${lang}`,
    `Function body lines: ${range.start + 1} to ${range.end + 1}`,
    '',
    '```',
    numbered,
    '```',
  ].join('\n');
  const messages: OllamaMessage[] = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: user },
  ];

  let out = '';
  await streamChat(
    s,
    model,
    messages,
    signal,
    {
      token: (t) => {
        out += t;
      },
      thinking: () => {},
    },
    { format: SPLIT_SCHEMA, temperature: 0, numPredict: 900 },
  );

  let cuts: StepCut[] | null = null;
  try {
    const parsed = JSON.parse(out) as { steps?: unknown };
    if (Array.isArray(parsed?.steps)) {
      cuts = parsed.steps.filter(
        (item): item is StepCut =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as StepCut).goal === 'string' &&
          typeof (item as StepCut).end_line === 'number',
      );
    }
  } catch {
    // Model geçersiz JSON döndüyse sabit aralıklı kesime düş.
  }

  return cutSteps(solution, cuts ?? fallbackCuts(range.start, range.end));
}
