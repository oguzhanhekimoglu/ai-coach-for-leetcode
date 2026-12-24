import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import {
  chatKey,
  emptyConversation,
  getConversation,
  getPlan,
  normalizeConversation,
  planKey,
  resultKey,
  saveConversation,
} from '../../shared/storage';
import type { Conversation, PageContext, Plan } from '../../shared/types';

export type CtxState = { status: 'loading' } | { status: 'ok'; ctx: PageContext } | { status: 'unavailable' };

/** Görünen sorunun sohbetini, gizli planını ve sayfa bağlamını yükler; eski asenkron yanıtları yok sayar. */
export function useProblem(tabId: number | null, slug: string | null) {
  const [conv, setConv] = useState<Conversation>(emptyConversation);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [ctx, setCtx] = useState<CtxState>({ status: 'loading' });

  const slugRef = useRef<string | null>(slug);
  slugRef.current = slug;
  const loadGenRef = useRef(0);
  const ctxGenRef = useRef(0);

  const loadCtx = useCallback(async () => {
    if (tabId == null || !slug) return;
    const reqSlug = slug;
    const gen = ++ctxGenRef.current;
    try {
      const c = (await chrome.tabs.sendMessage(tabId, { type: 'GET_CONTEXT' })) as PageContext | null;
      if (ctxGenRef.current !== gen || slugRef.current !== reqSlug) return;
      setCtx(c ? { status: 'ok', ctx: c } : { status: 'unavailable' });
    } catch {
      if (ctxGenRef.current !== gen || slugRef.current !== reqSlug) return;
      setCtx({ status: 'unavailable' });
    }
  }, [tabId, slug]);

  const reloadConv = useCallback(async (targetSlug: string) => {
    const gen = loadGenRef.current;
    const next = await getConversation(targetSlug);
    if (loadGenRef.current !== gen || slugRef.current !== targetSlug) return;
    setConv(next);
  }, []);

  useEffect(() => {
    const gen = ++loadGenRef.current;
    ctxGenRef.current += 1;
    if (!slug) {
      setConv(emptyConversation());
      setPlan(null);
      setCtx({ status: 'unavailable' });
      return;
    }
    const reqSlug = slug;
    setConv(emptyConversation());
    setPlan(null);
    setCtx({ status: 'loading' });
    getConversation(reqSlug).then((c) => {
      if (loadGenRef.current === gen && slugRef.current === reqSlug) setConv(c);
    });
    getPlan(reqSlug).then((p) => {
      if (loadGenRef.current === gen && slugRef.current === reqSlug) setPlan(p);
    });
    loadCtx();
  }, [slug, loadCtx]);

  useEffect(() => {
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return;
      const current = slugRef.current;
      if (!current) return;
      if (chatKey(current) in changes) setConv(normalizeConversation(changes[chatKey(current)].newValue));
      if (planKey(current) in changes) {
        setPlan((changes[planKey(current)].newValue as Plan | undefined) ?? null);
      }
      if (resultKey(current) in changes) loadCtx();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [loadCtx]);

  const exitBuild = useCallback(async () => {
    const current = slugRef.current;
    if (!current) return;
    const c = await getConversation(current);
    if (slugRef.current !== current) return;
    c.build = null;
    await saveConversation(current, c);
  }, []);

  return { conv, plan, ctx, loadCtx, reloadConv, exitBuild };
}
