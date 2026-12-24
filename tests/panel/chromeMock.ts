import { vi } from 'vitest';
import type { ChatEnvelope, ChatRequest, HealthResult, PageContext } from '../../src/shared/types';
import { slugFromUrl } from '../../src/shared/url';

export interface MockTab {
  id: number;
  url: string;
}

export interface ChromeMockOptions {
  tab?: MockTab;
  health?: HealthResult;
  storage?: Record<string, unknown>;
  contexts?: Record<number, PageContext | null>;
  version?: string;
}

function createEvent<Args extends unknown[]>() {
  const listeners = new Set<(...args: Args) => void>();
  return {
    addListener: vi.fn((fn: (...args: Args) => void) => {
      listeners.add(fn);
    }),
    removeListener: vi.fn((fn: (...args: Args) => void) => {
      listeners.delete(fn);
    }),
    emit: (...args: Args) => {
      // Dinleyici içinde removeListener çağrılırsa döngü bozulmasın.
      for (const fn of [...listeners]) fn(...args);
    },
  };
}

function defaultContextFor(url: string): PageContext | null {
  const slug = slugFromUrl(url);
  if (!slug) return null;
  const title = slug
    .split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
  return {
    slug,
    question: { id: '1', title, difficulty: 'Easy', content: 'Örnek soru metni' },
    code: 'def solve():\n    pass',
    lang: 'python3',
    lastResult: null,
  };
}

function createFakePort(name: string) {
  const onMessage = createEvent<[ChatEnvelope]>();
  const onDisconnect = createEvent<[]>();
  const sent: ChatRequest[] = [];
  let isDisconnected = false;

  const postMessage = vi.fn((msg: ChatRequest) => {
    if (isDisconnected) return;
    sent.push(structuredClone(msg));
  });

  const disconnect = vi.fn(() => {
    if (isDisconnected) return;
    isDisconnected = true;
    onDisconnect.emit();
  });

  const emit = (event: ChatEnvelope) => {
    if (isDisconnected) return;
    onMessage.emit(event);
  };

  return {
    name,
    sent,
    postMessage,
    disconnect,
    onMessage: { addListener: onMessage.addListener, removeListener: onMessage.removeListener },
    onDisconnect: { addListener: onDisconnect.addListener, removeListener: onDisconnect.removeListener },
    emit,
    get disconnected() {
      return isDisconnected;
    },
  };
}

export type FakePort = ReturnType<typeof createFakePort>;

export function createChromeMock(opts: ChromeMockOptions = {}) {
  const storageData = new Map<string, unknown>(
    Object.entries(opts.storage ?? {}).map(([k, v]) => [k, structuredClone(v)]),
  );
  const storageOnChanged = createEvent<[Record<string, chrome.storage.StorageChange>, string]>();

  const storageLocal = {
    get: vi.fn(async (keys?: string | string[] | Record<string, unknown> | null) => {
      const out: Record<string, unknown> = {};
      if (keys == null) {
        for (const [k, v] of storageData) out[k] = structuredClone(v);
        return out;
      }
      if (typeof keys === 'string') {
        if (storageData.has(keys)) out[keys] = structuredClone(storageData.get(keys));
        return out;
      }
      if (Array.isArray(keys)) {
        for (const k of keys) {
          if (storageData.has(k)) out[k] = structuredClone(storageData.get(k));
        }
        return out;
      }
      for (const [k, def] of Object.entries(keys)) {
        out[k] = storageData.has(k) ? structuredClone(storageData.get(k)) : def;
      }
      return out;
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const [k, v] of Object.entries(items)) {
        const had = storageData.has(k);
        const oldValue = had ? structuredClone(storageData.get(k)) : undefined;
        const newValue = structuredClone(v);
        storageData.set(k, newValue);
        changes[k] = had
          ? { oldValue, newValue: structuredClone(newValue) }
          : { newValue: structuredClone(newValue) };
      }
      if (Object.keys(changes).length > 0) storageOnChanged.emit(changes, 'local');
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const k of list) {
        if (!storageData.has(k)) continue;
        const oldValue = structuredClone(storageData.get(k));
        storageData.delete(k);
        changes[k] = { oldValue };
      }
      if (Object.keys(changes).length > 0) storageOnChanged.emit(changes, 'local');
    }),
  };

  let activeTab: MockTab = opts.tab ?? { id: 1, url: 'https://leetcode.com/problems/two-sum/' };
  const contexts = new Map<number, PageContext | null>(
    Object.entries(opts.contexts ?? {}).map(([id, ctx]) => [Number(id), ctx]),
  );
  const tabsOnActivated = createEvent<[{ tabId: number; windowId: number }]>();
  const tabsOnUpdated = createEvent<[number, { url?: string; status?: string }, MockTab]>();

  const tabs = {
    query: vi.fn(async () => [{ ...activeTab }]),
    sendMessage: vi.fn(async (tabId: number, msg: unknown) => {
      if ((msg as { type?: string } | undefined)?.type !== 'GET_CONTEXT') return undefined;
      if (contexts.has(tabId)) return contexts.get(tabId) ?? null;
      if (tabId === activeTab.id) return defaultContextFor(activeTab.url);
      return null;
    }),
    onActivated: {
      addListener: tabsOnActivated.addListener,
      removeListener: tabsOnActivated.removeListener,
    },
    onUpdated: {
      addListener: tabsOnUpdated.addListener,
      removeListener: tabsOnUpdated.removeListener,
    },
  };

  let health: HealthResult = opts.health ?? {
    ok: true,
    models: ['gemma4:12b'],
    activeModel: 'gemma4:12b',
  };
  const ports: FakePort[] = [];

  const runtime = {
    sendMessage: vi.fn(async (msg: unknown) => {
      if ((msg as { type?: string } | undefined)?.type === 'HEALTH') {
        return structuredClone(health);
      }
      return undefined;
    }),
    getManifest: vi.fn(() => ({ version: opts.version ?? '0.1.0' })),
    connect: vi.fn((info?: { name?: string }) => {
      const p = createFakePort(info?.name ?? 'chat');
      ports.push(p);
      return p;
    }),
  };

  const chromeObj = {
    storage: {
      local: storageLocal,
      onChanged: {
        addListener: storageOnChanged.addListener,
        removeListener: storageOnChanged.removeListener,
      },
    },
    tabs,
    runtime,
  };

  return {
    chrome: chromeObj,
    storageData,
    ports,
    get port(): FakePort {
      const last = ports[ports.length - 1];
      if (!last) throw new Error('Henüz port bağlantısı açılmadı.');
      return last;
    },
    setActiveTab(tab: MockTab) {
      activeTab = { ...tab };
      tabsOnActivated.emit({ tabId: activeTab.id, windowId: 1 });
    },
    updateTabUrl(url: string, tabId = activeTab.id) {
      if (tabId === activeTab.id) activeTab = { ...activeTab, url };
      tabsOnUpdated.emit(tabId, { url, status: 'complete' }, { id: tabId, url });
    },
    setContext(tabId: number, ctx: PageContext | null) {
      contexts.set(tabId, ctx);
    },
    setHealth(next: HealthResult) {
      health = next;
    },
  };
}

export type ChromeMock = ReturnType<typeof createChromeMock>;

export function installChromeMock(opts: ChromeMockOptions = {}): ChromeMock {
  const mock = createChromeMock(opts);
  vi.stubGlobal('chrome', mock.chrome);
  return mock;
}
