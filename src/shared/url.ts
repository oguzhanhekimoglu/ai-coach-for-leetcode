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

/** Manifest yalnızca localhost ve 127.0.0.1 http izinlerini verir. */
export function validateOllamaUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return 'Ollama adresi boş olamaz.';
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    return 'Geçerli bir adres girin (ör. http://localhost:11434).';
  }
  if (u.protocol !== 'http:') return 'Yalnızca http:// protokolü desteklenir.';
  if (u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
    return 'Yalnızca localhost veya 127.0.0.1 adreslerine izin verilir.';
  }
  if (u.username || u.password) return 'Adreste kullanıcı adı veya parola bulunamaz.';
  return null;
}
