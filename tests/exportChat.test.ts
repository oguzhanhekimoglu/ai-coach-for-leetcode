import { describe, expect, it } from 'vitest';
import { conversationToMarkdown } from '../src/shared/exportChat';
import { emptyConversation } from '../src/shared/storage';
import type { Conversation } from '../src/shared/types';

describe('conversationToMarkdown', () => {
  it('renders title, LeetCode link, both roles, and stopped marker', () => {
    const conv: Conversation = {
      ...emptyConversation(),
      updatedAt: Date.UTC(2026, 0, 15),
      messages: [
        { role: 'user', content: 'Karmaşıklığım O(n^2), nasıl hızlandırırım?', level: 0, ts: 1 },
        {
          role: 'assistant',
          content: 'Aradığın tamamlayıcı değeri bir sözlükte tutmayı dene.',
          level: 1,
          track: 'optimize',
          ts: 2,
          stopped: true,
        },
      ],
    };

    const md = conversationToMarkdown('1. Two Sum', 'two-sum', conv);

    expect(md).toContain('# 1. Two Sum\n');
    expect(md).toContain('- Soru: https://leetcode.com/problems/two-sum/');
    expect(md).toContain('## Sen\n\nKarmaşıklığım O(n^2), nasıl hızlandırırım?');
    expect(md).toContain(
      '## Koç\n\nAradığın tamamlayıcı değeri bir sözlükte tutmayı dene.\n\n*(durduruldu)*',
    );
  });

  it('falls back to slug when title is blank', () => {
    const md = conversationToMarkdown('   ', 'valid-parentheses', emptyConversation());

    expect(md).toContain('# valid-parentheses\n');
    expect(md).toContain('- Soru: https://leetcode.com/problems/valid-parentheses/');
  });

  it('preserves fenced code blocks inside messages', () => {
    const fencedReply = [
      'Döngü içinde şu yapıyı dene:',
      '',
      '```python',
      'seen = {}',
      'for i, x in enumerate(nums):',
      '    seen[x] = i',
      '```',
      '',
      'Şimdi tamamlayıcı kontrolünü nereye koyarsın?',
    ].join('\n');

    const conv: Conversation = {
      ...emptyConversation(),
      messages: [
        { role: 'user', content: 'İpucu verir misin?', level: 0, ts: 1 },
        { role: 'assistant', content: fencedReply, level: 2, ts: 2 },
      ],
    };

    const md = conversationToMarkdown('1. Two Sum', 'two-sum', conv);

    expect(md).toContain(`## Koç\n\n${fencedReply}`);
    expect(md).toContain('```python\nseen = {}\nfor i, x in enumerate(nums):\n    seen[x] = i\n```');
  });
});
