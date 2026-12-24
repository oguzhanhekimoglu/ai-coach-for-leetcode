import { getConversation, getSettings, isSettingsChange, saveConversation } from '../shared/storage';
import { cleanAnswer } from '../shared/tags';
import {
  type ChatEvent,
  type ChatMessage,
  type ChatRequest,
  type PageContext,
  TRACKS,
} from '../shared/types';
import { isContestUrl } from '../shared/url';
import { baseUrl, health, listModels, pickModel, streamChat } from './ollama';
import { ensurePlan } from './plan';
import { displayText } from './prompts';
import { prepareTurn } from './turn';

// ---------- kurulum ----------
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
});

/**
 * Ollama, chrome-extension:// origin'ini bazı sürümlerde 403 ile reddeder.
 * Sadece BU eklentinin Ollama'ya giden isteklerinde Origin başlığını Ollama'nın
 * kendi adresine çeviriyoruz; böylece OLLAMA_ORIGINS ayarlamaya gerek kalmaz.
 * initiatorDomains sayesinde başka web siteleri bu kuraldan faydalanamaz.
 */
async function applyOriginRule() {
  const settings = await getSettings();
  let origin: string;
  try {
    origin = new URL(baseUrl(settings)).origin;
  } catch {
    return;
  }
  const dnr = chrome.declarativeNetRequest;
  await dnr.updateDynamicRules({
    removeRuleIds: [1],
    addRules: [
      {
        id: 1,
        priority: 1,
        action: {
          type: dnr.RuleActionType.MODIFY_HEADERS,
          requestHeaders: [{ header: 'origin', operation: dnr.HeaderOperation.SET, value: origin }],
        },
        condition: {
          urlFilter: `|${origin}/`,
          initiatorDomains: [chrome.runtime.id],
          resourceTypes: [dnr.ResourceType.XMLHTTPREQUEST, dnr.ResourceType.OTHER],
        },
      },
    ],
  });
}
const ruleReady = applyOriginRule().catch(console.error);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && isSettingsChange(changes)) applyOriginRule().catch(console.error);
});

// ---------- basit istekler ----------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'HEALTH') {
    ruleReady.then(getSettings).then(health).then(sendResponse);
    return true;
  }
  return false;
});

// ---------- sohbet (stream) ----------
async function getPageContext(tabId: number | null): Promise<PageContext | null> {
  if (tabId == null) return null;
  try {
    return (await chrome.tabs.sendMessage(tabId, { type: 'GET_CONTEXT' })) ?? null;
  } catch {
    return null; // content script yok (sekme eklentiden önce açılmış olabilir)
  }
}

async function handleChat(
  req: Extract<ChatRequest, { type: 'chat' }>,
  post: (e: ChatEvent) => void,
  signal: AbortSignal,
) {
  if (req.tabId != null && isContestUrl((await chrome.tabs.get(req.tabId)).url)) {
    throw new Error('Yarışma sayfalarında koç kapalıdır.');
  }
  await ruleReady;
  const settings = await getSettings();
  const [ctx, models] = await Promise.all([getPageContext(req.tabId), listModels(settings)]);
  const model = pickModel(settings, models);
  if (!model) throw new Error('Kurulu model yok. Terminalde: ollama pull gemma4');

  const conv = await getConversation(req.slug);
  const kind = req.kind;
  if (kind === 'build_check' && !conv.build) throw new Error('Birlikte yazma modu açık değil.');

  const userMsg: ChatMessage = {
    role: 'user',
    content: displayText(kind, req.text, conv.build?.step),
    level: 0,
    kind,
    ts: Date.now(),
  };
  conv.messages.push(userMsg);
  await saveConversation(req.slug, conv);

  // Gizli soru analizi (soru başına bir kez)
  const plan = await ensurePlan(req.slug, ctx, settings, model, signal, (tokens) =>
    post({ type: 'preparing', tokens }),
  );

  if (kind === 'build_start' && !plan?.steps.length) {
    throw new Error('Birlikte yazma için soru analizi gerekiyor ama oluşturulamadı. Tekrar dene.');
  }
  const { messages, track, level, inBuild } = await prepareTurn({
    conv,
    kind,
    ctx,
    plan,
    settings,
    model,
    signal,
  });

  post({ type: 'start', model });
  let raw = '';
  let stopped = false;
  try {
    await streamChat(settings, model, messages, signal, {
      token: (t) => {
        raw += t;
        post({ type: 'token', text: t });
      },
      thinking: () => post({ type: 'thinking' }),
    });
  } catch (e) {
    if (!signal.aborted) throw e;
    stopped = true;
  }

  const answer = cleanAnswer(raw);
  if (!answer.trim()) {
    post({ type: 'done' });
    return;
  }

  if (kind === 'solution') {
    conv.solutionShown = true;
  } else if (kind === 'hint' && !stopped) {
    conv.levels[track] = Math.max(conv.levels[track], level);
    userMsg.content = `💡 Bir ipucu daha — ${TRACKS[track].label}: ${TRACKS[track].levels[level]}`;
  }
  conv.track = track;

  conv.messages.push({
    role: 'assistant',
    content: answer,
    level,
    track,
    build: inBuild,
    ts: Date.now(),
    stopped,
  });
  await saveConversation(req.slug, conv);
  post({ type: 'done' });
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'chat') return;
  let controller: AbortController | null = null;
  let alive = true;
  port.onDisconnect.addListener(() => {
    alive = false;
    controller?.abort();
  });
  const post = (e: ChatEvent) => {
    if (alive) port.postMessage(e);
  };

  port.onMessage.addListener((req: ChatRequest) => {
    if (req.type === 'stop') {
      controller?.abort();
      return;
    }
    if (req.type !== 'chat' || controller) return; // aynı anda tek istek
    const c = new AbortController();
    controller = c;
    handleChat(req, post, c.signal)
      .catch((e) => post({ type: 'error', message: (e as Error).message }))
      .finally(() => {
        controller = null;
      });
  });
});
