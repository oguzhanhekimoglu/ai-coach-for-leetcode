import { type HealthResult, type QuestionInfo, SKILLS, type Skill } from '../../shared/types';
import { IconExport, IconSettings, IconTrash } from './Icons';

interface HeaderProps {
  question: QuestionInfo | null;
  skill: Skill;
  health: HealthResult | null;
  canClear: boolean;
  canExport: boolean;
  onChangeSkill: (skill: Skill) => void;
  onExport: () => void;
  onClear: () => void;
  onOpenSettings: () => void;
}

export function Header({
  question,
  skill,
  health,
  canClear,
  canExport,
  onChangeSkill,
  onExport,
  onClear,
  onOpenSettings,
}: HeaderProps) {
  const statusText = health?.ok
    ? `Ollama bağlı · ${health.activeModel}`
    : (health?.error ?? 'Kontrol ediliyor…');

  return (
    <header>
      <div class="title">
        <strong>AI Coach for LeetCode</strong>
        {question && (
          <span class={`q diff-${question.difficulty.toLowerCase()}`}>
            {question.id}. {question.title}
          </span>
        )}
      </div>
      <div class="actions">
        <select
          class="skill"
          aria-label="Kodlama seviyesi"
          value={skill}
          title="Kodlama seviyen: açıklama derinliğini ve kod miktarını ayarlar"
          onChange={(e) => onChangeSkill(e.currentTarget.value as Skill)}
        >
          {(Object.keys(SKILLS) as Skill[]).map((k) => (
            <option key={k} value={k}>
              {SKILLS[k].label}
            </option>
          ))}
        </select>
        <span
          role="img"
          class={`dot ${health?.ok ? 'on' : 'off'}`}
          title={statusText}
          aria-label={statusText}
        />
        {canExport && (
          <button
            type="button"
            class="icon"
            aria-label="Sohbeti Markdown olarak dışa aktar"
            title="Sohbeti Markdown (.md) olarak dışa aktar"
            onClick={onExport}
          >
            <IconExport />
          </button>
        )}
        {canClear && (
          <button
            type="button"
            class="icon"
            aria-label="Bu sorunun sohbetini ve analizini sil"
            title="Bu sorunun sohbetini ve analizini sil"
            onClick={onClear}
          >
            <IconTrash />
          </button>
        )}
        <button type="button" class="icon" aria-label="Ayarlar" title="Ayarlar" onClick={onOpenSettings}>
          <IconSettings />
        </button>
      </div>
    </header>
  );
}
