import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { IconCheck, IconCopy } from './Icons';

export type TokenType = 'plain' | 'kw' | 'str' | 'num' | 'com';

export interface Token {
  type: TokenType;
  value: string;
}

const KEYWORDS = new Set([
  // Python
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'False',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'None',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'True',
  'try',
  'while',
  'with',
  'yield',
  // C-benzeri (C/C++/Java/JS/TS/Go/Rust)
  'auto',
  'bool',
  'boolean',
  'byte',
  'case',
  'catch',
  'char',
  'const',
  'default',
  'do',
  'double',
  'enum',
  'export',
  'extends',
  'false',
  'final',
  'float',
  'fn',
  'func',
  'function',
  'implements',
  'int',
  'interface',
  'let',
  'long',
  'match',
  'mut',
  'namespace',
  'new',
  'null',
  'nullptr',
  'package',
  'private',
  'protected',
  'pub',
  'public',
  'short',
  'signed',
  'sizeof',
  'static',
  'struct',
  'super',
  'switch',
  'template',
  'this',
  'throw',
  'throws',
  'true',
  'type',
  'typedef',
  'typename',
  'typeof',
  'undefined',
  'unsigned',
  'use',
  'using',
  'var',
  'virtual',
  'void',
  'volatile',
]);

function isPythonLike(lang: string, code: string): boolean {
  const l = lang.toLowerCase();
  if (/^(py|python|python3|rb|ruby|sh|bash|shell|ya?ml)$/.test(l)) return true;
  if (l) return false;
  return /\b(def|elif|None|True|False)\b/.test(code);
}

const isIdentStart = (ch: string) => /[a-zA-Z_$]/.test(ch);
const isIdentChar = (ch: string) => /[a-zA-Z0-9_$]/.test(ch);
const isDigit = (ch: string) => ch >= '0' && ch <= '9';
const NUM_RE = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)/;

/** Hafif yerel sözdizimi ayrıştırıcısı; HTML dizgesi üretmez, yalnızca token listesi döner. */
export function tokenize(code: string, lang = ''): Token[] {
  const tokens: Token[] = [];
  const pyLike = isPythonLike(lang, code);
  const len = code.length;
  let i = 0;

  const push = (type: TokenType, value: string) => {
    if (!value) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.type === type && type === 'plain') {
      prev.value += value;
    } else {
      tokens.push({ type, value });
    }
  };

  while (i < len) {
    const ch = code[i];

    // Yorumlar
    if (pyLike && ch === '#') {
      const nl = code.indexOf('\n', i);
      const end = nl === -1 ? len : nl;
      push('com', code.slice(i, end));
      i = end;
      continue;
    }
    if (!pyLike && ch === '/' && code[i + 1] === '/') {
      const nl = code.indexOf('\n', i);
      const end = nl === -1 ? len : nl;
      push('com', code.slice(i, end));
      i = end;
      continue;
    }
    if (!pyLike && ch === '/' && code[i + 1] === '*') {
      const close = code.indexOf('*/', i + 2);
      const end = close === -1 ? len : close + 2;
      push('com', code.slice(i, end));
      i = end;
      continue;
    }

    // Python üçlü tırnaklı dizgeler
    if (pyLike && (code.startsWith('"""', i) || code.startsWith("'''", i))) {
      const delim = code.slice(i, i + 3);
      let j = i + 3;
      while (j < len && !code.startsWith(delim, j)) {
        j += code[j] === '\\' ? 2 : 1;
      }
      const end = j < len ? j + 3 : len;
      push('str', code.slice(i, end));
      i = end;
      continue;
    }

    // Tek/çift/ters tırnaklı dizgeler
    if (ch === '"' || ch === "'" || (!pyLike && ch === '`')) {
      const quote = ch;
      let j = i + 1;
      while (j < len && code[j] !== quote) {
        if (quote !== '`' && code[j] === '\n') break;
        j += code[j] === '\\' ? 2 : 1;
      }
      const end = j < len && code[j] === quote ? j + 1 : j;
      push('str', code.slice(i, end));
      i = end;
      continue;
    }

    // Sayılar (tanımlayıcı parçası değilse)
    if (isDigit(ch) && (i === 0 || !isIdentChar(code[i - 1]))) {
      const m = code.slice(i).match(NUM_RE);
      if (m) {
        push('num', m[0]);
        i += m[0].length;
        continue;
      }
    }

    // Anahtar sözcükler ve tanımlayıcılar
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < len && isIdentChar(code[j])) j++;
      const word = code.slice(i, j);
      push(KEYWORDS.has(word) ? 'kw' : 'plain', word);
      i = j;
      continue;
    }

    push('plain', ch);
    i++;
  }

  return tokens;
}

export function CodeBlock({ code, lang = '' }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tokens = useMemo(() => tokenize(code, lang), [code, lang]);

  useEffect(() => {
    return () => {
      if (timerRef.current != null) clearTimeout(timerRef.current);
    };
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      if (timerRef.current != null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      // Pano erişimi engellendiyse sessizce geç
    }
  };

  return (
    <div class="code-block">
      <div class="code-head">
        <span class="code-lang">{lang || 'kod'}</span>
        <button
          type="button"
          class="code-copy"
          aria-label={copied ? 'Kopyalandı' : 'Kodu kopyala'}
          title={copied ? 'Kopyalandı' : 'Kodu kopyala'}
          onClick={copy}
        >
          {copied ? (
            <>
              <IconCheck />
              <span>Kopyalandı</span>
            </>
          ) : (
            <IconCopy />
          )}
        </button>
      </div>
      <pre class="md-pre">
        <code>
          {tokens.map((t, i) =>
            t.type === 'plain' ? (
              t.value
            ) : (
              <span key={i} class={`tok-${t.type}`}>
                {t.value}
              </span>
            ),
          )}
        </code>
      </pre>
    </div>
  );
}
