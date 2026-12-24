import { useEffect, useRef } from 'preact/hooks';
import { hideReason } from '../../shared/codeGuard';
import { cleanAnswer } from '../../shared/tags';
import type { Conversation, Skill } from '../../shared/types';
import type { StreamState } from '../hooks/useChat';
import { Markdown } from '../Markdown';

const EXAMPLE_QUESTIONS = [
  'Soruyu bana basitçe anlat',
  'Kodum neden yanlış?',
  'Karmaşıklığım yeterli mi?',
] as const;

const SCROLL_THRESHOLD = 60;

interface MessageListProps {
  slug: string;
  conv: Conversation;
  skill: Skill;
  solution?: string;
  busyHere: boolean;
  busyAny: boolean;
  stream: StreamState | null;
  error: string | null;
  canRetry: boolean;
  onRetry: () => void;
  onExampleAsk: (question: string) => void;
}

export function MessageList({
  slug,
  conv,
  skill,
  solution,
  busyHere,
  busyAny,
  stream,
  error,
  canRetry,
  onRetry,
  onExampleAsk,
}: MessageListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const lastSlugRef = useRef(slug);
  const lastScrollRef = useRef('');

  const scrollTrigger = `${slug}:${conv.messages.length}:${stream?.text.length ?? 0}:${stream?.preparing ?? ''}:${error ?? ''}`;

  // Yalnızca kullanıcı zaten en alta yakınsa (veya yeni soruya geçildiyse) otomatik kaydır
  useEffect(() => {
    if (lastSlugRef.current !== slug) {
      lastSlugRef.current = slug;
      nearBottomRef.current = true;
    }
    if (lastScrollRef.current === scrollTrigger) return;
    lastScrollRef.current = scrollTrigger;
    const el = listRef.current;
    if (el && nearBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [slug, scrollTrigger]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= SCROLL_THRESHOLD;
  };

  const streamHide = (code: string) => hideReason(code, { level: 3, build: !!conv.build, skill, solution });

  return (
    <div
      class="messages"
      ref={listRef}
      role="log"
      aria-live="polite"
      aria-busy={busyHere}
      aria-label="Sohbet mesajları"
      onScroll={onScroll}
    >
      {conv.messages.length === 0 && !busyHere && (
        <div class="empty">
          <p>Takıldığın yeri yaz ya da ilk ipucunu iste.</p>
          <small>
            Cevabı vermeyeceğim; adım adım kendin bulmana yardım edeceğim. 🙂
            {skill === 'beginner' && (
              <>
                <br />
                Kod yazmakta zorlanıyorsan <b>🧱 Birlikte yazalım</b> ile çözümü adım adım beraber yazalım.
              </>
            )}
          </small>
          <div class="examples">
            {EXAMPLE_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                class="example-chip"
                disabled={busyAny}
                onClick={() => onExampleAsk(q)}
              >
                {q}
              </button>
            ))}
          </div>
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
      {busyHere && (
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
      {error && (
        <div class="card error" role="alert">
          <p>{error}</p>
          {canRetry && (
            <button type="button" onClick={onRetry}>
              Tekrar dene
            </button>
          )}
        </div>
      )}
    </div>
  );
}
