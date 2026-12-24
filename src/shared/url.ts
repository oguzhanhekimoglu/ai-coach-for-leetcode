/** Yarışma sayfaları: LeetCode yarışmada dış yardım kullanımını yasaklar, eklenti burada kapalıdır. */
export function isContestUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (u.hostname !== 'leetcode.com') return false;
    return /^\/contest(\/|$)/.test(u.pathname) || /contest/i.test(u.searchParams.get('envType') ?? '');
  } catch {
    return false;
  }
}

export function slugFromUrl(url?: string | null): string | null {
  if (!url || isContestUrl(url)) return null;
  return url.match(/^https:\/\/leetcode\.com\/problems\/([^/?#]+)/)?.[1] ?? null;
}
