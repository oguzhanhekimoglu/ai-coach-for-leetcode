import type { HealthResult, Settings } from '../shared/types';

export interface OllamaMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export class OllamaError extends Error {}

export const baseUrl = (s: Settings) => s.ollamaUrl.replace(/\/+$/, '');

function explain(e: unknown, status?: number, body?: string): OllamaError {
  if (status === 403) {
    return new OllamaError(
      "Ollama isteği reddetti (403). Eklentinin Origin düzeltmesi çalışmadıysa Ollama'yı " +
        'OLLAMA_ORIGINS="chrome-extension://*" ortam değişkeniyle yeniden başlat.',
    );
  }
  if (status === 404 && body && /model/i.test(body)) {
    return new OllamaError(`Model bulunamadı. Terminalde "ollama pull <model>" ile indir. (${body})`);
  }
  if (status) return new OllamaError(`Ollama hatası ${status}: ${body ?? ''}`.trim());
  if ((e instanceof DOMException || e instanceof Error) && e.name === 'AbortError') {
    return new OllamaError('Durduruldu');
  }
  return new OllamaError("Ollama'ya ulaşılamadı. Ollama uygulaması çalışıyor mu? (terminalde: ollama serve)");
}

export async function listModels(s: Settings, signal?: AbortSignal): Promise<string[]> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl(s)}/api/tags`, signal ? { signal } : undefined);
  } catch (e) {
    throw explain(e);
  }
  if (!res.ok) throw explain(null, res.status, await res.text());
  const j = (await res.json()) as { models?: { name: string }[] };
  return (j.models ?? []).map((m) => m.name);
}

/** Ayarlardaki model; boşsa kurulu en yeni gemma (gemma4 > gemma3), o da yoksa ilk yerel model. */
export function pickModel(s: Settings, models: string[]): string | null {
  if (s.model) return s.model;
  const local = models.filter((m) => !m.endsWith('-cloud') && !m.endsWith(':cloud') && !m.includes('embed'));
  const gemma = local
    .filter((m) => m.toLowerCase().startsWith('gemma'))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  return gemma[0] ?? local[0] ?? null;
}

export async function health(s: Settings): Promise<HealthResult> {
  try {
    const models = await listModels(s);
    const activeModel = pickModel(s, models);
    if (!activeModel) {
      return { ok: false, models, activeModel, error: 'Kurulu model yok. Terminalde: ollama pull gemma4' };
    }
    if (s.model && !models.includes(s.model)) {
      return {
        ok: false,
        models,
        activeModel,
        error: `"${s.model}" kurulu değil. Ayarlardan başka model seç veya indir.`,
      };
    }
    return { ok: true, models, activeModel };
  } catch (e) {
    return { ok: false, models: [], activeModel: null, error: (e as Error).message };
  }
}

export async function streamChat(
  s: Settings,
  model: string,
  messages: OllamaMessage[],
  signal: AbortSignal,
  on: { token: (t: string) => void; thinking: () => void },
  extra: { format?: object; temperature?: number; numPredict?: number; think?: boolean } = {},
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl(s)}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        // Düşünme token'ları hem çok yavaş hem num_predict'i tüketiyor; varsayılan kapalı.
        think: extra.think ?? false,
        ...(extra.format ? { format: extra.format } : {}),
        options: {
          temperature: extra.temperature ?? s.temperature,
          num_ctx: s.numCtx,
          ...(extra.numPredict ? { num_predict: extra.numPredict } : {}),
        },
      }),
      signal,
    });
  } catch (e) {
    throw explain(e);
  }
  if (!res.ok || !res.body) throw explain(null, res.status, await res.text());

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const handleLine = (raw: string): boolean => {
    const line = raw.trim();
    if (!line) return false;
    const j = JSON.parse(line);
    if (j.error) throw new OllamaError(j.error);
    if (j.message?.thinking) on.thinking();
    if (j.message?.content) on.token(j.message.content);
    return Boolean(j.done);
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl = buf.indexOf('\n');
      while (nl >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (handleLine(line)) return;
        nl = buf.indexOf('\n');
      }
    }
    buf += decoder.decode();
    if (buf.trim() && handleLine(buf)) return;
    throw new OllamaError('Bağlantı yarıda kesildi');
  } catch (e) {
    if (e instanceof OllamaError) throw e;
    if (e instanceof SyntaxError) throw new OllamaError('Bağlantı yarıda kesildi');
    throw explain(e);
  }
}
