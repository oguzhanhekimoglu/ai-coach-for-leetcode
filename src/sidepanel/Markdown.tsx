import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { CodeBlock } from './components/CodeBlock';

type Part = { type: 'text'; value: string } | { type: 'code'; lang: string; value: string };

/** ``` bloklarını ayırır; stream sırasında kapanmamış bloğu da yakalar. */
function splitFences(text: string): Part[] {
  const parts: Part[] = [];
  const re = /```([\w+#-]*)[^\n]*\n?([\s\S]*?)(?:```|$)/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parts.push({ type: 'text', value: text.slice(last, m.index) });
    parts.push({ type: 'code', lang: m[1], value: m[2].replace(/\n$/, '') });
    last = re.lastIndex;
    if (m[0].length === 0) break;
  }
  if (last < text.length) parts.push({ type: 'text', value: text.slice(last) });
  return parts;
}

function inline(s: string): ComponentChildren[] {
  return s.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((tok, i) => {
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 1)
      return <code key={i}>{tok.slice(1, -1)}</code>;
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 3)
      return <strong key={i}>{tok.slice(2, -2)}</strong>;
    return tok;
  });
}

function TextBlock({ value }: { value: string }) {
  return (
    <>
      {value.split('\n').map((line, i) => {
        if (!line.trim()) return <div key={i} class="md-gap" />;
        const h = line.match(/^#{1,6}\s+(.*)/);
        if (h)
          return (
            <div key={i} class="md-h">
              {inline(h[1])}
            </div>
          );
        const li = line.match(/^(\s*)([-*•]|\d+[.)])\s+(.*)/);
        if (li) {
          const bullet = /\d/.test(li[2]) ? li[2] : '•';
          return (
            <div key={i} class="md-li" style={{ paddingLeft: `${Math.min(li[1].length, 8) * 4 + 4}px` }}>
              <span class="md-bullet">{bullet}</span>
              <span>{inline(li[3])}</span>
            </div>
          );
        }
        return <div key={i}>{inline(line)}</div>;
      })}
    </>
  );
}

/** Gizlenen kod bloğu açılmadan kopyalama düğmesi gösterilmez. */
function HiddenCode({ part, reason }: { part: Extract<Part, { type: 'code' }>; reason: string }) {
  const [open, setOpen] = useState(false);
  if (open) return <CodeBlock code={part.value} lang={part.lang} />;
  return (
    <div class="hidden-code">
      <span>🙈 {reason} — kendin denemen için gizlendi. </span>
      <button type="button" class="link" onClick={() => setOpen(true)}>
        Yine de göster
      </button>
    </div>
  );
}

export function Markdown({ text, hide }: { text: string; hide?: (code: string) => string | null }) {
  return (
    <div class="md">
      {splitFences(text).map((p, i) => {
        if (p.type === 'text') return <TextBlock key={i} value={p.value} />;
        const reason = hide?.(p.value) ?? null;
        return reason ? (
          <HiddenCode key={i} part={p} reason={reason} />
        ) : (
          <CodeBlock key={i} code={p.value} lang={p.lang} />
        );
      })}
    </div>
  );
}
