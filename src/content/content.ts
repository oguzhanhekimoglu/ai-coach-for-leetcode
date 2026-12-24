/**
 * İzole content script: soru metnini açık sayfadan okur, main-world
 * script'inden kod/sonuç alır ve side panel/background'a bağlam sağlar.
 */
import { getLastResult, saveLastResult } from '../shared/storage';
import { type PageContext, type QuestionInfo, type RunResult, SRC_CS, SRC_MAIN } from '../shared/types';
import { slugFromUrl } from '../shared/url';
import { readQuestion } from './question';

const currentSlug = () => slugFromUrl(location.href);

// ---------- main world köprüsü ----------
const pending = new Map<string, (v: { code: string | null; lang: string | null }) => void>();

window.addEventListener('message', (e) => {
  if (e.source !== window || e.data?.source !== SRC_MAIN) return;
  const d = e.data;
  if (d.type === 'CODE') {
    pending.get(d.id)?.({ code: d.code ?? null, lang: d.lang ?? null });
    pending.delete(d.id);
  } else if (d.type === 'RESULT') {
    const slug = currentSlug();
    if (slug) saveLastResult(slug, d.result as RunResult).catch(() => {});
  }
});

function getCode(): Promise<{ code: string | null; lang: string | null }> {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    pending.set(id, resolve);
    window.postMessage({ source: SRC_CS, type: 'GET_CODE', id }, location.origin);
    setTimeout(() => {
      if (pending.delete(id)) resolve({ code: null, lang: null });
    }, 1500);
  });
}

// ---------- soru metni ----------
const qCache = new Map<string, QuestionInfo>();

/** Açıklama sekmesi sonradan kapansa da metin elde kalsın diye ilk okumayı saklar. */
function getQuestion(slug: string): QuestionInfo | null {
  const q = qCache.get(slug) ?? readQuestion(document, slug);
  if (q) qCache.set(slug, q);
  return q;
}

async function buildContext(): Promise<PageContext | null> {
  const slug = currentSlug();
  if (!slug) return null;
  const question = getQuestion(slug);
  const [code, lastResult] = await Promise.all([getCode(), getLastResult(slug)]);
  return { slug, question, code: code.code, lang: code.lang, lastResult };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'GET_CONTEXT') {
    buildContext().then(sendResponse, () => sendResponse(null));
    return true;
  }
  return false;
});
