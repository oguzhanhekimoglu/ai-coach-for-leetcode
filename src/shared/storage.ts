import { type Conversation, DEFAULT_SETTINGS, type Plan, type RunResult, type Settings } from './types';

const SETTINGS_KEY = 'settings';
export const chatKey = (slug: string) => `chat:${slug}`;
export const resultKey = (slug: string) => `result:${slug}`;
export const planKey = (slug: string) => `plan:${slug}`;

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
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalizeConversation(raw: any): Conversation {
  const c = emptyConversation();
  if (!raw) return c;
  const levels = { ...c.levels, ...(raw.levels ?? {}) };
  if (raw.levels == null && typeof raw.hintLevel === 'number') levels.approach = Math.min(raw.hintLevel, 3);
  return {
    messages: raw.messages ?? [],
    track: raw.track ?? 'approach',
    levels,
    build: raw.build ?? null,
    solutionShown: raw.solutionShown ?? raw.hintLevel === 4,
    updatedAt: raw.updatedAt ?? Date.now(),
  };
}

export async function getConversation(slug: string): Promise<Conversation> {
  const r = await chrome.storage.local.get(chatKey(slug));
  return normalizeConversation(r[chatKey(slug)]);
}

export async function saveConversation(slug: string, c: Conversation): Promise<void> {
  c.updatedAt = Date.now();
  await chrome.storage.local.set({ [chatKey(slug)]: c });
}

/** Sohbeti, ipucu seviyelerini ve soru analizini siler. */
export async function clearConversation(slug: string): Promise<void> {
  await chrome.storage.local.remove([chatKey(slug), planKey(slug)]);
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
