import type { SupportedLanguage } from '@codegrill/shared';
import {
  createHighlighterCore,
  type HighlighterCore,
  type LanguageRegistration,
  type ThemedToken,
} from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

export type ShikiLangId =
  | 'typescript'
  | 'tsx'
  | 'javascript'
  | 'jsx'
  | 'python'
  | 'go'
  | 'java'
  | 'rust';

export interface HighlightToken {
  content: string;
  color?: string;
  italic?: boolean;
  bold?: boolean;
}

const THEME_NAME = 'github-dark-default';
const MAX_CACHE_ENTRIES = 50;

const LANG_LOADERS: Record<ShikiLangId, () => Promise<{ default: LanguageRegistration[] }>> = {
  typescript: () => import('@shikijs/langs/typescript'),
  tsx: () => import('@shikijs/langs/tsx'),
  javascript: () => import('@shikijs/langs/javascript'),
  jsx: () => import('@shikijs/langs/jsx'),
  python: () => import('@shikijs/langs/python'),
  go: () => import('@shikijs/langs/go'),
  java: () => import('@shikijs/langs/java'),
  rust: () => import('@shikijs/langs/rust'),
};

const SUPPORTED_LANG_MAP: Partial<Record<SupportedLanguage, ShikiLangId>> = {
  typescript: 'typescript',
  javascript: 'javascript',
  python: 'python',
  go: 'go',
  java: 'java',
  rust: 'rust',
};

const FONT_STYLE_ITALIC = 1;
const FONT_STYLE_BOLD = 2;

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadedLangs = new Set<ShikiLangId>();
const loadingLangPromises = new Map<ShikiLangId, Promise<void>>();
const tokenCache = new Map<string, HighlightToken[][]>();

function hashString(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export function buildHighlightCacheKey(code: string, lang: ShikiLangId | null): string {
  return `${lang ?? 'plain'}:${code.length}:${hashString(code)}`;
}

export function resolveShikiLanguage(
  language?: SupportedLanguage,
  filePath?: string,
): ShikiLangId | null {
  const lowerPath = (filePath ?? '').toLowerCase();
  if (lowerPath.endsWith('.tsx')) return 'tsx';
  if (lowerPath.endsWith('.jsx')) return 'jsx';

  if (language) {
    const mapped = SUPPORTED_LANG_MAP[language];
    if (mapped) return mapped;
  }

  if (lowerPath.endsWith('.ts') || lowerPath.endsWith('.mts') || lowerPath.endsWith('.cts')) {
    return 'typescript';
  }
  if (lowerPath.endsWith('.js') || lowerPath.endsWith('.mjs') || lowerPath.endsWith('.cjs')) {
    return 'javascript';
  }
  if (lowerPath.endsWith('.py')) return 'python';
  if (lowerPath.endsWith('.go')) return 'go';
  if (lowerPath.endsWith('.java')) return 'java';
  if (lowerPath.endsWith('.rs')) return 'rust';

  return null;
}

async function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = (async () => {
      const themeModule = await import('@shikijs/themes/github-dark-default');
      return createHighlighterCore({
        themes: [themeModule.default],
        langs: [],
        engine: createJavaScriptRegexEngine(),
      });
    })();
  }
  return highlighterPromise;
}

async function ensureLanguageLoaded(highlighter: HighlighterCore, lang: ShikiLangId): Promise<void> {
  if (loadedLangs.has(lang)) return;

  const existing = loadingLangPromises.get(lang);
  if (existing) {
    await existing;
    return;
  }

  const loader = LANG_LOADERS[lang];
  const loadPromise = loader()
    .then(async (mod) => {
      await highlighter.loadLanguage(mod.default);
      loadedLangs.add(lang);
    })
    .finally(() => {
      loadingLangPromises.delete(lang);
    });

  loadingLangPromises.set(lang, loadPromise);
  await loadPromise;
}

function mapToken(token: ThemedToken): HighlightToken {
  const style = token.fontStyle ?? 0;
  return {
    content: token.content,
    ...(token.color ? { color: token.color } : {}),
    ...(style & FONT_STYLE_ITALIC ? { italic: true } : {}),
    ...(style & FONT_STYLE_BOLD ? { bold: true } : {}),
  };
}

function setCachedTokens(key: string, lines: HighlightToken[][]): void {
  if (tokenCache.has(key)) {
    tokenCache.delete(key);
  }
  tokenCache.set(key, lines);
  while (tokenCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = tokenCache.keys().next().value;
    if (!oldestKey) break;
    tokenCache.delete(oldestKey);
  }
}

export async function tokenizeCodeLines(
  code: string,
  lang: ShikiLangId | null,
): Promise<HighlightToken[][] | null> {
  if (!lang) return null;

  const cacheKey = buildHighlightCacheKey(code, lang);
  const cached = tokenCache.get(cacheKey);
  if (cached) {
    // Refresh LRU order on cache hit.
    tokenCache.delete(cacheKey);
    tokenCache.set(cacheKey, cached);
    return cached;
  }

  try {
    const highlighter = await getHighlighter();
    await ensureLanguageLoaded(highlighter, lang);
    const result = highlighter.codeToTokens(code, {
      lang,
      theme: THEME_NAME,
    });
    const lines = result.tokens.map((line) => line.map(mapToken));
    setCachedTokens(cacheKey, lines);
    return lines;
  } catch {
    return null;
  }
}
