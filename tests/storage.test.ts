import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  chatKey,
  clearAllHistory,
  clearConversation,
  conversationExists,
  emptyConversation,
  getConversation,
  getPlan,
  getSettings,
  listConversations,
  planKey,
  pruneHistory,
  resultKey,
  saveConversation,
  saveLastResult,
  savePlan,
  saveSettings,
} from '../src/shared/storage';
import { DEFAULT_SETTINGS, type Plan } from '../src/shared/types';

function createChromeStorageMock() {
  const data = new Map<string, unknown>();
  const get = vi.fn(async (keys?: string | string[] | Record<string, unknown> | null) => {
    const out: Record<string, unknown> = {};
    if (keys == null) {
      for (const [k, v] of data) out[k] = structuredClone(v);
      return out;
    }
    if (typeof keys === 'string') {
      if (data.has(keys)) out[keys] = structuredClone(data.get(keys));
      return out;
    }
    if (Array.isArray(keys)) {
      for (const k of keys) {
        if (data.has(k)) out[k] = structuredClone(data.get(k));
      }
      return out;
    }
    for (const [k, def] of Object.entries(keys)) {
      out[k] = data.has(k) ? structuredClone(data.get(k)) : def;
    }
    return out;
  });
  const set = vi.fn(async (items: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(items)) data.set(k, structuredClone(v));
  });
  const remove = vi.fn(async (keys: string | string[]) => {
    for (const k of Array.isArray(keys) ? keys : [keys]) data.delete(k);
  });
  return { data, local: { get, set, remove } };
}

const samplePlan: Plan = {
  lang: 'python',
  approach_name: 'hash map',
  key_insight: 'complement',
  naive_approach: 'nested loops',
  time_complexity: 'O(n)',
  space_complexity: 'O(n)',
  pitfalls: [],
  steps: [{ goal: 'init', code: 'seen = {}' }],
  solution_code: 'return []',
  model: 'gemma4:12b',
  createdAt: 1,
};

let storageMock: ReturnType<typeof createChromeStorageMock>;

beforeEach(() => {
  storageMock = createChromeStorageMock();
  vi.stubGlobal('chrome', { storage: { local: storageMock.local } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('conversationExists', () => {
  it('tracks creation and deletion of a conversation', async () => {
    expect(await conversationExists('two-sum')).toBe(false);
    await saveConversation('two-sum', emptyConversation());
    expect(await conversationExists('two-sum')).toBe(true);
    await clearConversation('two-sum');
    expect(await conversationExists('two-sum')).toBe(false);
  });
});

describe('listConversations', () => {
  it('lists only chat records sorted newest first with message counts', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, model: 'gemma4:12b' });
    await savePlan('a', samplePlan);
    await saveLastResult('a', { kind: 'run', status: 'Accepted', ts: 1 });

    const c1 = emptyConversation();
    c1.messages.push({ role: 'user', content: 'hi', level: 0, ts: 1 });
    c1.updatedAt = 100;
    const c2 = emptyConversation();
    c2.messages.push(
      { role: 'user', content: 'q', level: 0, ts: 2 },
      { role: 'assistant', content: 'a', level: 0, ts: 3 },
    );
    c2.updatedAt = 300;
    const c3 = emptyConversation();
    c3.updatedAt = 200;

    storageMock.data.set(chatKey('old'), c1);
    storageMock.data.set(chatKey('newest'), c2);
    storageMock.data.set(chatKey('mid'), c3);

    expect(await listConversations()).toEqual([
      { slug: 'newest', updatedAt: 300, count: 2 },
      { slug: 'mid', updatedAt: 200, count: 0 },
      { slug: 'old', updatedAt: 100, count: 1 },
    ]);
  });
});

describe('clearAllHistory', () => {
  it('removes chat, plan, and result keys while keeping settings', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, model: 'custom-model' });
    await saveConversation('p1', emptyConversation());
    await savePlan('p1', samplePlan);
    await saveLastResult('p1', { kind: 'run', status: 'Wrong Answer', ts: 1 });
    await saveConversation('p2', emptyConversation());

    await clearAllHistory();

    expect(await listConversations()).toEqual([]);
    expect(await getPlan('p1')).toBeNull();
    expect(storageMock.data.has(resultKey('p1'))).toBe(false);
    expect((await getSettings()).model).toBe('custom-model');
  });
});

describe('pruneHistory', () => {
  it('keeps the newest max conversations and removes older chat/plan/result keys', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, model: 'keep-me' });
    for (const [slug, updatedAt] of [
      ['s1', 10],
      ['s2', 20],
      ['s3', 30],
      ['s4', 40],
    ] as const) {
      const conv = emptyConversation();
      conv.updatedAt = updatedAt;
      storageMock.data.set(chatKey(slug), conv);
      storageMock.data.set(planKey(slug), samplePlan);
      storageMock.data.set(resultKey(slug), { kind: 'run', status: 'Accepted', ts: updatedAt });
    }

    await pruneHistory(2);

    expect((await listConversations()).map((c) => c.slug)).toEqual(['s4', 's3']);
    expect(storageMock.data.has(chatKey('s1'))).toBe(false);
    expect(storageMock.data.has(planKey('s1'))).toBe(false);
    expect(storageMock.data.has(resultKey('s1'))).toBe(false);
    expect(storageMock.data.has(chatKey('s2'))).toBe(false);
    expect(storageMock.data.has(planKey('s2'))).toBe(false);
    expect(storageMock.data.has(resultKey('s2'))).toBe(false);
    expect(storageMock.data.has(planKey('s3'))).toBe(true);
    expect(storageMock.data.has(resultKey('s4'))).toBe(true);
    expect((await getSettings()).model).toBe('keep-me');
  });

  it('runs from saveConversation only on first creation and caps at 100', async () => {
    for (let i = 0; i < 100; i++) {
      const c = emptyConversation();
      c.updatedAt = 1000 + i;
      storageMock.data.set(chatKey(`old-${i}`), c);
    }
    storageMock.local.get.mockClear();

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(5000);
    const conv = emptyConversation();
    await saveConversation('brand-new', conv);

    // Yeni sohbette pruneHistory çalıştığı için get(null) bir kez çağrılır ve en eski silinir.
    expect(storageMock.local.get).toHaveBeenCalledWith(null);
    expect(storageMock.data.has(chatKey('old-0'))).toBe(false);
    expect(storageMock.data.has(chatKey('brand-new'))).toBe(true);
    expect((await listConversations()).length).toBe(100);

    // Mevcut sohbet güncellenirken pruneHistory tekrar çalışmaz.
    storageMock.local.get.mockClear();
    nowSpy.mockReturnValue(6000);
    const loaded = await getConversation('brand-new');
    loaded.messages.push({ role: 'user', content: 'test', level: 0, ts: 6000 });
    await saveConversation('brand-new', loaded);

    expect(storageMock.local.get).not.toHaveBeenCalledWith(null);
  });
});
