import { afterEach, describe, expect, it, vi } from 'vitest';
import { bodyRange, cutSteps, splitSteps } from '../src/background/steps';
import { DEFAULT_SETTINGS } from '../src/shared/types';

const PY_SOLUTION = `class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        seen = {}
        for i, x in enumerate(nums):
            need = target - x
            if need in seen:
                return [seen[need], i]
            seen[x] = i
        return []`;

const CPP_SOLUTION = `class Solution {
public:
    int trap(vector<int>& height) {
        int left = 0, right = height.size() - 1;
        int leftMax = 0, rightMax = 0, water = 0;
        while (left < right) {
            if (height[left] < height[right]) {
                leftMax = max(leftMax, height[left]);
                water += leftMax - height[left];
                left++;
            } else {
                rightMax = max(rightMax, height[right]);
                water += rightMax - height[right];
                right--;
            }
        }
        return water;
    }
};`;

const nonBlank = (code: string) => code.split('\n').filter((l) => l.trim().length > 0);

function dedentedBodyLines(solution: string): string[] {
  const range = bodyRange(solution);
  if (!range) return [];
  const slice = solution.split('\n').slice(range.start, range.end + 1);
  const indents = slice.filter((l) => l.trim()).map((l) => l.match(/^[ \t]*/)?.[0].length ?? 0);
  const minIndent = Math.min(...indents);
  return slice.filter((l) => l.trim()).map((l) => l.slice(minIndent));
}

/** Deterministik sözde rastgele sayı üreteci (LCG) */
function makeRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function ndjson(content: string): Response {
  return new Response(`${JSON.stringify({ message: { content }, done: true })}\n`);
}

afterEach(() => vi.unstubAllGlobals());

describe('bodyRange', () => {
  it('finds the body of a Python class solution', () => {
    const range = bodyRange(PY_SOLUTION);
    expect(range).toEqual({ start: 2, end: 8 });
    const lines = PY_SOLUTION.split('\n');
    expect(lines[range!.start].trim()).toBe('seen = {}');
    expect(lines[range!.end].trim()).toBe('return []');
  });

  it('excludes class Solution, public:, method header, trailing } and }; in C++', () => {
    const range = bodyRange(CPP_SOLUTION);
    expect(range).toEqual({ start: 3, end: 16 });
    const lines = CPP_SOLUTION.split('\n');
    expect(lines[range!.start].trim()).toBe('int left = 0, right = height.size() - 1;');
    expect(lines[range!.end].trim()).toBe('return water;');
  });

  it('skips leading comments, blank lines, and #include/using headers', () => {
    const code = `#include <vector>
using namespace std;

// İki işaretçi çözümü
class Solution {
public:
    /* O(n) zaman */
    int solve(vector<int>& a) {
        // başlangıç
        int ans = 0;
        return ans;
    }
};`;
    const range = bodyRange(code);
    expect(range).toEqual({ start: 9, end: 10 });
  });

  it('counts each tab as one indentation character', () => {
    const code = 'class Solution:\n\tdef f(self, a):\n\t\tx = 1\n\t\treturn x\n';
    expect(bodyRange(code)).toEqual({ start: 2, end: 3 });
  });

  it('handles zero-indented and one-line-body solutions', () => {
    expect(bodyRange('seen = {}\nreturn []\n')).toEqual({ start: 0, end: 1 });
    expect(bodyRange('return 42')).toEqual({ start: 0, end: 0 });
    expect(bodyRange('class Solution:\n    def f(self, x):\n        return x + 1')).toEqual({
      start: 2,
      end: 2,
    });
  });

  it('returns null for empty or signature-only code', () => {
    expect(bodyRange('')).toBeNull();
    expect(bodyRange('   \n  ')).toBeNull();
    expect(bodyRange('class Solution:\n    def f(self):\n        ')).toBeNull();
  });
});

describe('cutSteps', () => {
  it('cuts a Python solution into exact dedented steps including the final return', () => {
    const steps = cutSteps(PY_SOLUTION, [
      { goal: 'Sözlük oluştur', end_line: 3 },
      { goal: 'Döngü ve kontrol', end_line: 8 },
      { goal: 'Varsayılan dönüş', end_line: 9 },
    ]);
    expect(steps).toHaveLength(3);
    expect(steps[0]).toEqual({ goal: 'Sözlük oluştur', code: 'seen = {}' });
    expect(steps[1].code).toBe(
      'for i, x in enumerate(nums):\n    need = target - x\n    if need in seen:\n        return [seen[need], i]\n    seen[x] = i',
    );
    expect(steps[2]).toEqual({ goal: 'Varsayılan dönüş', code: 'return []' });
  });

  it('cuts a C++ solution cleanly without trailing } or };', () => {
    const steps = cutSteps(CPP_SOLUTION, [
      { goal: 'İşaretçileri başlat', end_line: 5 },
      { goal: 'Ana döngü', end_line: 16 },
      { goal: 'Sonucu döndür', end_line: 17 },
    ]);
    expect(steps).toHaveLength(3);
    expect(steps[0].code).toBe(
      'int left = 0, right = height.size() - 1;\nint leftMax = 0, rightMax = 0, water = 0;',
    );
    expect(steps[2]).toEqual({ goal: 'Sonucu döndür', code: 'return water;' });
    const joined = steps.flatMap((s) => nonBlank(s.code));
    expect(joined).toEqual(dedentedBodyLines(CPP_SOLUTION));
  });

  it('sorts out-of-order cuts, drops duplicates and out-of-range cuts, and extends the last step', () => {
    const steps = cutSteps(PY_SOLUTION, [
      { goal: 'dışarıda küçük', end_line: 1 },
      { goal: 'ikinci', end_line: 7 },
      { goal: 'ilk', end_line: 3 },
      { goal: 'tekrar', end_line: 3 },
      { goal: 'dışarıda büyük', end_line: 99 },
    ]);
    // Son adım eklenmez, body sonuna (9. satıra) uzatılır.
    expect(steps).toHaveLength(2);
    expect(steps[0]).toEqual({ goal: 'ilk', code: 'seen = {}' });
    expect(steps[1].goal).toBe('ikinci');
    expect(steps[1].code.endsWith('return []')).toBe(true);
    expect(steps.flatMap((s) => nonBlank(s.code))).toEqual(dedentedBodyLines(PY_SOLUTION));
  });

  it('falls back to a single step with goal "Çözümü yaz" on empty or all-out-of-range cuts', () => {
    for (const cuts of [[], [{ goal: 'x', end_line: 0 }], [{ goal: 'y', end_line: 50 }]]) {
      const steps = cutSteps(PY_SOLUTION, cuts);
      expect(steps).toHaveLength(1);
      expect(steps[0].goal).toBe('Çözümü yaz');
      expect(nonBlank(steps[0].code)).toEqual(dedentedBodyLines(PY_SOLUTION));
    }
  });

  it('merges a bracket-only step into the previous step', () => {
    const cpp = `class Solution {
public:
    int sum(vector<int>& nums) {
        int s = 0;
        for (int x : nums) {
            s += x;
        }
        return s;
    }
};`;
    // Satır 7 sadece "}" içerir; önceki adıma birleşmeli.
    const steps = cutSteps(cpp, [
      { goal: 'Toplamı başlat', end_line: 4 },
      { goal: 'Döngüde topla', end_line: 6 },
      { goal: 'Bloğu kapat', end_line: 7 },
      { goal: 'Döndür', end_line: 8 },
    ]);
    expect(steps).toHaveLength(3);
    expect(steps[1]).toEqual({
      goal: 'Döngüde topla',
      code: 'for (int x : nums) {\n    s += x;\n}',
    });
    expect(steps[2]).toEqual({ goal: 'Döndür', code: 'return s;' });
    expect(steps.flatMap((s) => nonBlank(s.code))).toEqual(dedentedBodyLines(cpp));
  });

  it('trims trailing blank lines while keeping indentation intact', () => {
    const py = `class Solution:
    def f(self, nums):
        seen = {}

        for x in nums:
            seen[x] = 1

        return seen`;
    const steps = cutSteps(py, [
      { goal: 'Başlat', end_line: 4 },
      { goal: 'Doldur', end_line: 7 },
      { goal: 'Döndür', end_line: 8 },
    ]);
    expect(steps[0].code).toBe('seen = {}');
    expect(steps[1].code).toBe('for x in nums:\n    seen[x] = 1');
    expect(steps[2].code).toBe('return seen');
  });

  it('preserves the join property and final return across many pseudo-random cut lists', () => {
    const rng = makeRng(20261224);
    for (const [solution, expectedFinal] of [
      [PY_SOLUTION, 'return []'],
      [CPP_SOLUTION, 'return water;'],
    ] as const) {
      const expected = dedentedBodyLines(solution);
      const totalLines = solution.split('\n').length;
      for (let trial = 0; trial < 60; trial++) {
        const count = Math.floor(rng() * 12);
        const cuts = Array.from({ length: count }, (_, idx) => ({
          goal: `Adım ${idx}`,
          end_line: Math.floor(rng() * (totalLines + 6)) - 2,
        }));
        const steps = cutSteps(solution, cuts);
        expect(steps.length).toBeGreaterThan(0);
        const joined = steps.flatMap((s) => nonBlank(s.code));
        expect(joined).toEqual(expected);
        expect(steps.at(-1)!.code).toContain(expectedFinal);
      }
    }
  });
});

describe('splitSteps', () => {
  const signal = new AbortController().signal;

  it('sends numbered lines and body bounds with temperature 0 and numPredict 900', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      ndjson(
        JSON.stringify({
          steps: [
            { goal: 'Sözlük oluştur', end_line: 3 },
            { goal: 'Döngüyü yaz', end_line: 8 },
            { goal: 'Boş liste döndür', end_line: 9 },
          ],
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const steps = await splitSteps(PY_SOLUTION, 'python', DEFAULT_SETTINGS, 'm', signal);
    expect(steps).toHaveLength(3);
    expect(steps.flatMap((s) => nonBlank(s.code))).toEqual(dedentedBodyLines(PY_SOLUTION));

    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body.options.temperature).toBe(0);
    expect(body.options.num_predict).toBe(900);
    expect(body.format.properties.steps).toBeDefined();
    expect(body.messages[1].content).toContain('3 to 9');
    expect(body.messages[1].content).toContain('  3|         seen = {}');
  });

  it('falls back to cutting every 3 lines when JSON cannot be parsed', async () => {
    const fetchMock = vi.fn(async () => ndjson('not-valid-json{'));
    vi.stubGlobal('fetch', fetchMock);

    const steps = await splitSteps(CPP_SOLUTION, 'cpp', DEFAULT_SETTINGS, 'm', signal);
    expect(steps.length).toBeGreaterThan(1);
    expect(steps.every((s) => s.goal === 'Sıradaki satırları ekle')).toBe(true);
    expect(steps.flatMap((s) => nonBlank(s.code))).toEqual(dedentedBodyLines(CPP_SOLUTION));
    expect(steps.at(-1)!.code).toContain('return water;');
  });

  it('propagates abort errors instead of falling back', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(async () => {
      controller.abort();
      throw new DOMException('Aborted', 'AbortError');
    });
    vi.stubGlobal('fetch', fetchMock);

    const run = splitSteps(PY_SOLUTION, 'python', DEFAULT_SETTINGS, 'm', controller.signal);
    await expect(run).rejects.toThrow('Durduruldu');
  });
});
