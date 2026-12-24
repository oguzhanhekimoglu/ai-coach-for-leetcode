/**
 * Sayfanın kendi JS dünyasında (world: MAIN) çalışır.
 * - Monaco editöründen kodu ve dili okur
 * - Run/Submit sonuçlarını (/submissions/detail/<id>/check/) fetch/XHR üzerinden yakalar
 * Content script ile window.postMessage üzerinden konuşur.
 */
import { type RunResult, SRC_CS, SRC_MAIN } from '../shared/types';
import { isContestUrl } from '../shared/url';

/* eslint-disable @typescript-eslint/no-explicit-any */
const w = window as any;
const CHECK_RE = /\/submissions\/detail\/([^/]+)\/check\/?/;
const INTERPRET_RE = /\/problems\/[^/]+\/interpret_solution\/?/;

let lastRunInput: string | undefined;

function post(data: Record<string, unknown>) {
  window.postMessage({ source: SRC_MAIN, ...data }, location.origin);
}

// ---------- editör ----------
function readEditor(): { code: string | null; lang: string | null } {
  const editorApi = w.monaco?.editor;
  if (editorApi) {
    const models: any[] = (editorApi.getEditors?.() ?? []).map((e: any) => e.getModel?.()).filter(Boolean);
    if (!models.length) models.push(...(editorApi.getModels?.() ?? []));
    // Testcase kutusu genelde plaintext; asıl kod editörünü seç
    const candidates = models.filter((m) => m.getLanguageId?.() !== 'plaintext');
    const pool = candidates.length ? candidates : models;
    const model = pool.sort((a, b) => b.getValueLength() - a.getValueLength())[0];
    if (model) return { code: model.getValue(), lang: model.getLanguageId?.() ?? null };
  }
  // Yedek: DOM (sanallaştırma yüzünden uzun kodlarda eksik olabilir)
  const lines = document.querySelectorAll('.monaco-editor .view-lines .view-line');
  if (lines.length) {
    return {
      code: Array.from(lines, (l) => (l.textContent ?? '').replace(/ /g, ' ')).join('\n'),
      lang: null,
    };
  }
  return { code: null, lang: null };
}

window.addEventListener('message', (e) => {
  if (e.source !== window || e.data?.source !== SRC_CS || isContestUrl(location.href)) return;
  if (e.data.type === 'GET_CODE') {
    let res: { code: string | null; lang: string | null } = { code: null, lang: null };
    try {
      res = readEditor();
    } catch {
      /* yoksay */
    }
    post({ type: 'CODE', id: e.data.id, ...res });
  }
});

// ---------- sonuç yakalama ----------
const join = (v: unknown): string | undefined => {
  if (v == null) return undefined;
  if (Array.isArray(v)) return v.join('\n') || undefined;
  return String(v) || undefined;
};

function handleCheck(url: string, data: any) {
  if (!data || data.state !== 'SUCCESS' || isContestUrl(location.href)) return; // PENDING/STARTED → bekle
  const id = url.match(CHECK_RE)?.[1] ?? '';
  const isRun = id.startsWith('runcode') || String(data.task_name ?? '').includes('RunCode');
  let status: string = data.status_msg ?? 'Bilinmiyor';
  if (isRun && status === 'Accepted' && data.correct_answer === false) status = 'Wrong Answer';

  const result: RunResult = isRun
    ? {
        kind: 'run',
        status,
        input: lastRunInput,
        output: join(data.code_answer),
        expected: join(data.expected_code_answer),
        stdout: join(data.std_output_list),
        error: data.full_runtime_error || data.full_compile_error || data.runtime_error || data.compile_error,
        passed: data.total_correct ?? undefined,
        total: data.total_testcases ?? undefined,
        ts: Date.now(),
      }
    : {
        kind: 'submit',
        status,
        input: join(data.last_testcase),
        output: join(data.code_output),
        expected: join(data.expected_output),
        stdout: join(data.std_output),
        error: data.full_runtime_error || data.full_compile_error || data.runtime_error || data.compile_error,
        passed: data.total_correct ?? undefined,
        total: data.total_testcases ?? undefined,
        ts: Date.now(),
      };
  post({ type: 'RESULT', result });
}

function captureRunInput(url: string, body: unknown) {
  if (!INTERPRET_RE.test(url) || typeof body !== 'string' || isContestUrl(location.href)) return;
  try {
    lastRunInput = JSON.parse(body).data_input;
  } catch {
    /* yoksay */
  }
}

const urlOf = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

const origFetch = window.fetch;
window.fetch = async function (input: RequestInfo | URL, init?: RequestInit) {
  const url = urlOf(input);
  captureRunInput(url, init?.body);
  const res = await origFetch.call(this, input, init);
  if (CHECK_RE.test(url)) {
    res
      .clone()
      .json()
      .then((d) => handleCheck(url, d))
      .catch(() => {});
  }
  return res;
};

const origOpen = XMLHttpRequest.prototype.open;
const origSend = XMLHttpRequest.prototype.send;
XMLHttpRequest.prototype.open = function (this: XMLHttpRequest & { __lcaiUrl?: string }, ...args: any[]) {
  this.__lcaiUrl = String(args[1]);
  return (origOpen as any).apply(this, args);
};
XMLHttpRequest.prototype.send = function (this: XMLHttpRequest & { __lcaiUrl?: string }, body?: any) {
  const url = this.__lcaiUrl ?? '';
  captureRunInput(url, body);
  if (CHECK_RE.test(url)) {
    this.addEventListener('load', () => {
      try {
        handleCheck(url, JSON.parse(this.responseText));
      } catch {
        /* yoksay */
      }
    });
  }
  return origSend.call(this, body);
};
