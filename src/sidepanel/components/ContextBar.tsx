import type { CtxState } from '../hooks/useProblem';
import { IconRefresh } from './Icons';

interface ContextBarProps {
  ctx: CtxState;
  hasPlan: boolean;
  open: boolean;
  onToggle: () => void;
  onRefresh: () => void;
}

export function ContextBar({ ctx, hasPlan, open, onToggle, onRefresh }: ContextBarProps) {
  if (ctx.status === 'loading') return <div class="ctxbar">Bağlam okunuyor…</div>;
  if (ctx.status === 'unavailable') {
    return (
      <div class="ctxbar warn">
        <span>Sayfa okunamadı — LeetCode sekmesini yenile (F5).</span>
        <button
          type="button"
          class="icon refresh-btn"
          aria-label="Bağlamı yenile"
          title="Yenile"
          onClick={onRefresh}
        >
          <IconRefresh />
        </button>
      </div>
    );
  }
  const c = ctx.ctx;
  const lines = c.code ? c.code.split('\n').length : 0;
  const r = c.lastResult;
  return (
    <div class="ctxbar">
      <div class="chips">
        <button
          type="button"
          class="chips-toggle"
          aria-expanded={open}
          title="Modele gönderilen bağlamı göster"
          onClick={onToggle}
        >
          <span class={c.question ? 'chip ok' : 'chip'}>Soru {c.question ? '✓' : '✗'}</span>
          <span class={c.code?.trim() ? 'chip ok' : 'chip'}>
            Kod {c.code?.trim() ? `✓ ${c.lang ?? ''} · ${lines} satır` : '✗'}
          </span>
          {r && (
            <span class={`chip ${r.status === 'Accepted' ? 'ok' : 'bad'}`}>
              {r.kind === 'run' ? 'Run' : 'Submit'}: {r.status}
            </span>
          )}
          <span class={hasPlan ? 'chip ok' : 'chip'} title="Modelin gizli soru analizi (ilk istekte oluşur)">
            Analiz {hasPlan ? '✓' : '—'}
          </span>
        </button>
        <button
          type="button"
          class="icon refresh-btn"
          aria-label="Bağlamı yenile"
          title="Yenile"
          onClick={onRefresh}
        >
          <IconRefresh />
        </button>
      </div>
      {open && (
        <div class="ctxdetail">
          {c.code && <pre>{c.code}</pre>}
          {r && (
            <pre>
              {[
                `${r.kind} → ${r.status}`,
                r.passed != null ? `Geçen: ${r.passed}/${r.total}` : '',
                r.input ? `Girdi: ${r.input}` : '',
                r.output ? `Çıktı: ${r.output}` : '',
                r.expected ? `Beklenen: ${r.expected}` : '',
                r.error ? `Hata: ${r.error}` : '',
              ]
                .filter(Boolean)
                .join('\n')}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
