import { useEffect, useState } from 'preact/hooks';
import { clearAllHistory, getSettings, listConversations, saveSettings } from '../shared/storage';
import { DEFAULT_SETTINGS, type HealthResult, type Settings } from '../shared/types';
import { validateOllamaUrl } from '../shared/url';

const isCloudModel = (name: string) => /cloud$/i.test(name.trim());

function formatModelLabel(name: string, missing = false): string {
  const tags: string[] = [];
  if (missing) tags.push('kurulu değil');
  if (isCloudModel(name)) tags.push('bulut — istemler bilgisayardan çıkar');
  return tags.length ? `${name} (${tags.join(' · ')})` : name;
}

export function SettingsView({ health, onClose }: { health: HealthResult | null; onClose: () => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [saved, setSaved] = useState(false);
  const [convCount, setConvCount] = useState<number | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearedAll, setClearedAll] = useState(false);

  useEffect(() => {
    let alive = true;
    getSettings().then((settings) => {
      if (alive) setS(settings);
    });
    listConversations().then((list) => {
      if (alive) setConvCount(list.length);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!confirmClearAll) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfirmClearAll(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [confirmClearAll]);

  if (!s) return null;

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => {
    setSaved(false);
    setS({ ...s, [k]: v });
  };

  const models = health?.models ?? [];
  const urlError = validateOllamaUrl(s.ollamaUrl);
  const effectiveModel = s.model || health?.activeModel || '';
  const version = chrome.runtime.getManifest?.().version ?? '';

  return (
    <div class="settings">
      <h2>Ayarlar</h2>

      <div class="field">
        <label htmlFor="setting-ollama-url">Ollama adresi</label>
        <input
          id="setting-ollama-url"
          value={s.ollamaUrl}
          aria-invalid={Boolean(urlError)}
          aria-describedby={urlError ? 'setting-ollama-url-err' : undefined}
          onInput={(e) => set('ollamaUrl', e.currentTarget.value.trim())}
        />
        {urlError && (
          <span id="setting-ollama-url-err" class="field-error" role="alert">
            {urlError}
          </span>
        )}
      </div>

      <div class="field">
        <label htmlFor="setting-model">Model</label>
        <select id="setting-model" value={s.model} onChange={(e) => set('model', e.currentTarget.value)}>
          <option value="">Otomatik (kurulu ilk gemma)</option>
          {models.map((m) => (
            <option key={m} value={m}>
              {formatModelLabel(m)}
            </option>
          ))}
          {s.model && !models.includes(s.model) && (
            <option value={s.model}>{formatModelLabel(s.model, true)}</option>
          )}
        </select>
        {!models.length && <small>Model listesi alınamadı — Ollama çalışıyor mu?</small>}
        {effectiveModel && isCloudModel(effectiveModel) && (
          <small class="warn-note">
            Bu bulut modeli kullanıldığında istemler ve kodun bilgisayarından Ollama sunucularına gönderilir.
          </small>
        )}
      </div>

      <div class="field">
        <label htmlFor="setting-temperature">Yaratıcılık (temperature): {s.temperature.toFixed(1)}</label>
        <input
          id="setting-temperature"
          type="range"
          min="0"
          max="1"
          step="0.1"
          value={s.temperature}
          onInput={(e) => set('temperature', Number(e.currentTarget.value))}
        />
      </div>

      <div class="field">
        <label htmlFor="setting-num-ctx">Bağlam penceresi (num_ctx)</label>
        <select
          id="setting-num-ctx"
          value={String(s.numCtx)}
          onChange={(e) => set('numCtx', Number(e.currentTarget.value))}
        >
          {[4096, 8192, 16384, 32768].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <small>Büyük değer daha fazla VRAM kullanır.</small>
      </div>

      <div class="field check">
        <label htmlFor="setting-deep-analysis" class="check-label">
          <input
            id="setting-deep-analysis"
            type="checkbox"
            checked={s.deepAnalysis}
            onChange={(e) => set('deepAnalysis', e.currentTarget.checked)}
          />
          <span>Derin soru analizi</span>
        </label>
        <small>
          Gizli analizde modelin düşünme modunu açar. Zor sorularda daha doğru, ama analiz birkaç dakika
          sürebilir. Ayarı değiştirdikten sonra mevcut analizi üst çubuktaki sil düğmesiyle temizlemen
          gerekir.
        </small>
      </div>

      <div class="field">
        <label htmlFor="setting-max-code-chars">Modele gönderilecek en fazla kod karakteri</label>
        <input
          id="setting-max-code-chars"
          type="number"
          min="500"
          step="500"
          value={s.maxCodeChars}
          onInput={(e) => set('maxCodeChars', Number(e.currentTarget.value) || DEFAULT_SETTINGS.maxCodeChars)}
        />
      </div>

      <div class="row">
        <button
          type="button"
          class="primary"
          disabled={Boolean(urlError)}
          onClick={async () => {
            if (urlError) return;
            await saveSettings(s);
            setSaved(true);
          }}
        >
          Kaydet
        </button>
        <button
          type="button"
          onClick={() => {
            setSaved(false);
            setS({ ...DEFAULT_SETTINGS });
          }}
        >
          Varsayılanlar
        </button>
        <button type="button" onClick={onClose}>
          Geri
        </button>
        {saved && <span class="ok">✓ Kaydedildi</span>}
      </div>

      <section class="settings-section" aria-labelledby="settings-data-title">
        <h3 id="settings-data-title">Veriler</h3>
        <p class="data-count">
          Kayıtlı sohbet sayısı: <strong>{convCount ?? '…'}</strong>
        </p>
        {!confirmClearAll ? (
          <div class="row">
            <button
              type="button"
              disabled={!convCount}
              onClick={() => {
                setClearedAll(false);
                setConfirmClearAll(true);
              }}
            >
              Tüm geçmişi sil
            </button>
            {clearedAll && <span class="ok">✓ Tüm geçmiş silindi</span>}
          </div>
        ) : (
          <div class="confirm" role="region" aria-label="Tüm geçmişi silme onayı">
            <span>Tüm kayıtlı sohbetler ve soru analizleri kalıcı olarak silinsin mi?</span>
            <button
              type="button"
              class="danger"
              onClick={async () => {
                await clearAllHistory();
                setConvCount(0);
                setConfirmClearAll(false);
                setClearedAll(true);
              }}
            >
              Evet, tümünü sil
            </button>
            <button type="button" onClick={() => setConfirmClearAll(false)}>
              Vazgeç
            </button>
          </div>
        )}
      </section>

      {version && (
        <footer class="settings-footer">
          <small>Sürüm {version}</small>
        </footer>
      )}
    </div>
  );
}
