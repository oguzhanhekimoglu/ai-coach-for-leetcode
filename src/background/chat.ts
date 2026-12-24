import { conversationExists, getConversation, getSettings, saveConversation } from '../shared/storage';
import { cleanAnswer } from '../shared/tags';
import {
  type ChatEnvelope,
  type ChatEvent,
  type ChatMessage,
  type ChatRequest,
  type PageContext,
  TRACKS,
} from '../shared/types';
import { isContestUrl } from '../shared/url';
import { listModels, pickModel, streamChat } from './ollama';
import { ensurePlan } from './plan';
import { displayText } from './prompts';
import { prepareTurn } from './turn';

/** Sayfa bağlamını okur; dönen slug istenenle uyuşmuyorsa (sayfa geçişi) null döner. */
export async function getPageContext(tabId: number | null, slug: string): Promise<PageContext | null> {
  if (tabId == null) return null;
  try {
    const ctx = (await chrome.tabs.sendMessage(tabId, { type: 'GET_CONTEXT' })) as PageContext | null;
    return ctx?.slug === slug ? ctx : null;
  } catch {
    return null; // content script yok (sekme eklentiden önce açılmış olabilir)
  }
}

export async function handleChat(
  req: Extract<ChatRequest, { type: 'chat' }>,
  post: (e: ChatEnvelope) => void,
  signal: AbortSignal,
  ready: Promise<unknown> = Promise.resolve(),
): Promise<void> {
  const send = (e: ChatEvent) => post({ ...e, slug: req.slug });
  const doneIfAborted = () => {
    if (!signal.aborted) return false;
    send({ type: 'done' });
    return true;
  };
  if (doneIfAborted()) return;

  try {
    if (req.tabId != null && isContestUrl((await chrome.tabs.get(req.tabId)).url)) {
      throw new Error('Yarışma sayfalarında koç kapalıdır.');
    }
    await ready;
    if (doneIfAborted()) return;

    const settings = await getSettings();
    const [initialCtx, models] = await Promise.all([
      getPageContext(req.tabId, req.slug),
      listModels(settings, signal),
    ]);
    if (doneIfAborted()) return;

    const model = pickModel(settings, models);
    if (!model) throw new Error('Kurulu model yok. Terminalde: ollama pull gemma4');

    const conv = await getConversation(req.slug);
    if (doneIfAborted()) return;
    const kind = req.kind;
    if (kind === 'build_check' && !conv.build) throw new Error('Birlikte yazma modu açık değil.');

    // Tekrar denemede cevapsız kalan son kullanıcı mesajını çıkar ki yinelenmesin.
    let removedText: string | undefined;
    if (req.retry && conv.messages.at(-1)?.role === 'user') {
      removedText = conv.messages.pop()?.content;
    }
    const text = kind === 'ask' ? req.text || removedText : req.text;
    const userMsg: ChatMessage = {
      role: 'user',
      content: displayText(kind, text, conv.build?.step),
      level: 0,
      kind,
      ts: Date.now(),
    };
    conv.messages.push(userMsg);
    await saveConversation(req.slug, conv);
    if (doneIfAborted()) return;

    // Gizli soru analizi (soru başına bir kez)
    let ctx = initialCtx;
    let planGenerated = false;
    const plan = await ensurePlan(
      req.slug,
      ctx,
      settings,
      model,
      signal,
      (tokens) => {
        planGenerated = true;
        send({ type: 'preparing', tokens });
      },
      Boolean(req.retry),
    );
    if (doneIfAborted()) return;

    // Plan üretimi uzun sürebilir; güncel kod için sayfayı yeniden oku.
    if (planGenerated && plan) {
      const fresh = await getPageContext(req.tabId, req.slug);
      if (fresh) ctx = fresh;
      if (doneIfAborted()) return;
    }

    if (kind === 'build_start' && !plan?.steps.length) {
      throw new Error('Birlikte yazma için soru analizi gerekiyor ama oluşturulamadı. Tekrar dene.');
    }

    // Klon üzerinde çalış ki cevap başarısız olursa veya boş durursa build adımı saklanmasın.
    const turnConv = structuredClone(conv);
    const { messages, track, level, inBuild } = await prepareTurn({
      conv: turnConv,
      kind,
      ctx,
      plan,
      settings,
      model,
      signal,
    });
    if (doneIfAborted()) return;

    send({ type: 'start', model });
    let raw = '';
    let stopped = false;
    try {
      await streamChat(settings, model, messages, signal, {
        token: (t) => {
          raw += t;
          send({ type: 'token', text: t });
        },
        thinking: () => send({ type: 'thinking' }),
      });
    } catch (e) {
      if (!signal.aborted) throw e;
      stopped = true;
    }

    if (signal.aborted && signal.reason === 'discard') {
      send({ type: 'done' });
      return;
    }

    const answer = cleanAnswer(raw);
    if (!answer.trim()) {
      if (!signal.aborted) throw new Error('Model boş cevap verdi. Tekrar dene.');
      send({ type: 'done' });
      return;
    }

    // Kullanıcı sohbeti akış sırasında sildiyse geri getirme; eşzamanlı değişiklikleri de ezme.
    if (!(await conversationExists(req.slug))) {
      send({ type: 'done' });
      return;
    }
    const latest = await getConversation(req.slug);
    if (signal.aborted && signal.reason === 'discard') {
      send({ type: 'done' });
      return;
    }
    if (kind === 'solution') {
      latest.solutionShown = true;
    } else if (kind === 'hint' && !stopped) {
      latest.levels[track] = Math.max(latest.levels[track], level);
      for (let i = latest.messages.length - 1; i >= 0; i--) {
        const m = latest.messages[i];
        if (m.role === 'user' && m.ts === userMsg.ts && m.kind === 'hint') {
          m.content = `💡 Bir ipucu daha — ${TRACKS[track].label}: ${TRACKS[track].levels[level]}`;
          break;
        }
      }
    }
    if (!inBuild && kind !== 'solution') latest.track = track;
    if (kind === 'build_start') {
      latest.build = turnConv.build;
    } else if (kind === 'build_check' && latest.build !== null) {
      latest.build = turnConv.build;
    }

    latest.messages.push({
      role: 'assistant',
      content: answer,
      level,
      track,
      build: inBuild,
      ts: Date.now(),
      stopped,
    });
    await saveConversation(req.slug, latest);
    send({ type: 'done' });
  } catch (e) {
    if (signal.aborted) {
      send({ type: 'done' });
      return;
    }
    throw e;
  }
}

export function registerChatPort(ready?: Promise<unknown>): void {
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'chat') return;
    let controller: AbortController | null = null;
    let alive = true;
    port.onDisconnect.addListener(() => {
      alive = false;
      controller?.abort();
    });
    const post = (e: ChatEnvelope) => {
      if (alive) port.postMessage(e);
    };

    port.onMessage.addListener((req: ChatRequest) => {
      if (req.type === 'stop') {
        if (req.discard) controller?.abort('discard');
        else controller?.abort();
        return;
      }
      if (req.type !== 'chat' || controller) return; // aynı anda tek istek
      const c = new AbortController();
      controller = c;
      handleChat(req, post, c.signal, ready)
        .catch((e) => {
          if (c.signal.aborted) {
            post({ type: 'done', slug: req.slug });
          } else {
            post({ type: 'error', message: (e as Error).message, slug: req.slug });
          }
        })
        .finally(() => {
          controller = null;
        });
    });
  });
}
