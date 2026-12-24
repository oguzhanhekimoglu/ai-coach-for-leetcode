import { useState } from 'preact/hooks';

interface ComposerProps {
  busyHere: boolean;
  busyAny: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}

export function Composer({ busyHere, busyAny, onSend, onStop }: ComposerProps) {
  const [input, setInput] = useState('');

  const submit = () => {
    const t = input.trim();
    if (!t || busyAny) return;
    setInput('');
    onSend(t);
  };

  return (
    <div class="composer">
      <label class="sr-only" htmlFor="composer-input">
        Sorunu veya takıldığın yeri yaz
      </label>
      <textarea
        id="composer-input"
        rows={2}
        placeholder="Örn: Neden bu testte yanlış sonuç alıyorum? (Enter gönder, Shift+Enter satır)"
        value={input}
        onInput={(e) => setInput(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
      />
      {busyHere ? (
        <button type="button" class="danger" onClick={onStop}>
          Durdur
        </button>
      ) : (
        <button type="button" class="primary" disabled={busyAny || !input.trim()} onClick={submit}>
          Gönder
        </button>
      )}
    </div>
  );
}
