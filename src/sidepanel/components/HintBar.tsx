import { useEffect, useRef, useState } from 'preact/hooks';
import { type Conversation, MAX_HINT_LEVEL, type RequestKind, type Skill, TRACKS } from '../../shared/types';
import { IconUnlock } from './Icons';

interface HintBarProps {
  slug: string;
  conv: Conversation;
  skill: Skill;
  busy: boolean;
  onSend: (kind: RequestKind) => void;
  onExitBuild: () => void;
}

export function HintBar({ slug, conv, skill, busy, onSend, onExitBuild }: HintBarProps) {
  const [confirmSolution, setConfirmSolution] = useState(false);
  const unlockBtnRef = useRef<HTMLButtonElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef(false);
  const lastSlugRef = useRef(slug);

  // Başka soruya geçildiğinde onay kutusunu kapat
  useEffect(() => {
    if (lastSlugRef.current === slug) return;
    lastSlugRef.current = slug;
    restoreFocusRef.current = false;
    setConfirmSolution(false);
  }, [slug]);

  useEffect(() => {
    if (confirmSolution) {
      restoreFocusRef.current = true;
      cancelBtnRef.current?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setConfirmSolution(false);
        }
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    }
    if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      unlockBtnRef.current?.focus();
    }
  }, [confirmSolution]);

  const track = TRACKS[conv.track];
  const trackLevel = conv.levels[conv.track];
  const nextLevel = Math.min(trackLevel + 1, MAX_HINT_LEVEL);

  return (
    <div class="hintbar">
      {conv.build ? (
        <>
          <div class="buildhead">
            <strong>🧱 Birlikte yazıyoruz</strong>
            <span>
              Adım {conv.build.step + 1}/{conv.build.total}
            </span>
          </div>
          <div class="progress">
            <div style={{ width: `${(conv.build.step / conv.build.total) * 100}%` }} />
          </div>
          <div class="row">
            <button type="button" class="primary" disabled={busy} onClick={() => onSend('build_check')}>
              ✅ Yazdım, kontrol et
            </button>
            <button type="button" disabled={busy} onClick={onExitBuild}>
              Moddan çık
            </button>
          </div>
        </>
      ) : (
        <>
          <div class="trackname" title="Model durumunu her cevapta yeniden teşhis eder">
            Teşhis: <b>{track.label}</b>
          </div>
          <div class="steps">
            {track.levels.map((name, i) => (
              <span key={i} class={`step ${i <= trackLevel ? 'done' : ''}`} title={`Seviye ${i}`}>
                {name}
              </span>
            ))}
            <span class={`step sol ${conv.solutionShown ? 'done' : ''}`}>Çözüm</span>
          </div>
          <div class="row">
            <button type="button" class="primary" disabled={busy} onClick={() => onSend('hint')}>
              {trackLevel >= MAX_HINT_LEVEL
                ? '💡 Biraz daha yardım'
                : `💡 Bir ipucu daha (${track.levels[nextLevel]})`}
            </button>
            <button
              type="button"
              class={skill === 'beginner' ? 'accent' : ''}
              disabled={busy}
              onClick={() => onSend('build_start')}
              title="Çözümü küçük adımlarla birlikte yazalım"
            >
              🧱 Birlikte yazalım
            </button>
            {!confirmSolution && (
              <button
                ref={unlockBtnRef}
                type="button"
                class="icon-btn"
                disabled={busy}
                aria-label="Tam çözümü göster"
                title="Tam çözümü göster"
                onClick={() => setConfirmSolution(true)}
              >
                <IconUnlock />
              </button>
            )}
          </div>
          {confirmSolution && (
            <div class="confirm" role="region" aria-label="Tam çözüm onayı">
              <span>Tam çözüm gösterilsin mi? Bir ipucu daha çoğu zaman yeter.</span>
              <button
                type="button"
                class="danger"
                disabled={busy}
                onClick={() => {
                  restoreFocusRef.current = false;
                  setConfirmSolution(false);
                  onSend('solution');
                }}
              >
                Evet, göster
              </button>
              <button ref={cancelBtnRef} type="button" onClick={() => setConfirmSolution(false)}>
                Vazgeç
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
