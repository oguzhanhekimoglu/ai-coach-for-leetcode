import { getSettings, isSettingsChange } from '../shared/storage';
import { registerChatPort } from './chat';
import { baseUrl, health } from './ollama';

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
registerChatPort(ruleReady);
