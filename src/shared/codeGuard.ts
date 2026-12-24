import { MAX_HINT_LEVEL, SKILLS, type Skill, SOLUTION_LEVEL } from './types';

const norm = (l: string) => l.replace(/\s+/g, '').replace(/[;{}]/g, '');
const trivial = (l: string) => l.length <= 4 || /^(else:?|pass|return|break|continue|\)|\]|end)$/.test(l);

/** Referans çözümün anlamlı satırlarının ne kadarı bu kod bloğunda var (0..1). */
export function solutionOverlap(block: string, solution: string): number {
  const sol = new Set(
    solution
      .split('\n')
      .map(norm)
      .filter((l) => !trivial(l)),
  );
  if (sol.size < 3) return 0;
  const blk = new Set(
    block
      .split('\n')
      .map(norm)
      .filter((l) => !trivial(l)),
  );
  let hit = 0;
  for (const l of sol) if (blk.has(l)) hit++;
  return hit / sol.size;
}

/**
 * Kod bloğu gizlenmeli mi? Gerekçe döner, gizlenmeyecekse null.
 * Kısa kod her seviyede serbest; sadece çok uzun ya da çözümün büyük kısmını içeren kod gizlenir.
 */
export function hideReason(
  code: string,
  opts: { level: number; build: boolean; skill: Skill; solution?: string },
): string | null {
  if (opts.level >= SOLUTION_LEVEL) return null;
  const lines = code.split('\n').filter((l) => l.trim()).length;
  const limit = opts.build ? 12 : opts.level >= MAX_HINT_LEVEL ? 14 : SKILLS[opts.skill].codeLines + 4;
  if (opts.solution && lines >= 4 && solutionOverlap(code, opts.solution) >= 0.5) {
    return 'Bu kod çözümün büyük kısmını içeriyor';
  }
  if (lines > limit) return `Bu seviye için uzun bir kod (${lines} satır)`;
  return null;
}
