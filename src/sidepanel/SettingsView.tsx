import { useEffect, useState } from 'preact/hooks';
import { getSettings, saveSettings } from '../shared/storage';
import { DEFAULT_SETTINGS, type HealthResult, type Settings } from '../shared/types';

export function SettingsView({ health, onClose }: { health: HealthResult | null; onClose: () => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    getSettings().then(setS);
  }, []);
  if (!s) return null;

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => {
    setSaved(false);
    setS({ ...s, [k]: v });
  };
  const models = health?.models ?? [];

  return (
    <div class="settings">
      <h2>Ayarlar</h2>

      <label>
        Ollama adresi
        <input value={s.ollamaUrl} onInput={(e) => set('ollamaUrl', e.currentTarget.value.trim())} />
      </label>

      <label>
        Model
        <select value={s.model} onChange={(e) => set('model', e.currentTarget.value)}>
          <option value="">Otomatik (kurulu ilk gemma)</option>
          {models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
          {s.model && !models.includes(s.model) && <option value={s.model}>{s.model} (kurulu değil)</option>}
        </select>
        {!models.length && <small>Model listesi alınamadı — Ollama çalışıyor mu?</small>}
      </label>

      <label>
        Yaratıcılık (temperature): {s.temperature.toFixed(1)}
        <input
          type="range"
          min="0"
          max="1"
          step="0.1"
          value={s.temperature}
          onInput={(e) => set('temperature', Number(e.currentTarget.value))}
        />
      </label>

      <label>
        Bağlam penceresi (num_ctx)
        <select value={String(s.numCtx)} onChange={(e) => set('numCtx', Number(e.currentTarget.value))}>
          {[4096, 8192, 16384, 32768].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <small>Büyük değer daha fazla VRAM kullanır.</small>
      </label>

      <label class="check">
        <span>
          <input
            type="checkbox"
            checked={s.deepAnalysis}
            onChange={(e) => set('deepAnalysis', e.currentTarget.checked)}
          />{' '}
          Derin soru analizi
        </span>
        <small>
          Gizli analizde modelin düşünme modunu açar. Zor sorularda daha doğru, ama analiz birkaç dakika
          sürebilir. Ayarı değiştirdikten sonra mevcut analizi 🗑 ile silmen gerekir.
        </small>
      </label>

      <label>
        Modele gönderilecek en fazla kod karakteri
        <input
          type="number"
          min="500"
          step="500"
          value={s.maxCodeChars}
          onInput={(e) => set('maxCodeChars', Number(e.currentTarget.value) || DEFAULT_SETTINGS.maxCodeChars)}
        />
      </label>

      <div class="row">
        <button
          class="primary"
          onClick={async () => {
            await saveSettings(s);
            setSaved(true);
          }}
        >
          Kaydet
        </button>
        <button onClick={() => setS({ ...DEFAULT_SETTINGS })}>Varsayılanlar</button>
        <button onClick={onClose}>Geri</button>
        {saved && <span class="ok">✓ Kaydedildi</span>}
      </div>
    </div>
  );
}
