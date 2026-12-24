import { type Conversation, DEFAULT_SETTINGS, type Plan, type RunResult, type Settings } from './types';

const SETTINGS_KEY = 'settings';
const CHAT_PREFIX = 'chat:';
const RESULT_PREFIX = 'result:';
const PLAN_PREFIX = 'plan:';
export const chatKey = (slug: string) => `${CHAT_PREFIX}${slug}`;
export const resultKey = (slug: string) => `${RESULT_PREFIX}${slug}`;
export const planKey = (slug: string) => `${PLAN_PREFIX}${slug}`;

export async function getSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...((r[SETTINGS_KEY] as Partial<Settings> | undefined) ?? {}) };
}

export async function saveSettings(s: Settings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: s });
}

export const isSettingsChange = (changes: Record<string, unknown>) => SETTINGS_KEY in changes;

export function emptyConversation(): Conversation {
  return {
    messages: [],
    track: 'approach',
    levels: { approach: -1, debug: -1, optimize: -1 },
    build: null,
    solutionShown: false,
    updatedAt: Date.now(),
  };
}

/** Eski sürümün kayıtlarını ({hintLevel}) da okuyabilmek için. */
export function normalizeConversation(raw: unknown): Conversation {
  const c = emptyConversation();
  if (!raw || typeof raw !== 'object') return c;
  const r = raw as Partial<Conversation> & { hintLevel?: unknown };
  const levels = { ...c.levels, ...(r.levels ?? {}) };
  if (r.levels == null && typeof r.hintLevel === 'number') levels.approach = Math.min(r.hintLevel, 3);
  return {
    messages: r.messages ?? [],
    track: r.track ?? 'approach',
    levels,
    build: r.build ?? null,
    solutionShown: r.solutionShown ?? r.hintLevel === 4,
    updatedAt: r.updatedAt ?? Date.now(),
  };
}

export async function conversationExists(slug: string): Promise<boolean> {
  const key = chatKey(slug);
  const r = await chrome.storage.local.get(key);
  return r[key] != null;
}

export async function getConversation(slug: string): Promise<Conversation> {
  const r = await chrome.storage.local.get(chatKey(slug));
  return normalizeConversation(r[chatKey(slug)]);
}

export async function saveConversation(slug: string, c: Conversation): Promise<void> {
  const existed = await conversationExists(slug);
  c.updatedAt = Date.now();
  await chrome.storage.local.set({ [chatKey(slug)]: c });
  // Yeni sohbet eklendiğinde geçmiş sınırını koru; mevcut güncellemelerde tüm depoyu tarama.
  if (!existed) await pruneHistory();
}

/** Sohbeti, ipucu seviyelerini ve soru analizini siler. */
export async function clearConversation(slug: string): Promise<void> {
  await chrome.storage.local.remove([chatKey(slug), planKey(slug)]);
}

export async function listConversations(): Promise<{ slug: string; updatedAt: number; count: number }[]> {
  const all = await chrome.storage.local.get(null);
  const out: { slug: string; updatedAt: number; count: number }[] = [];
  for (const [key, val] of Object.entries(all)) {
    if (!key.startsWith(CHAT_PREFIX) || val == null) continue;
    const c = val as Partial<Conversation>;
    out.push({
      slug: key.slice(CHAT_PREFIX.length),
      updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : 0,
      count: Array.isArray(c.messages) ? c.messages.length : 0,
    });
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Ayarları koruyarak tüm sohbet, plan ve test sonucu kayıtlarını siler. */
export async function clearAllHistory(): Promise<void> {
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter(
    (k) => k.startsWith(CHAT_PREFIX) || k.startsWith(PLAN_PREFIX) || k.startsWith(RESULT_PREFIX),
  );
  if (keys.length) await chrome.storage.local.remove(keys);
}

/** En yeni max sohbeti tutar; daha eski sohbet, plan ve sonuç kayıtlarını siler. */
export async function pruneHistory(max = 100): Promise<void> {
  const convs = await listConversations();
  const limit = Math.max(0, max);
  if (convs.length <= limit) return;
  const keys = convs.slice(limit).flatMap((c) => [chatKey(c.slug), planKey(c.slug), resultKey(c.slug)]);
  if (keys.length) await chrome.storage.local.remove(keys);
}

export async function getLastResult(slug: string): Promise<RunResult | null> {
  const r = await chrome.storage.local.get(resultKey(slug));
  return (r[resultKey(slug)] as RunResult | undefined) ?? null;
}

export async function saveLastResult(slug: string, res: RunResult): Promise<void> {
  await chrome.storage.local.set({ [resultKey(slug)]: res });
}

export async function getPlan(slug: string): Promise<Plan | null> {
  const r = await chrome.storage.local.get(planKey(slug));
  return (r[planKey(slug)] as Plan | undefined) ?? null;
}

export async function savePlan(slug: string, p: Plan): Promise<void> {
  await chrome.storage.local.set({ [planKey(slug)]: p });
}
