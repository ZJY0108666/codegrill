import { describe, expect, it } from 'vitest';
import { loadCodeMirrorLanguage, resolveEditorLanguage } from '../lib/code-editor-lang';

describe('code-editor-lang', () => {
  it('resolves all 6 supported languages and file extension fallbacks', () => {
    expect(resolveEditorLanguage('typescript', 'src/index.ts')).toBe('typescript');
    expect(resolveEditorLanguage('typescript', 'src/App.tsx')).toBe('typescript');
    expect(resolveEditorLanguage('javascript', 'lib/util.js')).toBe('javascript');
    expect(resolveEditorLanguage('javascript', 'components/Card.jsx')).toBe('javascript');
    expect(resolveEditorLanguage('python', 'app/views.py')).toBe('python');
    expect(resolveEditorLanguage('go', 'router/tree.go')).toBe('go');
    expect(resolveEditorLanguage('java', 'src/Main.java')).toBe('java');
    expect(resolveEditorLanguage('rust', 'src/error.rs')).toBe('rust');
    expect(resolveEditorLanguage('other', 'src/helper.rs')).toBe('rust');
    expect(resolveEditorLanguage('other', 'README.md')).toBeNull();
    expect(resolveEditorLanguage(undefined, 'Makefile')).toBeNull();
  });

  it('dynamically loads CodeMirror extensions for all 6 languages', async () => {
    const langs = ['typescript', 'javascript', 'python', 'go', 'java', 'rust'] as const;
    for (const lang of langs) {
      const ext = await loadCodeMirrorLanguage(lang);
      expect(ext).not.toBeNull();
    }
    expect(await loadCodeMirrorLanguage(null)).toBeNull();
  });
});
