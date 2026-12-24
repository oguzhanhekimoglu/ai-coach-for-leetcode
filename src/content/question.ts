/** Soru metnini açık sayfadan okur. LeetCode'a hiçbir ek istek atmaz. */
import type { QuestionInfo } from '../shared/types';

export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const el of doc.querySelectorAll('sup')) el.replaceWith(`^${el.textContent}`);
  for (const el of doc.querySelectorAll('br')) el.replaceWith('\n');
  for (const el of doc.querySelectorAll('li')) {
    el.prepend('- ');
    el.append('\n');
  }
  for (const el of doc.querySelectorAll('p, pre, div, ul, ol')) el.append('\n');
  for (const el of doc.querySelectorAll('code')) {
    if (el.parentElement?.tagName !== 'PRE') el.replaceWith(`\`${el.textContent}\``);
  }
  return (doc.body.textContent ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Ekrandaki açıklama paneli. Başlık bağlantısı slug ile eşleşmezse (sayfa geçişi) okunmaz. */
function fromDom(doc: Document, slug: string): QuestionInfo | null {
  const desc = doc.querySelector('[data-track-load="description_content"]');
  const content = desc ? htmlToText(desc.innerHTML) : '';
  if (!desc || !content) return null;
  for (let box = desc.parentElement; box; box = box.parentElement) {
    const links = Array.from(box.querySelectorAll<HTMLAnchorElement>('a[href^="/problems/"]')).filter((a) =>
      /^\d+\.\s/.test(a.textContent?.trim() ?? ''),
    );
    if (!links.length) continue;
    const link = links.find((a) => a.getAttribute('href')!.split(/[/?#]/)[2] === slug);
    if (!link) return null;
    const [, id, title] = link.textContent!.trim().match(/^(\d+)\.\s+(.*)$/s)!;
    const difficulty = box.querySelector('[class*="text-difficulty"]')?.textContent?.trim() ?? '';
    return { id, title, difficulty, content };
  }
  return null;
}

/** Açıklama sekmesi kapalıysa: sayfanın ilk yüklemede kendi içinde getirdiği veri. */
function fromPageData(doc: Document, slug: string): QuestionInfo | null {
  try {
    const data = JSON.parse(doc.getElementById('__NEXT_DATA__')?.textContent ?? 'null');
    for (const q of data?.props?.pageProps?.dehydratedState?.queries ?? []) {
      const x = q?.state?.data?.question;
      if (x?.titleSlug === slug && x.content) {
        return {
          id: String(x.questionFrontendId ?? ''),
          title: x.title ?? slug,
          difficulty: x.difficulty ?? '',
          content: htmlToText(x.content),
        };
      }
    }
  } catch {
    /* veri biçimi değişmiş */
  }
  return null;
}

export const readQuestion = (doc: Document, slug: string): QuestionInfo | null =>
  fromDom(doc, slug) ?? fromPageData(doc, slug);
