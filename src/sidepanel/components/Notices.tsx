export function OllamaSetupNotice({ error, onRetry }: { error?: string; onRetry: () => void }) {
  return (
    <div class="card error" role="alert">
      <strong>Ollama'ya bağlanılamıyor</strong>
      {error && <p class="notice-err">{error}</p>}
      <ol class="setup-steps">
        <li>Ollama'yı kur ve başlat</li>
        <li>
          Terminalde <code>ollama pull gemma4:12b</code> komutunu çalıştır
        </li>
        <li>Aşağıdan tekrar dene</li>
      </ol>
      <button type="button" class="primary" onClick={onRetry}>
        Tekrar dene
      </button>
    </div>
  );
}

export function OtherProblemNotice({ onStop }: { onStop: () => void }) {
  return (
    <div class="notice-bar" role="status">
      <span>Başka bir soru için cevap hazırlanıyor</span>
      <button type="button" class="danger" onClick={onStop}>
        Durdur
      </button>
    </div>
  );
}

export function ContestNotice() {
  return (
    <div class="empty">
      <p>🔒 Yarışma sayfasında koç kapalı.</p>
      <small>LeetCode, yarışma sırasında dış yardım kullanımını yasaklıyor. Yarışma bitince görüşürüz!</small>
    </div>
  );
}

export function NotOnProblemNotice() {
  return (
    <div class="empty">
      <p>📘 Bir LeetCode sorusu aç.</p>
      <small>
        leetcode.com/problems/… sayfalarında çalışır. Devam eden bir yarışmanın sorusunda kullanma.
        <br />
        Resmî değildir; LeetCode ile bağlantısı yoktur.
      </small>
    </div>
  );
}
