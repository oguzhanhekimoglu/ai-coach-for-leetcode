import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { hideReason } from '../shared/codeGuard';
import {
  chatKey,
  clearConversation,
  emptyConversation,
  getConversation,
  getPlan,
  getSettings,
  normalizeConversation,
  planKey,
  resultKey,
  saveConversation,
  saveSettings,
} from '../shared/storage';
import { cleanAnswer } from '../shared/tags';
import {
  type ChatEvent,
  type ChatRequest,
  type Conversation,
  type HealthResult,
  MAX_HINT_LEVEL,
  type PageContext,
  type Plan,
  type RequestKind,
  SKILLS,
  type Skill,
  TRACKS,
} from '../shared/types';
import { isContestUrl, slugFromUrl } from '../shared/url';
import { Markdown } from './Markdown';
import { SettingsView } from './SettingsView';

type CtxState = { status: 'loading' } | { status: 'ok'; ctx: PageContext } | { status: 'unavailable' };
type Stream = { text: string; thinking: boolean; preparing: number | null; model?: string };

export function App() {
  const [tab, setTab] = useState<{ id: number | null; slug: string | null; contest: boolean }>({
    id: null,
    slug: null,
    contest: false,
  });
  const [conv, setConv] = useState<Conversation>(emptyConversation());
  const [plan, setPlan] = useState<Plan | null>(null);
  const [ctx, setCtx] = useState<CtxState>({ status: 'loading' });
  const [health, setHealth] = useState<HealthResult | null>(null);
  const [skill, setSkill] = useState<Skill>('intermediate');
  const [view, setView] = useState<'chat' | 'settings'>('chat');
  const [busy, setBusy] = useState(false);
  const [stream, setStream] = useState<Stream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [confirmSolution, setConfirmSolution] = useState(false);
  const [showCtx, setShowCtx] = useState(false);

  const portRef = useRef<chrome.runtime.Port | null>(null);
  const slugRef = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  slugRef.current = tab.slug;

  // ---------- aktif sekme ----------
  const refreshTab = useCallback(async () => {
    const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
    setTab({ id: t?.id ?? null, slug: slugFromUrl(t?.url), contest: isContestUrl(t?.url) });
  }, []);

  useEffect(() => {
    refreshTab();
    const onActivated = () => refreshTab();
    const onUpdated = (_id: number, info: { url?: string; status?: string }) => {
      if (info.url || info.status === 'complete') refreshTab();
    };
    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, [refreshTab]);

  // ---------- Ollama sağlık & ayarlar ----------
  const checkHealth = useCallback(() => {
    chrome.runtime.sendMessage({ type: 'HEALTH' }).then(setHealth, () => setHealth(null));
    getSettings().then((s) => setSkill(s.skill));
  }, []);
  useEffect(() => {
    checkHealth();
    const t = setInterval(checkHealth, 30000);
    return () => clearInterval(t);
  }, [checkHealth]);

  // ---------- bağlam & sohbet yükleme ----------
  const loadCtx = useCallback(async () => {
    if (tab.id == null || !tab.slug) return;
    try {
      const c: PageContext | null = await chrome.tabs.sendMessage(tab.id, { type: 'GET_CONTEXT' });
      setCtx(c ? { status: 'ok', ctx: c } : { status: 'unavailable' });
    } catch {
      setCtx({ status: 'unavailable' });
    }
  }, [tab.id, tab.slug]);

  useEffect(() => {
    setError(null);
    setConfirmSolution(false);
    if (!tab.slug) return;
    setCtx({ status: 'loading' });
    getConversation(tab.slug).then(setConv);
    getPlan(tab.slug).then(setPlan);
    loadCtx();
  }, [tab.slug, tab.id, loadCtx]);

  useEffect(() => {
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      const slug = slugRef.current;
      if (area !== 'local') return;
      if ('settings' in changes) checkHealth();
      if (!slug) return;
      if (chatKey(slug) in changes) setConv(normalizeConversation(changes[chatKey(slug)].newValue));
      if (planKey(slug) in changes) setPlan((changes[planKey(slug)].newValue as Plan | undefined) ?? null);
      if (resultKey(slug) in changes) loadCtx();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [loadCtx, checkHealth]);

  // ---------- otomatik kaydırma ----------
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [conv.messages.length, stream?.text, stream?.preparing, error]);

  // ---------- stream ----------
  const onEvent = useCallback((e: ChatEvent) => {
    switch (e.type) {
      case 'preparing':
        setStream((s) => ({ ...(s ?? { text: '', thinking: false }), preparing: e.tokens }));
        break;
      case 'start':
        setStream({ text: '', thinking: false, preparing: null, model: e.model });
        break;
      case 'thinking':
        setStream((s) => (s ? { ...s, thinking: true } : s));
        break;
      case 'token':
        setStream((s) => ({
          ...(s ?? { thinking: false, preparing: null }),
          text: (s?.text ?? '') + e.text,
        }));
        break;
      case 'done':
      case 'error': {
        const slug = slugRef.current;
        if (e.type === 'error') setError(e.message);
        const finish = () => {
          setStream(null);
          setBusy(false);
        };
        if (slug) getConversation(slug).then(setConv).finally(finish);
        else finish();
        break;
      }
    }
  }, []);

  const getPort = () => {
    if (!portRef.current) {
      const p = chrome.runtime.connect({ name: 'chat' });
      p.onMessage.addListener(onEvent);
      p.onDisconnect.addListener(() => {
        portRef.current = null;
        setBusy(false);
        setStream(null);
      });
      portRef.current = p;
    }
    return portRef.current;
  };

  const send = (kind: RequestKind, text?: string) => {
    if (busy || !tab.slug) return;
    setError(null);
    setBusy(true);
    setConfirmSolution(false);
    const req: ChatRequest = { type: 'chat', tabId: tab.id, slug: tab.slug, kind, text };
    getPort().postMessage(req);
    loadCtx(); // önizlemeyi tazele
  };

  const submitInput = () => {
    const t = input.trim();
    if (!t) return;
    setInput('');
    send('ask', t);
  };

  const changeSkill = async (s: Skill) => {
    setSkill(s);
    await saveSettings({ ...(await getSettings()), skill: s });
  };

  const exitBuild = async () => {
    if (!tab.slug) return;
    const c = await getConversation(tab.slug);
    c.build = null;
    await saveConversation(tab.slug, c);
  };

  // ---------- render ----------
  if (view === 'settings') return <SettingsView health={health} onClose={() => setView('chat')} />;

  const question = ctx.status === 'ok' ? ctx.ctx.question : null;
  const track = TRACKS[conv.track];
  const trackLevel = conv.levels[conv.track];
  const nextLevel = Math.min(trackLevel + 1, MAX_HINT_LEVEL);
  const solution = plan?.solution_code;
  const streamHide = (code: string) => hideReason(code, { level: 3, build: !!conv.build, skill, solution });

  return (
    <div class="app">
      <header>
        <div class="title">
          <strong>AI Coach for LeetCode</strong>
          {question && (
            <span class={`q diff-${question.difficulty.toLowerCase()}`}>
              {question.id}. {question.title}
            </span>
          )}
        </div>
        <div class="actions">
          <select
            class="skill"
            value={skill}
            title="Kodlama seviyen: açıklama derinliğini ve kod miktarını ayarlar"
            onChange={(e) => changeSkill(e.currentTarget.value as Skill)}
          >
            {(Object.keys(SKILLS) as Skill[]).map((k) => (
              <option key={k} value={k}>
                {SKILLS[k].label}
              </option>
            ))}
          </select>
          <span
            class={`dot ${health?.ok ? 'on' : 'off'}`}
            title={
              health?.ok ? `Ollama bağlı · ${health.activeModel}` : (health?.error ?? 'Kontrol ediliyor…')
            }
          />
          {tab.slug && (conv.messages.length > 0 || plan) && (
            <button
              class="icon"
              title="Bu sorunun sohbetini ve analizini sil"
              onClick={() => {
                if (confirm('Bu sorunun sohbeti, ipucu seviyeleri ve soru analizi silinsin mi?')) {
                  clearConversation(tab.slug!);
                }
              }}
            >
              🗑
            </button>
          )}
          <button class="icon" title="Ayarlar" onClick={() => setView('settings')}>
            ⚙
          </button>
        </div>
      </header>

      {health && !health.ok && (
        <div class="card error">
          <strong>Ollama'ya bağlanılamıyor</strong>
          <p>{health.error}</p>
          <button onClick={checkHealth}>Tekrar dene</button>
        </div>
      )}

      {tab.contest ? (
        <div class="empty">
          <p>🔒 Yarışma sayfasında koç kapalı.</p>
          <small>
            LeetCode, yarışma sırasında dış yardım kullanımını yasaklıyor. Yarışma bitince görüşürüz!
          </small>
        </div>
      ) : !tab.slug ? (
        <div class="empty">
          <p>📘 Bir LeetCode sorusu aç.</p>
          <small>
            leetcode.com/problems/… sayfalarında çalışır. Devam eden bir yarışmanın sorusunda kullanma.
            <br />
            Resmî değildir; LeetCode ile bağlantısı yoktur.
          </small>
        </div>
      ) : (
        <>
          <ContextBar
            ctx={ctx}
            hasPlan={!!plan}
            open={showCtx}
            onToggle={() => setShowCtx(!showCtx)}
            onRefresh={loadCtx}
          />

          <div class="messages" ref={listRef}>
            {conv.messages.length === 0 && !busy && (
              <div class="empty">
                <p>Takıldığın yeri yaz ya da ilk ipucunu iste.</p>
                <small>
                  Cevabı vermeyeceğim; adım adım kendin bulmana yardım edeceğim. 🙂
                  {skill === 'beginner' && (
                    <>
                      <br />
                      Kod yazmakta zorlanıyorsan <b>🧱 Birlikte yazalım</b> ile çözümü adım adım beraber
                      yazalım.
                    </>
                  )}
                </small>
              </div>
            )}
            {conv.messages.map((m, i) => (
              <div key={i} class={`msg ${m.role} ${m.kind ?? ''}`}>
                {m.role === 'assistant' ? (
                  <>
                    <Markdown
                      text={m.content}
                      hide={(code) => hideReason(code, { level: m.level, build: !!m.build, skill, solution })}
                    />
                    {m.stopped && <span class="badge">durduruldu</span>}
                  </>
                ) : (
                  <div class="plain">{m.content}</div>
                )}
              </div>
            ))}
            {busy && (
              <div class="msg assistant">
                {stream?.text ? (
                  <Markdown text={cleanAnswer(stream.text)} hide={streamHide} />
                ) : stream?.preparing != null ? (
                  <div class="typing">
                    🔎 Soru analiz ediliyor (soru başına bir kez, biraz sürebilir)… {stream.preparing} token
                  </div>
                ) : (
                  <div class="typing">{stream?.thinking ? 'Düşünüyor…' : 'Hazırlanıyor…'}</div>
                )}
              </div>
            )}
            {error && <div class="card error">{error}</div>}
          </div>

          <div class="hintbar">
            {conv.build ? (
              <>
                <div class="buildhead">
                  <strong>🧱 Birlikte yazıyoruz</strong>
                  <span>
                    Adım {conv.build.step + 1}/{conv.build.total}
                  </span>
                </div>
                <div class="progress">
                  <div style={{ width: `${(conv.build.step / conv.build.total) * 100}%` }} />
                </div>
                <div class="row">
                  <button class="primary" disabled={busy} onClick={() => send('build_check')}>
                    ✅ Yazdım, kontrol et
                  </button>
                  <button disabled={busy} onClick={exitBuild}>
                    Moddan çık
                  </button>
                </div>
              </>
            ) : (
              <>
                <div class="trackname" title="Model durumunu her cevapta yeniden teşhis eder">
                  Teşhis: <b>{track.label}</b>
                </div>
                <div class="steps">
                  {track.levels.map((name, i) => (
                    <span key={i} class={`step ${i <= trackLevel ? 'done' : ''}`} title={`Seviye ${i}`}>
                      {name}
                    </span>
                  ))}
                  <span class={`step sol ${conv.solutionShown ? 'done' : ''}`}>Çözüm</span>
                </div>
                <div class="row">
                  <button class="primary" disabled={busy} onClick={() => send('hint')}>
                    {trackLevel >= MAX_HINT_LEVEL
                      ? '💡 Biraz daha yardım'
                      : `💡 Bir ipucu daha (${track.levels[nextLevel]})`}
                  </button>
                  <button
                    class={skill === 'beginner' ? 'accent' : ''}
                    disabled={busy}
                    onClick={() => send('build_start')}
                    title="Çözümü küçük adımlarla birlikte yazalım"
                  >
                    🧱 Birlikte yazalım
                  </button>
                  {!confirmSolution && (
                    <button disabled={busy} onClick={() => setConfirmSolution(true)}>
                      🔓
                    </button>
                  )}
                </div>
                {confirmSolution && (
                  <div class="confirm">
                    <span>Tam çözüm gösterilsin mi? Bir ipucu daha çoğu zaman yeter.</span>
                    <button class="danger" onClick={() => send('solution')}>
                      Evet, göster
                    </button>
                    <button onClick={() => setConfirmSolution(false)}>Vazgeç</button>
                  </div>
                )}
              </>
            )}
          </div>

          <div class="composer">
            <textarea
              rows={2}
              placeholder="Örn: Neden bu testte yanlış sonuç alıyorum? (Enter gönder, Shift+Enter satır)"
              value={input}
              onInput={(e) => setInput(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                  e.preventDefault();
                  submitInput();
                }
              }}
            />
            {busy ? (
              <button
                class="danger"
                onClick={() => portRef.current?.postMessage({ type: 'stop' } as ChatRequest)}
              >
                Durdur
              </button>
            ) : (
              <button class="primary" disabled={!input.trim()} onClick={submitInput}>
                Gönder
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function ContextBar({
  ctx,
  hasPlan,
  open,
  onToggle,
  onRefresh,
}: {
  ctx: CtxState;
  hasPlan: boolean;
  open: boolean;
  onToggle: () => void;
  onRefresh: () => void;
}) {
  if (ctx.status === 'loading') return <div class="ctxbar">Bağlam okunuyor…</div>;
  if (ctx.status === 'unavailable') {
    return (
      <div class="ctxbar warn">
        Sayfa okunamadı — LeetCode sekmesini yenile (F5).{' '}
        <button class="link" onClick={onRefresh}>
          ↻
        </button>
      </div>
    );
  }
  const c = ctx.ctx;
  const lines = c.code ? c.code.split('\n').length : 0;
  const r = c.lastResult;
  return (
    <div class="ctxbar">
      <div class="chips" onClick={onToggle} title="Modele gönderilen bağlamı göster">
        <span class={c.question ? 'chip ok' : 'chip'}>Soru {c.question ? '✓' : '✗'}</span>
        <span class={c.code?.trim() ? 'chip ok' : 'chip'}>
          Kod {c.code?.trim() ? `✓ ${c.lang ?? ''} · ${lines} satır` : '✗'}
        </span>
        {r && (
          <span class={`chip ${r.status === 'Accepted' ? 'ok' : 'bad'}`}>
            {r.kind === 'run' ? 'Run' : 'Submit'}: {r.status}
          </span>
        )}
        <span class={hasPlan ? 'chip ok' : 'chip'} title="Modelin gizli soru analizi (ilk istekte oluşur)">
          Analiz {hasPlan ? '✓' : '—'}
        </span>
        <button
          class="link"
          title="Yenile"
          onClick={(e) => {
            e.stopPropagation();
            onRefresh();
          }}
        >
          ↻
        </button>
      </div>
      {open && (
        <div class="ctxdetail">
          {c.code && <pre>{c.code}</pre>}
          {r && (
            <pre>
              {[
                `${r.kind} → ${r.status}`,
                r.passed != null ? `Geçen: ${r.passed}/${r.total}` : '',
                r.input ? `Girdi: ${r.input}` : '',
                r.output ? `Çıktı: ${r.output}` : '',
                r.expected ? `Beklenen: ${r.expected}` : '',
                r.error ? `Hata: ${r.error}` : '',
              ]
                .filter(Boolean)
                .join('\n')}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
