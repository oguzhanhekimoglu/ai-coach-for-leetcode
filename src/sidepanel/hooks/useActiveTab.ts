import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { isContestUrl, slugFromUrl } from '../../shared/url';

export interface ActiveTab {
  id: number | null;
  slug: string | null;
  contest: boolean;
}

const EMPTY_TAB: ActiveTab = { id: null, slug: null, contest: false };

/** Aktif Chrome sekmesindeki LeetCode sorusunu ve yarışma kilidini izler. */
export function useActiveTab(): ActiveTab {
  const [tab, setTab] = useState<ActiveTab>(EMPTY_TAB);
  const seqRef = useRef(0);

  const refreshTab = useCallback(async () => {
    const seq = ++seqRef.current;
    const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (seqRef.current !== seq) return;
    const next: ActiveTab = {
      id: t?.id ?? null,
      slug: slugFromUrl(t?.url),
      contest: isContestUrl(t?.url),
    };
    setTab((prev) =>
      prev.id === next.id && prev.slug === next.slug && prev.contest === next.contest ? prev : next,
    );
  }, []);

  useEffect(() => {
    refreshTab();
    const onActivated = () => {
      refreshTab();
    };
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

  return tab;
}
