import type { Conversation } from './types';

/** Sohbeti gizli planı dahil etmeden okunabilir Türkçe Markdown'a çevirir. */
export function conversationToMarkdown(title: string, slug: string, conv: Conversation): string {
  const heading = title.trim() || slug;
  const date = new Date(conv.updatedAt).toLocaleDateString('tr-TR');
  const parts = [`# ${heading}`, `- Soru: https://leetcode.com/problems/${slug}/\n- Tarih: ${date}`];
  for (const m of conv.messages) {
    const who = m.role === 'user' ? '## Sen' : '## Koç';
    const body = m.stopped ? `${m.content}\n\n*(durduruldu)*` : m.content;
    parts.push(`${who}\n\n${body}`);
  }
  return `${parts.join('\n\n')}\n`;
}
