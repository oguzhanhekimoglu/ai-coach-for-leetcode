import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { ChatEnvelope, ChatRequest, RequestKind } from '../../shared/types';

export interface StreamState {
  text: string;
  thinking: boolean;
  preparing: number | null;
  model?: string;
}

type TaggedStream = StreamState & { slug: string };
type ChatSendReq = Extract<ChatRequest, { type: 'chat' }>;

function omitKey<T>(rec: Record<string, T>, key: string): Record<string, T> {
  if (!(key in rec)) return rec;
  return Object.fromEntries(Object.entries(rec).filter(([k]) => k !== key));
}

interface UseChatOpts {
  tabId: number | null;
  slug: string | null;
  onSend: () => void;
  onFinish: (slug: string) => Promise<void>;
}

/** Sohbet portunu ve akış durumunu soru bazlı (slug) izler; farklı sorunun olaylarını karıştırmaz. */
export function useChat({ tabId, slug, onSend, onFinish }: UseChatOpts) {
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const [stream, setStream] = useState<TaggedStream | null>(null);
  const [errorsBySlug, setErrorsBySlug] = useState<Record<string, string>>({});
  const [lastReqBySlug, setLastReqBySlug] = useState<Record<string, ChatSendReq>>({});

  const portRef = useRef<chrome.runtime.Port | null>(null);
  const slugRef = useRef<string | null>(slug);
  const tabIdRef = useRef<number | null>(tabId);
  const activeSlugRef = useRef<string | null>(activeSlug);
  const onSendRef = useRef(onSend);
  const onFinishRef = useRef(onFinish);

  slugRef.current = slug;
  tabIdRef.current = tabId;
  activeSlugRef.current = activeSlug;
  onSendRef.current = onSend;
  onFinishRef.current = onFinish;

  const onEvent = useCallback((e: ChatEnvelope) => {
    switch (e.type) {
      case 'preparing':
        setStream((s) =>
          s && s.slug === e.slug
            ? { ...s, preparing: e.tokens }
            : { slug: e.slug, text: '', thinking: false, preparing: e.tokens },
        );
        break;
      case 'start':
        setStream({ slug: e.slug, text: '', thinking: false, preparing: null, model: e.model });
        break;
      case 'thinking':
        setStream((s) => (s && s.slug === e.slug ? { ...s, thinking: true } : s));
        break;
      case 'token':
        setStream((s) =>
          s && s.slug === e.slug
            ? { ...s, text: s.text + e.text }
            : { slug: e.slug, text: e.text, thinking: false, preparing: null },
        );
        break;
      case 'done':
      case 'error': {
        if (e.type === 'error') {
          setErrorsBySlug((prev) => ({ ...prev, [e.slug]: e.message }));
        }
        const finish = () => {
          setStream((s) => (s?.slug === e.slug ? null : s));
          if (activeSlugRef.current === e.slug) {
            activeSlugRef.current = null;
            setActiveSlug(null);
          }
        };
        if (e.slug === slugRef.current) {
          onFinishRef.current(e.slug).finally(finish);
        } else {
          finish();
        }
        break;
      }
    }
  }, []);

  const getPort = useCallback(() => {
    if (!portRef.current) {
      const p = chrome.runtime.connect({ name: 'chat' });
      p.onMessage.addListener(onEvent);
      p.onDisconnect.addListener(() => {
        portRef.current = null;
        const active = activeSlugRef.current;
        if (active) {
          setErrorsBySlug((prev) => ({ ...prev, [active]: 'Arka plan bağlantısı koptu. Tekrar dene.' }));
        }
        activeSlugRef.current = null;
        setActiveSlug(null);
        setStream(null);
      });
      portRef.current = p;
    }
    return portRef.current;
  }, [onEvent]);

  useEffect(() => {
    return () => {
      portRef.current?.disconnect();
      portRef.current = null;
    };
  }, []);

  const dispatch = useCallback(
    (req: ChatSendReq) => {
      if (activeSlugRef.current !== null) return;
      setErrorsBySlug((prev) => omitKey(prev, req.slug));
      activeSlugRef.current = req.slug;
      setActiveSlug(req.slug);
      setStream(null);
      getPort().postMessage(req);
      onSendRef.current();
    },
    [getPort],
  );

  const send = useCallback(
    (kind: RequestKind, text?: string) => {
      const currentSlug = slugRef.current;
      if (activeSlugRef.current !== null || !currentSlug) return;
      const req: ChatSendReq = { type: 'chat', tabId: tabIdRef.current, slug: currentSlug, kind, text };
      setLastReqBySlug((prev) => ({ ...prev, [currentSlug]: req }));
      dispatch(req);
    },
    [dispatch],
  );

  const retry = useCallback(() => {
    const currentSlug = slugRef.current;
    if (activeSlugRef.current !== null || !currentSlug) return;
    const last = lastReqBySlug[currentSlug];
    if (!last) return;
    dispatch({ ...last, tabId: tabIdRef.current ?? last.tabId, retry: true });
  }, [dispatch, lastReqBySlug]);

  const stop = useCallback(() => {
    portRef.current?.postMessage({ type: 'stop' } satisfies ChatRequest);
  }, []);

  /** Sohbet silinirken bu sorunun çalışan cevabı varsa önce durdurur ve hata/tekrar durumunu temizler. */
  const resetSlug = useCallback((targetSlug: string) => {
    if (activeSlugRef.current === targetSlug) {
      portRef.current?.postMessage({ type: 'stop', discard: true } satisfies ChatRequest);
    }
    setErrorsBySlug((prev) => omitKey(prev, targetSlug));
    setLastReqBySlug((prev) => omitKey(prev, targetSlug));
  }, []);

  const busyHere = slug !== null && activeSlug === slug;
  const busyOther = activeSlug !== null && activeSlug !== slug;
  const busyAny = activeSlug !== null;
  const visibleStream: StreamState | null = slug !== null && stream?.slug === slug ? stream : null;
  const error = slug !== null ? (errorsBySlug[slug] ?? null) : null;
  const canRetry = slug !== null && !busyAny && Boolean(error) && Boolean(lastReqBySlug[slug]);

  return {
    busyHere,
    busyOther,
    busyAny,
    stream: visibleStream,
    error,
    canRetry,
    send,
    stop,
    retry,
    resetSlug,
  };
}
