// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CodeBlock } from '../../src/sidepanel/components/CodeBlock';
import { Markdown } from '../../src/sidepanel/Markdown';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Markdown and CodeBlock', () => {
  it('copies the exact code text to the clipboard', async () => {
    const code = 'def two_sum(nums, target):\n    return [0, 1]';
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);

    render(<CodeBlock code={code} lang="python" />);

    fireEvent.click(screen.getByRole('button', { name: 'Kodu kopyala' }));

    expect(writeText).toHaveBeenCalledWith(code);
    expect(await screen.findByRole('button', { name: 'Kopyalandı' })).toBeTruthy();
  });

  it('hides copy button for hidden code until the user reveals it', () => {
    const secret = 'seen = {}\nfor i, x in enumerate(nums):\n    seen[x] = i';
    const md = `İpucu:\n\`\`\`python\n${secret}\n\`\`\``;
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);

    render(<Markdown text={md} hide={() => 'Bu kod çözümün büyük kısmını içeriyor'} />);

    expect(screen.queryByRole('button', { name: 'Kodu kopyala' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Yine de göster' }));

    const copyBtn = screen.getByRole('button', { name: 'Kodu kopyala' });
    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledWith(secret);
  });

  it('renders HTML-like model output as plain text without creating DOM elements', () => {
    const payload = '<img src=x onerror=alert(1)>';
    const { container } = render(<Markdown text={`Bunu dene: ${payload}`} />);

    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(`Bunu dene: ${payload}`)).toBeTruthy();
  });

  it('preserves exact Python code text after highlighting including # inside strings', () => {
    const pyCode = [
      'def parse_url(s):',
      '    # gerçek yorum',
      '    url = "https://example.com/#section"',
      "    tag = 'renk #ff0 ve \\'#kacis\\''",
      '    doc = """çok satırlı # yorum değil"""',
      '    return url, tag, doc',
    ].join('\n');

    const { container } = render(<CodeBlock code={pyCode} lang="python" />);
    const codeEl = container.querySelector('pre code');
    expect(codeEl?.textContent).toBe(pyCode);

    const stringTokens = [...container.querySelectorAll('.tok-str')].map((el) => el.textContent);
    expect(stringTokens).toContain('"https://example.com/#section"');
    expect(stringTokens).toContain("'renk #ff0 ve \\'#kacis\\''");
  });

  it('preserves exact C++ code text after highlighting including // inside strings', () => {
    const cppCode = [
      '#include <string>',
      '// satır yorumu',
      '/* blok yorum */',
      'int main() {',
      '  const char* url = "https://example.com//path";',
      '  const char* note = "içinde /* yorum */ yok";',
      '  return 42;',
      '}',
    ].join('\n');

    const { container } = render(<CodeBlock code={cppCode} lang="cpp" />);
    const codeEl = container.querySelector('pre code');
    expect(codeEl?.textContent).toBe(cppCode);

    const stringTokens = [...container.querySelectorAll('.tok-str')].map((el) => el.textContent);
    expect(stringTokens).toContain('"https://example.com//path"');
    expect(stringTokens).toContain('"içinde /* yorum */ yok"');
  });
});
