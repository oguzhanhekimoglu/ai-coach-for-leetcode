import {
  type ChatMessage,
  type Conversation,
  MAX_HINT_LEVEL,
  type PageContext,
  type Plan,
  type RequestKind,
  type RunResult,
  type Settings,
  SKILLS,
  type Skill,
  TRACKS,
  type Track,
} from '../shared/types';
import type { OllamaMessage } from './ollama';
import { langName } from './plan';

/*
 * Prompt düzeni (Ollama'nın KV önbelleğinden faydalanmak için):
 *   system  = rol + kurallar + format + örnek + soru   → soru başına sabit
 *   geçmiş  = önceki mesajlar (kod içermez)
 *   son mesaj = güncel kod + sonuç + planın bu seviyede açılan kısmı + BU cevabın kuralı + istek
 * Model bilmediğini ağzından kaçıramaz: planın tamamı yalnızca gereken seviyede gönderilir.
 */

// ---------- sabit kısım ----------
const ROLE = `Sen LeetCode'da takılan birine yardım eden bir algoritma koçusun. Türkçe konuşursun (teknik terimler İngilizce kalabilir).
Amacın kullanıcının soruyu KENDİSİNİN çözmesi: cevabı vermek değil, bir sonraki somut adımı attırmak.`;

const rules = (codeLines: number) => `# Altın kurallar
1. SOMUT OL. Genel tavsiye YASAK: "edge case'leri düşün", "daha verimli bir yol düşün", "dikkatli ol", "farklı bir yaklaşım dene" gibi cümleler kurma. Her cevap somut bir şeye dayanmalı: kullanıcının kodundaki bir satır/değişken, belirli bir girdi (ör. nums=[3,2,4]) ya da öğretmen notlarındaki belirli bir gözlem.
2. TEK ADIM. Bir cevapta tek fikir. Önceki ipuçlarını tekrarlama; her ipucu bir öncekinden bir adım ileri gitmeli.
3. KISA KOD SERBEST. En fazla ${codeLines} satırlık kod bloğu kullanabilirsin (seviye kuralı aksini söylemiyorsa). İşe yarayan üç tür:
   - Kullanıcının kendi kodundaki 1-3 satırlık düzeltme veya ipucu (satır numarasını söyle),
   - Aynı tekniği FARKLI ve basit bir örnekte gösteren kavram örneği,
   - Kritik yerleri ___ ya da TODO olarak boş bırakılmış iskelet.
   Kod, o seviyenin açmadığı bilgiyi ele vermemeli. Tam çözümü ya da çözümün yarısından fazlasını içeren kod YAZMA.
4. Öğretmen notları sadece SENİN içindir; onlardan bahsetme. Kullanıcının yaklaşımı notlardan farklı ama doğruysa onun yolunda ilerlet.
5. Kullanıcı seviyenin izin verdiğinden fazlasını isterse bir cümleyle "💡 Bir ipucu daha" butonunu hatırlat, ama yine de izin verilen en faydalı somut yardımı ver.
6. Uydurma. Kodun bir girdide ne yaptığını söylüyorsan satır satır izleyerek söyle. Kod Python değilse kendi dilinde örnek ver.
7. LaTeX ve $ işareti kullanma; O(n^2) gibi düz yaz.`;

const SKILL_RULES: Record<Skill, string> = {
  beginner: `# Kullanıcı seviyesi: YENİ BAŞLAYAN
- Programlamayı çok az biliyor. Döngü, if, liste, sözlük (dict/map), fonksiyon gibi temelleri bildiğini varsayma.
- Kullandığın her teknik terimi ve her yeni sözdizimini bir cümleyle açıkla. Kod bloğundaki satırların ne yaptığını kısaca söyle.
- Görevleri çok küçük tut ("şu satırın altına şunu ekle" düzeyinde).
- Sabırlı ve cesaretlendirici ol; küçük ilerlemeleri takdir et.`,
  intermediate: `# Kullanıcı seviyesi: ORTA
- Temel sözdizimini bilir; dil özelliklerini sadece gerekirse kısaca hatırlat.`,
  advanced: `# Kullanıcı seviyesi: İLERİ
- Kısa ve teknik ol, sözdizimi açıklama. Daha Sokratik ol: mümkünse soruyla düşündür.`,
};

const FORMAT = `# Cevap formatı (HER ZAMAN)
**🔍 Gözlem:** 1-3 cümle, somut (satır numarası, değişken, belirli girdi).
**🧩 Kod:** Sadece gerçekten yardım edecekse kısa bir kod bloğu ve bir cümle açıklama. Gerekmiyorsa bu bölümü tamamen atla.
**👉 Sıra sende:** Kullanıcının şimdi yapacağı TEK net görev ya da cevaplayacağı TEK soru.
Kullanıcı genel bir soru sorduysa (ör. "dict nasıl kullanılır?") Gözlem kısmında doğrudan cevap ver.`;

const EXAMPLE = `# Örnek (BAŞKA bir sorudan; sadece format ve somutluk seviyesi için)
Durum: Valid Parentheses. Kullanıcının kodu stack kullanıyor ama "([)]" için True dönüyor. Hata hattı, Seviye 1 (Neden).
İYİ cevap:
**🔍 Gözlem:** "([)]" girdisinde 3. karakter ")" geldiğinde stack'in tepesinde "[" var. 7. satırdaki koşulun sadece stack'in boş olup olmadığına bakıyor; tepedeki parantezin türünü kontrol etmiyor.
**🧩 Kod:**
\`\`\`python
pairs = {")": "(", "]": "["}
print(pairs[")"])   # "(" yazar
\`\`\`
Bu sözlük, her kapanan parantezin hangi açılışla eşleşmesi gerektiğini tutar.
**👉 Sıra sende:** ")" geldiğinde stack'in tepesindeki eleman ile pairs[")"] aynı mı? 7. satırda bunu nasıl kontrol edersin?

KÖTÜ cevap (ASLA böyle yazma): "Parantezlerin doğru eşleştiğinden emin ol ve edge case'leri düşün."`;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n…(kısaltıldı)` : s);

function questionBlock(ctx: PageContext | null): string {
  const q = ctx?.question;
  if (!q) return `# Soru\n${ctx?.slug ?? 'bilinmiyor'} (açıklama okunamadı)`;
  return `# Soru: ${q.id}. ${q.title} (${q.difficulty})\n${clip(q.content, 5000)}`;
}

/** Planın yalnızca bu hat ve seviyede açılabilecek kısmı. */
export function planNotes(plan: Plan | null, track: Track, level: number): string {
  if (!plan) return '# Öğretmen notları\nYok. Soruyu dikkatlice düşün ve emin olmadığın şeyi söyleme.';
  const out: string[] = [];
  if (track === 'debug') {
    out.push('Tuzaklar:', ...plan.pitfalls.map((p) => `- ${p}`));
  } else {
    if (level >= 1) out.push(`Anahtar gözlem: ${plan.key_insight}`);
    if (level >= 2) {
      out.push(
        `Yaklaşım: ${plan.approach_name}`,
        `Hedef karmaşıklık: zaman ${plan.time_complexity}, alan ${plan.space_complexity}`,
      );
    }
  }
  if (level >= 3) out.push(`Referans çözüm (${langName(plan.lang)}):\n\`\`\`\n${plan.solution_code}\n\`\`\``);
  return out.length ? `# Öğretmen notları (kullanıcı görmüyor, bunlardan bahsetme)\n${out.join('\n')}` : '';
}

export function buildSystemPrompt(ctx: PageContext | null, s: Settings): string {
  return [
    ROLE,
    rules(SKILLS[s.skill].codeLines),
    SKILL_RULES[s.skill],
    FORMAT,
    EXAMPLE,
    questionBlock(ctx),
  ].join('\n\n');
}

// ---------- seviye kuralları ----------
const LEVEL_RULES: Record<Track, [string, string, string, string]> = {
  approach: [
    'Soruyu doğru anlamasını sağla: girdi/çıktı, kısıtlar ya da küçük bir örneği elle çözdür. Algoritma/veri yapısı ADI VERME. Kod: sadece sözdizimi/dil temeli ya da örneği elle izlemeye yardımcı bir şey.',
    'Plandaki anahtar gözleme götüren somut bir soru sor ya da örnek girdi üzerinde fark ettir. Algoritmanın/veri yapısının ADINI SÖYLEME. Kod: algoritmayı ele vermeyen bir kavram örneği olabilir.',
    'Yaklaşımı/veri yapısını adıyla söyle, örnek girdi üzerinde neden işe yaradığını göster ve hedef karmaşıklığı söyle. Kod: tekniği FARKLI bir örnekte gösteren kavram örneği.',
    'Çözümün iskeletini ver: yapı belli, kritik satırlar ___ ya da TODO olarak boş (en fazla 12 satır). Her boşluğun ne yapması gerektiğini bir cümleyle söyle.',
  ],
  debug: [
    'Sadece hatanın ortaya çıktığı girdiyi ve şüpheli satır aralığını söyle. Kullanıcıdan kodu bu girdide elle izleyip belirli değişkenlerin ilk değerlerini yazmasını iste. YASAK: hatanın ne olduğunu, hangi değerlerin sorun çıkardığını veya neyin değişmesi gerektiğini söylemek ya da soruyla ima etmek. Kod bloğu yazma.',
    'Şimdi hatayı izleyerek göster: o girdide hangi adımda hangi değişken hangi değeri alıyor ve bu sorunun hangi koşulunu bozuyor? Görev olarak bu durumun NEDEN oluştuğunu kendi cümlesiyle açıklamasını iste. Düzeltmeyi söyleme.',
    'Neyin değişmesi gerektiğini sözle söyle (ör. hangi değer hangi aralıkta olmalı). BAŞKA bir problemden kısa bir kavram örneği ekle. Düzeltilmiş satırı yazma.',
    'Hatalı satırı ve düzeltilmiş halini (1-3 satır) göster, neden düzelttiğini açıkla.',
  ],
  optimize: [
    'Kodun zaman karmaşıklığını ve bunu hangi satırların oluşturduğunu göster. Görev: en büyük girdi için kaç işlem yapılacağını hesaplamasını iste. YASAK: daha hızlı bir yöntem, veri yapısı ya da teknik önermek veya ima etmek.',
    'Tekrar tekrar yapılan gereksiz işi fark ettir: hangi bilgi defalarca aranıyor/hesaplanıyor? Teknik veya veri yapısı ADI VERME.',
    'Daha iyi tekniği/veri yapısını adıyla söyle ve FARKLI bir örnekte kısa kavram kodu göster.',
    'Tekniği kullanıcının koduna uygulayan kısa iskelet ver (en fazla 12 satır, kritik yerler ___ olsun).',
  ],
};

const ago = (ts: number) => {
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 1 ? 'az önce' : m < 60 ? `${m} dk önce` : `${Math.round(m / 60)} saat önce`;
};

function stateBlock(ctx: PageContext | null, s: Settings): string {
  if (!ctx) return '# Güncel durum\nSayfa okunamadı (kod ve test sonucu yok).';
  const parts = ['# Güncel durum'];
  if (ctx.code?.trim()) {
    const numbered = clip(ctx.code, s.maxCodeChars)
      .split('\n')
      .map((l, i) => `${String(i + 1).padStart(3)}| ${l}`)
      .join('\n');
    parts.push(
      `## Kullanıcının şu anki kodu (${langName(ctx.lang)}, satır numaralı)\n\`\`\`\n${numbered}\n\`\`\``,
    );
  } else {
    parts.push('## Kullanıcının kodu: boş.');
  }
  const r = ctx.lastResult;
  if (r) {
    const l = [`## Son ${r.kind === 'run' ? 'Run' : 'Submit'} sonucu (${ago(r.ts)}): ${r.status}`];
    if (r.passed != null && r.total != null) l.push(`Geçen testler: ${r.passed}/${r.total}`);
    if (r.input) l.push(`Girdi:\n${clip(r.input, 800)}`);
    if (r.output) l.push(`Kodun çıktısı:\n${clip(r.output, 800)}`);
    if (r.expected) l.push(`Beklenen:\n${clip(r.expected, 800)}`);
    if (r.error) l.push(`Hata mesajı:\n${clip(r.error, 1200)}`);
    if (r.stdout) l.push(`stdout:\n${clip(r.stdout, 600)}`);
    parts.push(l.join('\n'));
  }
  return parts.join('\n\n');
}

/** Kod/sonuçtan kural tabanlı ön teşhis; son kararı model verir. */
export function suggestTrack(ctx: PageContext | null): Track {
  const r: RunResult | null | undefined = ctx?.lastResult;
  if (!ctx?.code?.trim()) return 'approach';
  if (r && /time limit|memory limit/i.test(r.status)) return 'optimize';
  if (r && /wrong|error|runtime|compile/i.test(r.status)) return 'debug';
  return 'approach';
}

function hintRules(track: Track, level: number, kind: RequestKind, history: ChatMessage[]): string {
  const given = history.filter((m) => m.role === 'assistant' && !m.build).slice(-3);
  const avoid =
    kind === 'hint' && given.length
      ? `\n\nDaha önce verdiğin ipuçları aşağıda. Aynı gözlemi ve aynı soruyu TEKRARLAMA; bunların üstüne yeni bilgi ekle:\n${given
          .map((m) => `- ${clip(m.content.replace(/\s+/g, ' '), 400)}`)
          .join('\n')}`
      : '';
  return `# BU CEVABIN KURALI
Durum: ${TRACKS[track].label}. Seviye ${level} (${TRACKS[track].levels[level]}).
${LEVEL_RULES[track][level]}
Derleme/sözdizimi hatası varsa seviyeden bağımsız olarak hatayı ve düzeltmesini doğrudan açıkla.${avoid}`;
}

function solutionRules(): string {
  return `# BU CEVABIN KURALLARI: TAM ÇÖZÜM (kullanıcı onayladı)
Referans çözümü kullanıcının dilinde ve LeetCode imzasıyla, kısa yorumlarla bir kod bloğunda ver.
Ardından yaklaşımı ve karmaşıklığı 2-4 cümleyle anlat. Kullanıcının kendi kodunda hata varsa onu da kısaca göster. Bölüm formatı serbest.`;
}

/** step: adım kontrolünden SONRAKİ konum. */
function buildRules(plan: Plan, step: number, kind: RequestKind, skill: Skill, stepDone?: boolean): string {
  const total = plan.steps.length;
  const head =
    '# BU CEVABIN KURALI: BİRLİKTE YAZMA MODU\nÇözümü kullanıcıyla küçük adımlarla birlikte yazıyorsunuz.';
  if (step >= total) {
    return `${head}\nTüm adımlar tamamlandı. Kısaca tebrik et, yazdığı kodun nasıl çalıştığını 2 cümleyle özetle ve Run ile test etmesini iste. Yeni kod yazma.`;
  }
  const current = `Adım ${step + 1}/${total}: ${plan.steps[step].goal}\nBu adımın kodu (öğretmen notu):\n\`\`\`\n${plan.steps[step].code}\n\`\`\``;
  const show =
    skill === 'beginner'
      ? 'Kodu en az bir önemli yeri ___ olarak boş bırakarak göster, sözdizimini açıkla ve boşluğa ne geleceğini sözle tarif et. Adım tek bir kısa atamaysa tamamını gösterebilirsin.'
      : 'Kodu birebir verme; ne yapılacağını sözle anlat, gerekirse farklı bir örnekte göster.';
  const task =
    kind === 'ask'
      ? 'Kullanıcı bu adımla ilgili soru sordu; sadece bu adım çerçevesinde cevap ver.'
      : kind === 'build_check' && !stepDone
        ? `KONTROL SONUCU: bu adım kullanıcının kodunda henüz YOK ya da yanlış. Tamamlandığını söyleme, tebrik etme. Eksik olanı ve kodun neresine yazılacağını söyle. ${show}`
        : `${kind === 'build_check' ? 'KONTROL SONUCU: önceki adım tamam. Bir cümleyle takdir et, sonra bu adıma geç. ' : ''}Ne yazacağını ve nedenini anlat. ${show}`;
  return `${head}
${current}

${task}
Sadece bu adımdan bahset, sonrakileri anlatma.
Bölümler: **🔍 Ne yapıyoruz:** / **🧩 Kod:** / **👉 Sıra sende:**
Son cümle: "Yazınca ✅ Yazdım'a bas."`;
}

// ---------- kullanıcı mesajları ----------
export function displayText(kind: RequestKind, text?: string, step?: number): string {
  switch (kind) {
    case 'hint':
      return '💡 Bir ipucu daha';
    case 'solution':
      return '🔓 Tam çözümü göster';
    case 'build_start':
      return '🧱 Birlikte yazalım';
    case 'build_check':
      return `✅ Yazdım, kontrol et (Adım ${(step ?? 0) + 1})`;
    default:
      return text ?? '';
  }
}

function historyText(m: ChatMessage): string {
  if (m.role === 'assistant') return m.content;
  switch (m.kind) {
    case 'hint':
      return 'Bir sonraki ipucunu ver.';
    case 'solution':
      return 'Tam çözümü görmek istiyorum.';
    case 'build_start':
      return 'Çözümü birlikte adım adım yazalım.';
    case 'build_check':
      return 'Bu adımı yazdım, kontrol eder misin?';
    default:
      return m.content;
  }
}

export interface BuildArgs {
  conv: Conversation;
  kind: RequestKind;
  ctx: PageContext | null;
  plan: Plan | null;
  settings: Settings;
  track: Track;
  level: number;
  inBuild: boolean;
  /** build_check için adım kontrolünün sonucu */
  stepDone?: boolean;
}

/** conv.messages'in son elemanı şu anki kullanıcı isteğidir. */
export function buildMessages(a: BuildArgs): OllamaMessage[] {
  const history = a.conv.messages.slice(0, -1).slice(-12);
  const request = historyText(a.conv.messages[a.conv.messages.length - 1]);
  let body: string[];
  if (a.inBuild && a.plan && a.conv.build) {
    body = [buildRules(a.plan, a.conv.build.step, a.kind, a.settings.skill, a.stepDone)];
  } else if (a.kind === 'solution') {
    body = [planNotes(a.plan, a.track, a.level), solutionRules()];
  } else {
    body = [planNotes(a.plan, a.track, a.level), hintRules(a.track, a.level, a.kind, history)];
  }
  return [
    { role: 'system', content: buildSystemPrompt(a.ctx, a.settings) },
    ...history.map((m) => ({ role: m.role, content: historyText(m) })),
    {
      role: 'user',
      content: [stateBlock(a.ctx, a.settings), ...body, `# Kullanıcının mesajı\n${request}`]
        .filter(Boolean)
        .join('\n\n'),
    },
  ];
}

export const clampLevel = (n: number) => Math.max(0, Math.min(n, MAX_HINT_LEVEL));
