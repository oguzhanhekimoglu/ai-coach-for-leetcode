// ---------- ipucu hatları ----------
/** Model her cevapta kullanıcının durumunu teşhis eder; her durumun kendi ipucu merdiveni var. */
export type Track = 'approach' | 'debug' | 'optimize';

export const TRACKS: Record<Track, { label: string; levels: [string, string, string, string] }> = {
  approach: { label: 'Yaklaşım bulma', levels: ['Anlama', 'Yön', 'Yaklaşım', 'İskelet'] },
  debug: { label: 'Hata ayıklama', levels: ['Yer', 'Neden', 'Düzeltme fikri', 'Düzeltme'] },
  optimize: { label: 'Optimizasyon', levels: ['Darboğaz', 'Yön', 'Teknik', 'Uygulama'] },
};
export const TRACK_IDS = Object.keys(TRACKS) as Track[];
export const MAX_HINT_LEVEL = 3;
export const SOLUTION_LEVEL = 4;

export type Skill = 'beginner' | 'intermediate' | 'advanced';
export const SKILLS: Record<Skill, { label: string; codeLines: number }> = {
  beginner: { label: 'Yeni başlayan', codeLines: 8 },
  intermediate: { label: 'Orta', codeLines: 6 },
  advanced: { label: 'İleri', codeLines: 4 },
};

export type RequestKind = 'ask' | 'hint' | 'solution' | 'build_start' | 'build_check';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  /** Üretildiği seviye (0..3 ipucu, 4 çözüm) */
  level: number;
  track?: Track;
  kind?: RequestKind;
  /** Birlikte yazma modunda üretildi */
  build?: boolean;
  ts: number;
  stopped?: boolean;
}

export interface BuildState {
  /** Şu an üzerinde çalışılan adım (0 tabanlı) */
  step: number;
  total: number;
}

export interface Conversation {
  messages: ChatMessage[];
  /** Son teşhis edilen durum */
  track: Track;
  /** Her hatta verilmiş en yüksek ipucu seviyesi (-1 = hiç) */
  levels: Record<Track, number>;
  build: BuildState | null;
  solutionShown: boolean;
  updatedAt: number;
}

export interface QuestionInfo {
  id: string;
  title: string;
  difficulty: string;
  content: string;
}

export interface RunResult {
  kind: 'run' | 'submit';
  status: string;
  input?: string;
  expected?: string;
  output?: string;
  stdout?: string;
  error?: string;
  passed?: number;
  total?: number;
  ts: number;
}

export interface PageContext {
  slug: string;
  question: QuestionInfo | null;
  code: string | null;
  lang: string | null;
  lastResult: RunResult | null;
}

/** Modelin soru başına bir kez ürettiği, kullanıcıya gösterilmeyen referans plan */
export interface Plan {
  lang: string;
  approach_name: string;
  key_insight: string;
  naive_approach: string;
  time_complexity: string;
  space_complexity: string;
  steps: { goal: string; code: string }[];
  pitfalls: string[];
  solution_code: string;
  model: string;
  createdAt: number;
}

export interface Settings {
  ollamaUrl: string;
  /** Boşsa kurulu en yeni gemma modeli kullanılır */
  model: string;
  temperature: number;
  maxCodeChars: number;
  numCtx: number;
  skill: Skill;
  /** Soru analizinde modelin düşünme modunu aç (daha doğru, çok daha yavaş) */
  deepAnalysis: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  ollamaUrl: 'http://localhost:11434',
  model: '',
  temperature: 0.4,
  maxCodeChars: 6000,
  numCtx: 8192,
  skill: 'intermediate',
  deepAnalysis: false,
};

// ---- side panel <-> background (Port "chat") ----
export type ChatRequest =
  | { type: 'chat'; tabId: number | null; slug: string; kind: RequestKind; text?: string; retry?: boolean }
  | { type: 'stop'; discard?: boolean };

export type ChatEvent =
  | { type: 'preparing'; tokens: number }
  | { type: 'start'; model: string }
  | { type: 'thinking' }
  | { type: 'token'; text: string }
  | { type: 'done' }
  | { type: 'error'; message: string };

/** Port üzerinden giden biçim: cevap hangi soruya aitse onun slug'ını taşır. */
export type ChatEnvelope = ChatEvent & { slug: string };

export interface HealthResult {
  ok: boolean;
  models: string[];
  activeModel: string | null;
  error?: string;
}

// ---- main world <-> content script (window.postMessage) ----
export const SRC_MAIN = 'lcai-main';
export const SRC_CS = 'lcai-cs';
