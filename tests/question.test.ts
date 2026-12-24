// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { readQuestion } from '../src/content/question';

const page = (slug: string) => `<main>
  <a href="/problems/${slug}/">7. Sample Pair</a><div class="text-difficulty-easy">Easy</div>
  <div data-track-load="description_content"><p>Use <code>n</code> up to 10<sup>4</sup>.</p><ul><li>one</li></ul></div>
</main>`;

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('readQuestion', () => {
  it('reads the visible description', () => {
    document.body.innerHTML = page('sample-pair');
    const q = readQuestion(document, 'sample-pair')!;
    expect(q).toMatchObject({ id: '7', title: 'Sample Pair', difficulty: 'Easy' });
    expect(q.content).toContain('Use `n` up to 10^4.');
    expect(q.content).toContain('- one');
  });

  it('does not return the previous problem during navigation', () => {
    document.body.innerHTML = page('sample-pair');
    expect(readQuestion(document, 'other')).toBeNull();
    expect(readQuestion(document, 'sample')).toBeNull();
  });

  it('falls back to data embedded in the page', () => {
    const question = {
      titleSlug: 'x',
      questionFrontendId: '9',
      title: 'X',
      difficulty: 'Hard',
      content: '<p>Hi</p>',
    };
    const el = document.createElement('div');
    el.id = '__NEXT_DATA__';
    el.textContent = JSON.stringify({
      props: { pageProps: { dehydratedState: { queries: [{ state: { data: { question } } }] } } },
    });
    document.body.append(el);
    expect(readQuestion(document, 'x')).toMatchObject({ id: '9', content: 'Hi' });
    expect(readQuestion(document, 'y')).toBeNull();
  });
});
