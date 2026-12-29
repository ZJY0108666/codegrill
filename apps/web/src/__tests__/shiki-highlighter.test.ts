import { describe, expect, it } from 'vitest';
import {
  buildHighlightCacheKey,
  resolveShikiLanguage,
  tokenizeCodeLines,
} from '../lib/shiki-highlighter';

describe('shiki-highlighter', () => {
  it('resolves all 6 supported languages plus tsx/jsx and extension fallbacks', () => {
    expect(resolveShikiLanguage('typescript', 'src/index.ts')).toBe('typescript');
    expect(resolveShikiLanguage('typescript', 'src/App.tsx')).toBe('tsx');
    expect(resolveShikiLanguage('javascript', 'lib/util.js')).toBe('javascript');
    expect(resolveShikiLanguage('javascript', 'components/Card.jsx')).toBe('jsx');
    expect(resolveShikiLanguage('python', 'app/views.py')).toBe('python');
    expect(resolveShikiLanguage('go', 'router/tree.go')).toBe('go');
    expect(resolveShikiLanguage('java', 'src/Main.java')).toBe('java');
    expect(resolveShikiLanguage('rust', 'src/error.rs')).toBe('rust');
    expect(resolveShikiLanguage('other', 'src/helper.rs')).toBe('rust');
    expect(resolveShikiLanguage('other', 'README.md')).toBeNull();
    expect(resolveShikiLanguage(undefined, 'Makefile')).toBeNull();
  });

  it('tokenizes all 6 languages with line count parity and foreground colors', async () => {
    const samples: Array<{
      lang: NonNullable<ReturnType<typeof resolveShikiLanguage>>;
      code: string;
    }> = [
      { lang: 'typescript', code: 'export const add = (a: number, b: number): number => a + b;' },
      { lang: 'tsx', code: 'export function Badge() {\n  return <span className="ok">Hi</span>;\n}' },
      { lang: 'python', code: 'def greet(name: str) -> str:\n    return f"hi {name}"' },
      { lang: 'go', code: 'package main\nfunc add(a int, b int) int {\n\treturn a + b\n}' },
      { lang: 'java', code: 'public class Main {\n  public static int one() { return 1; }\n}' },
      { lang: 'rust', code: "pub fn first<'a>(s: &'a str) -> &'a str {\n  s\n}" },
    ];

    for (const sample of samples) {
      const lines = await tokenizeCodeLines(sample.code, sample.lang);
      expect(lines).not.toBeNull();
      expect(lines).toHaveLength(sample.code.split('\n').length);
      const colors = new Set(
        lines!
          .flat()
          .map((tok) => tok.color)
          .filter(Boolean),
      );
      expect(colors.size).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps multi-line block comments consistently colored across lines', async () => {
    const code = '/* first line\n * second line\n */\nconst value = 42;';
    const lines = await tokenizeCodeLines(code, 'typescript');
    expect(lines).not.toBeNull();
    expect(lines).toHaveLength(4);

    const line1Color = lines![0]?.find((t) => t.content.trim().length > 0)?.color;
    const line2Color = lines![1]?.find((t) => t.content.trim().length > 0)?.color;
    const constColor = lines![3]?.find((t) => t.content.trim() === 'const')?.color;

    expect(line1Color).toBeDefined();
    expect(line2Color).toBe(line1Color);
    expect(constColor).toBeDefined();
    expect(constColor).not.toBe(line1Color);
  });

  it('caches repeated lookups and returns null for unsupported languages', async () => {
    const snippet = 'const cached = true;';
    expect(await tokenizeCodeLines(snippet, null)).toBeNull();
    expect(buildHighlightCacheKey(snippet, 'typescript')).not.toBe(
      buildHighlightCacheKey(snippet, 'javascript'),
    );

    const first = await tokenizeCodeLines(snippet, 'typescript');
    const second = await tokenizeCodeLines(snippet, 'typescript');
    expect(first).not.toBeNull();
    expect(second).toBe(first);
  });
});
