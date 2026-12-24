// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatKey, emptyConversation, getSettings, planKey, resultKey } from '../../src/shared/storage';
import { type Conversation, DEFAULT_SETTINGS, type Plan, type Settings } from '../../src/shared/types';
import { App } from '../../src/sidepanel/App';
import { installChromeMock } from './chromeMock';

const samplePlan: Plan = {
  lang: 'python3',
  approach_name: 'hash map',
  key_insight: 'complement lookup',
  naive_approach: 'nested loops',
  time_complexity: 'O(n)',
  space_complexity: 'O(n)',
  steps: [{ goal: 'sözlük kur', code: 'seen = {}' }],
  pitfalls: [],
  solution_code: 'return []',
  model: 'gemma4:12b',
  createdAt: 1,
};

afterEach(() => {
  // Preact bekleyen effect temizliklerini sonradan çalıştırır; chrome taklidi bu yüzden kaldırılmaz,
  // her test kendi taklidini kurup öncekinin yerine geçirir.
  cleanup();
  vi.restoreAllMocks();
});

describe('App', () => {
  it('sends hint request, streams tokens, and shows stored answer once after done', async () => {
    const mock = installChromeMock();
    render(<App />);

    const hintBtn = await screen.findByRole('button', { name: /Bir ipucu daha/i });
    fireEvent.click(hintBtn);

    expect(mock.port.sent).toEqual([
      expect.objectContaining({ type: 'chat', kind: 'hint', slug: 'two-sum' }),
    ]);

    await act(async () => {
      mock.port.emit({ type: 'start', model: 'gemma4:12b', slug: 'two-sum' });
      mock.port.emit({ type: 'token', text: 'Önce bir sözlük ', slug: 'two-sum' });
      mock.port.emit({ type: 'token', text: 'kullanmayı düşün.', slug: 'two-sum' });
    });

    expect(screen.getByText('Önce bir sözlük kullanmayı düşün.')).toBeTruthy();

    const stored: Conversation = {
      ...emptyConversation(),
      messages: [
        { role: 'user', content: '💡 Bir ipucu daha', level: 0, kind: 'hint', ts: 1 },
        {
          role: 'assistant',
          content: 'Önce bir sözlük kullanmayı düşün.',
          level: 0,
          track: 'approach',
          ts: 2,
        },
      ],
      levels: { approach: 0, debug: -1, optimize: -1 },
    };

    await act(async () => {
      await mock.chrome.storage.local.set({ [chatKey('two-sum')]: stored });
      mock.port.emit({ type: 'done', slug: 'two-sum' });
    });

    await waitFor(() => {
      expect(screen.getByRole('log').getAttribute('aria-busy')).toBe('false');
    });
    expect(screen.getAllByText('Önce bir sözlük kullanmayı düşün.')).toHaveLength(1);
  });

  it('hides stream on another tab, disables sending, and restores text on switch back', async () => {
    const mock = installChromeMock();
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: /Bir ipucu daha/i }));
    await act(async () => {
      mock.port.emit({ type: 'start', model: 'gemma4:12b', slug: 'two-sum' });
      mock.port.emit({ type: 'token', text: 'Two Sum akış metni', slug: 'two-sum' });
    });
    expect(screen.getByText('Two Sum akış metni')).toBeTruthy();

    await act(async () => {
      mock.setActiveTab({ id: 2, url: 'https://leetcode.com/problems/add-two-numbers/' });
    });

    const notice = await screen.findByRole('status');
    expect(notice.textContent).toContain('Başka bir soru için cevap hazırlanıyor');
    expect(screen.queryByText('Two Sum akış metni')).toBeNull();

    const hintBtn = screen.getByRole('button', { name: /Bir ipucu daha/i }) as HTMLButtonElement;
    expect(hintBtn.disabled).toBe(true);

    const textbox = screen.getByRole('textbox', { name: /Sorunu veya takıldığın yeri yaz/i });
    fireEvent.input(textbox, { target: { value: 'Yeni soru için yardım' } });
    const sendBtn = screen.getByRole('button', { name: 'Gönder' }) as HTMLButtonElement;
    expect(sendBtn.disabled).toBe(true);

    await act(async () => {
      mock.setActiveTab({ id: 1, url: 'https://leetcode.com/problems/two-sum/' });
    });

    expect(await screen.findByText('Two Sum akış metni')).toBeTruthy();
    expect(screen.queryByText('Başka bir soru için cevap hazırlanıyor')).toBeNull();
  });

  it('shows error message and retries the same request with retry:true', async () => {
    const mock = installChromeMock();
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: /Bir ipucu daha/i }));
    await act(async () => {
      mock.port.emit({ type: 'error', message: 'Model zaman aşımına uğradı', slug: 'two-sum' });
    });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Model zaman aşımına uğradı');
    const retryBtn = await within(alert).findByRole('button', { name: 'Tekrar dene' });

    fireEvent.click(retryBtn);

    expect(mock.port.sent).toHaveLength(2);
    expect(mock.port.sent[1]).toEqual(
      expect.objectContaining({ type: 'chat', kind: 'hint', slug: 'two-sum', retry: true }),
    );
  });

  it('shows disconnect message and retry button when port disconnects while busy', async () => {
    const mock = installChromeMock();
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: /Bir ipucu daha/i }));
    await act(async () => {
      mock.port.disconnect();
    });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Arka plan bağlantısı koptu. Tekrar dene.');
    const retryBtn = await within(alert).findByRole('button', { name: 'Tekrar dene' });

    fireEvent.click(retryBtn);

    expect(mock.ports).toHaveLength(2);
    expect(mock.port.sent).toEqual([
      expect.objectContaining({ type: 'chat', kind: 'hint', slug: 'two-sum', retry: true }),
    ]);
  });

  it('clearing during a reply sends stop with discard:true before removing the chat key', async () => {
    const existing: Conversation = {
      ...emptyConversation(),
      messages: [{ role: 'user', content: 'Önceki soru', level: 0, kind: 'ask', ts: 1 }],
    };
    const mock = installChromeMock({
      storage: { [chatKey('two-sum')]: existing },
    });
    render(<App />);

    const clearBtn = await screen.findByRole('button', { name: 'Bu sorunun sohbetini ve analizini sil' });
    fireEvent.click(screen.getByRole('button', { name: /Bir ipucu daha/i }));
    await act(async () => {
      mock.port.emit({ type: 'start', model: 'gemma4:12b', slug: 'two-sum' });
      mock.port.emit({ type: 'token', text: 'Yarım kalan cevap', slug: 'two-sum' });
    });

    const confirmSpy = vi.fn(() => true);
    vi.stubGlobal('confirm', confirmSpy);
    fireEvent.click(clearBtn);

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(mock.storageData.has(chatKey('two-sum'))).toBe(false);
    });

    const stopIdx = mock.port.postMessage.mock.calls.findIndex(
      ([msg]) => msg.type === 'stop' && msg.discard === true,
    );
    expect(stopIdx).toBeGreaterThanOrEqual(0);

    const removeIdx = mock.chrome.storage.local.remove.mock.calls.findIndex(([keys]) =>
      Array.isArray(keys) ? keys.includes(chatKey('two-sum')) : keys === chatKey('two-sum'),
    );
    expect(removeIdx).toBeGreaterThanOrEqual(0);

    expect(mock.port.postMessage.mock.invocationCallOrder[stopIdx]).toBeLessThan(
      mock.chrome.storage.local.remove.mock.invocationCallOrder[removeIdx],
    );
  });

  it('requires confirmation for solution and closes on Escape without sending', async () => {
    const mock = installChromeMock();
    render(<App />);

    const unlockBtn = await screen.findByRole('button', { name: 'Tam çözümü göster' });
    fireEvent.click(unlockBtn);

    expect(screen.getByRole('region', { name: 'Tam çözüm onayı' })).toBeTruthy();
    expect(mock.ports).toHaveLength(0);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('region', { name: 'Tam çözüm onayı' })).toBeNull();
    expect(mock.ports).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Tam çözümü göster' }));
    fireEvent.click(screen.getByRole('button', { name: 'Evet, göster' }));

    expect(mock.port.sent).toEqual([
      expect.objectContaining({ type: 'chat', kind: 'solution', slug: 'two-sum' }),
    ]);
  });

  it('shows contest lock and hides composer on contest URLs', async () => {
    installChromeMock({
      tab: { id: 1, url: 'https://leetcode.com/contest/weekly-contest-400/problems/two-sum/' },
    });
    render(<App />);

    expect(await screen.findByText(/🔒.*Yarışma sayfasında koç kapalı/i)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Gönder' })).toBeNull();
  });

  it('shows setup card with Ollama hazır değil heading when health is not ok', async () => {
    installChromeMock({
      health: { ok: false, models: [], activeModel: null, error: 'Bağlantı reddedildi' },
    });
    render(<App />);

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Ollama hazır değil')).toBeTruthy();
    expect(within(alert).getByRole('button', { name: 'Tekrar dene' })).toBeTruthy();
  });

  it('shows current build step and sends build_check in build mode', async () => {
    const buildConv: Conversation = {
      ...emptyConversation(),
      build: { step: 1, total: 4 },
    };
    const mock = installChromeMock({
      storage: { [chatKey('two-sum')]: buildConv },
    });
    render(<App />);

    expect(await screen.findByText('Adım 2/4')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Yazdım, kontrol et/i }));

    expect(mock.port.sent).toEqual([
      expect.objectContaining({ type: 'chat', kind: 'build_check', slug: 'two-sum' }),
    ]);
  });

  describe('Settings', () => {
    it('shows validation error and disables Save for non-local Ollama URL', async () => {
      installChromeMock();
      render(<App />);

      fireEvent.click(await screen.findByRole('button', { name: 'Ayarlar' }));
      const urlInput = (await screen.findByLabelText('Ollama adresi')) as HTMLInputElement;

      fireEvent.input(urlInput, { target: { value: 'http://example.com' } });

      const alert = screen.getByRole('alert');
      expect(alert.textContent).toMatch(/localhost|127\.0\.0\.1/i);
      expect(urlInput.getAttribute('aria-invalid')).toBe('true');

      const saveBtn = screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
      expect(saveBtn.disabled).toBe(true);
    });

    it('requires a second click to clear all history and keeps settings', async () => {
      const customSettings: Settings = { ...DEFAULT_SETTINGS, model: 'gemma4:4b', temperature: 0.2 };
      const conv: Conversation = {
        ...emptyConversation(),
        messages: [{ role: 'user', content: 'Merhaba', level: 0, ts: 1 }],
      };
      const mock = installChromeMock({
        storage: {
          settings: customSettings,
          [chatKey('two-sum')]: conv,
          [chatKey('add-two-numbers')]: emptyConversation(),
          [planKey('two-sum')]: samplePlan,
          [resultKey('two-sum')]: { kind: 'run', status: 'Accepted', ts: 1 },
        },
      });
      render(<App />);

      fireEvent.click(await screen.findByRole('button', { name: 'Ayarlar' }));
      const clearAllBtn = (await screen.findByRole('button', {
        name: 'Tüm geçmişi sil',
      })) as HTMLButtonElement;
      await waitFor(() => expect(clearAllBtn.disabled).toBe(false));

      fireEvent.click(clearAllBtn);
      expect(screen.getByRole('region', { name: 'Tüm geçmişi silme onayı' })).toBeTruthy();
      expect(mock.storageData.has(chatKey('two-sum'))).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: 'Evet, tümünü sil' }));
      await screen.findByText(/Tüm geçmiş silindi/i);

      expect(mock.storageData.has(chatKey('two-sum'))).toBe(false);
      expect(mock.storageData.has(chatKey('add-two-numbers'))).toBe(false);
      expect(mock.storageData.has(planKey('two-sum'))).toBe(false);
      expect(mock.storageData.has(resultKey('two-sum'))).toBe(false);
      expect(await getSettings()).toEqual(customSettings);
    });
  });
});
