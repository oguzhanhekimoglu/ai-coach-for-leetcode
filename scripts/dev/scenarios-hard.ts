// Zor soru + C++: npm run scenarios -- hard
import { emptyConversation } from '../../src/shared/storage';
import type { PageContext, RunResult } from '../../src/shared/types';
import { makePlan, turn } from './harness';

const question = {
  id: '42',
  title: 'Trapping Rain Water',
  difficulty: 'Hard',
  content: `Input: a list height of non-negative integers; each entry is the height of a wall of width 1, standing side by side. After rain, water stays between walls. Return the total amount of water held.
Sample: height = [3,0,2,0,4] gives 7
Limits: 1 to 2*10^4 walls, heights from 0 to 10^5.`,
};
const wrap = (body: string) =>
  `class Solution {\npublic:\n    int trap(vector<int>& height) {\n${body}\n    }\n};`;
const STARTER = wrap('        ');
// Hata: sağ maksimum yerine sadece sağ komşuya bakıyor
const BUGGY = wrap(`        int n = height.size(), total = 0, leftMax = 0;
        for (int i = 0; i + 1 < n; i++) {
            leftMax = max(leftMax, height[i]);
            int level = min(leftMax, height[i + 1]);
            if (level > height[i]) total += level - height[i];
        }
        return total;`);

const ctx = (code: string, lastResult: RunResult | null = null): PageContext => ({
  slug: 'trapping-rain-water',
  question,
  code,
  lang: 'cpp',
  lastResult,
});

await makePlan(ctx(STARTER));

let conv = emptyConversation();
await turn('H1a boş kod', ctx(STARTER), conv, 'hint', 'intermediate');
await turn('H1b boş kod', ctx(STARTER), conv, 'hint', 'intermediate');

conv = emptyConversation();
const wa: RunResult = {
  kind: 'run',
  status: 'Wrong Answer',
  input: '[3,0,2,0,4]',
  output: '5',
  expected: '7',
  ts: Date.now(),
};
await turn('H2a bug', ctx(BUGGY, wa), conv, 'hint', 'intermediate');
await turn('H2b bug', ctx(BUGGY, wa), conv, 'hint', 'intermediate');

conv = emptyConversation();
await turn('H3 birlikte yazma', ctx(STARTER), conv, 'build_start', 'beginner');
await turn('H4 adım yazılmadı (ilerlememeli)', ctx(STARTER), conv, 'build_check', 'beginner');
