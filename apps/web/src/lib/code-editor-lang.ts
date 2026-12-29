import type { SupportedLanguage } from '@codegrill/shared';
import type { Extension } from '@codemirror/state';

export type EditorLangId =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'go'
  | 'java'
  | 'rust';

const SUPPORTED_EDITOR_LANG_MAP: Partial<Record<SupportedLanguage, EditorLangId>> = {
  typescript: 'typescript',
  javascript: 'javascript',
  python: 'python',
  go: 'go',
  java: 'java',
  rust: 'rust',
};

const LANG_LOADERS: Record<EditorLangId, () => Promise<Extension>> = {
  typescript: async () => {
    const { javascript } = await import('@codemirror/lang-javascript');
    return javascript({ typescript: true, jsx: true });
  },
  javascript: async () => {
    const { javascript } = await import('@codemirror/lang-javascript');
    return javascript({ jsx: true });
  },
  python: async () => {
    const { python } = await import('@codemirror/lang-python');
    return python();
  },
  go: async () => {
    const { go } = await import('@codemirror/lang-go');
    return go();
  },
  java: async () => {
    const { java } = await import('@codemirror/lang-java');
    return java();
  },
  rust: async () => {
    const { rust } = await import('@codemirror/lang-rust');
    return rust();
  },
};

export function resolveEditorLanguage(
  language?: SupportedLanguage,
  filePath?: string,
): EditorLangId | null {
  const lowerPath = (filePath ?? '').toLowerCase();
  if (
    lowerPath.endsWith('.ts') ||
    lowerPath.endsWith('.tsx') ||
    lowerPath.endsWith('.mts') ||
    lowerPath.endsWith('.cts')
  ) {
    return 'typescript';
  }
  if (
    lowerPath.endsWith('.js') ||
    lowerPath.endsWith('.jsx') ||
    lowerPath.endsWith('.mjs') ||
    lowerPath.endsWith('.cjs')
  ) {
    return 'javascript';
  }
  if (lowerPath.endsWith('.py')) return 'python';
  if (lowerPath.endsWith('.go')) return 'go';
  if (lowerPath.endsWith('.java')) return 'java';
  if (lowerPath.endsWith('.rs')) return 'rust';

  if (language) {
    return SUPPORTED_EDITOR_LANG_MAP[language] ?? null;
  }

  return null;
}

export async function loadCodeMirrorLanguage(
  lang: EditorLangId | null,
): Promise<Extension | null> {
  if (!lang) return null;
  try {
    return await LANG_LOADERS[lang]();
  } catch {
    return null;
  }
}
