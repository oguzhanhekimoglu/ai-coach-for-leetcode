import { describe, expect, it } from 'vitest';
import { hideReason, solutionOverlap } from '../src/shared/codeGuard';
import { normalizeConversation } from '../src/shared/storage';
import { cleanAnswer } from '../src/shared/tags';
import { isContestUrl, slugFromUrl } from '../src/shared/url';

describe('contest lock', () => {
  it.each([
    'https://leetcode.com/contest/',
    'https://leetcode.com/contest/weekly-contest-400/problems/some-problem/',
    'https://leetcode.com/problems/some-problem/?envType=contest',
  ])('locks %s', (url) => {
    expect(isContestUrl(url)).toBe(true);
    expect(slugFromUrl(url)).toBeNull();
  });

  it('allows ordinary problem pages', () => {
    expect(isContestUrl('https://leetcode.com/problems/container-with-most-water/')).toBe(false);
    expect(slugFromUrl('https://leetcode.com/problems/two-sum/description/?envType=daily-question')).toBe(
      'two-sum',
    );
  });

  it('ignores other sites and invalid urls', () => {
    expect(slugFromUrl('https://example.com/problems/two-sum/')).toBeNull();
    expect(slugFromUrl(undefined)).toBeNull();
    expect(isContestUrl('not a url')).toBe(false);
  });
});

describe('cleanAnswer', () => {
  it('removes leaked labels and LaTeX, keeps text', () => {
    expect(cleanAnswer('**DURUM:** hata\nMetin')).toBe('Metin');
    expect(cleanAnswer('Süre $O(n^2)$ olur')).toBe('Süre O(n^2) olur');
    expect(cleanAnswer('uzunluk $n$ olsun')).toBe('uzunluk n olsun');
    expect(cleanAnswer('Fiyat $5 ve $6')).toBe('Fiyat $5 ve $6');
  });
});

describe('code guard', () => {
  const solution =
    'seen = {}\nfor i, x in enumerate(nums):\n    if target - x in seen:\n        return [seen[target - x], i]\n    seen[x] = i';
  const base = { level: 0, build: false, skill: 'intermediate' as const, solution };

  it('hides the solution below the solution level', () => {
    expect(solutionOverlap(solution, solution)).toBe(1);
    expect(hideReason(solution, base)).not.toBeNull();
    expect(hideReason(solution, { ...base, level: 4 })).toBeNull();
  });

  it('shows short unrelated snippets and hides long ones', () => {
    expect(hideReason('ages = {"ali": 20}\nprint("ali" in ages)', base)).toBeNull();
    expect(hideReason(Array(30).fill('print("satir")').join('\n'), base)).not.toBeNull();
  });
});

describe('conversation migration', () => {
  it('reads v1 records', () => {
    const c = normalizeConversation({ messages: [], hintLevel: 4 });
    expect(c.levels.approach).toBe(3);
    expect(c.solutionShown).toBe(true);
  });
  it('defaults to an empty conversation', () => {
    expect(normalizeConversation(undefined).levels).toEqual({ approach: -1, debug: -1, optimize: -1 });
  });
});
