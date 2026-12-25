import { describe, expect, it } from 'vitest';
import { REPO_LIMITS } from '@codegrill/shared';
import { detectLanguage, filterTreeFiles, isManifestFile, isReadmeFile } from '../file-filter';

describe('file-filter', () => {
  it('detects supported languages accurately', () => {
    expect(detectLanguage('src/index.ts')).toBe('typescript');
    expect(detectLanguage('app/page.tsx')).toBe('typescript');
    expect(detectLanguage('lib/util.mjs')).toBe('javascript');
    expect(detectLanguage('flask/app.py')).toBe('python');
    expect(detectLanguage('gin.go')).toBe('go');
    expect(detectLanguage('src/main/java/App.java')).toBe('java');
    expect(detectLanguage('src/lib.rs')).toBe('rust');
    expect(detectLanguage('README.md')).toBe('other');
  });

  it('filters out ignored directories, lockfiles, binaries, and oversized files', () => {
    const result = filterTreeFiles([
      { path: 'README.md', type: 'blob', size: 1200, sha: '1' },
      { path: 'package.json', type: 'blob', size: 800, sha: '2' },
      { path: 'pnpm-lock.yaml', type: 'blob', size: 45_000, sha: '3' },
      { path: 'node_modules/pkg/index.js', type: 'blob', size: 500, sha: '4' },
      { path: 'dist/bundle.js', type: 'blob', size: 50_000, sha: '5' },
      { path: 'assets/logo.png', type: 'blob', size: 10_000, sha: '6' },
      { path: 'src/generated.ts', type: 'blob', size: REPO_LIMITS.maxFileBytes + 1, sha: '7' },
      { path: 'src/auth.service.ts', type: 'blob', size: 4500, sha: '8' },
      { path: 'src/cache.d.ts', type: 'blob', size: 1200, sha: '9' },
    ]);

    expect(result.readmeFile?.path).toBe('README.md');
    expect(result.manifestFiles.map((f) => f.path)).toEqual(['package.json']);
    expect(result.sourceFiles.map((f) => f.path)).toEqual(['src/auth.service.ts']);
    expect(result.languageSummary).toEqual({ typescript: 1 });
    expect(isManifestFile('apps/api/package.json')).toBe(true);
    expect(isManifestFile('a/b/c/d/package.json')).toBe(false);
    expect(isReadmeFile('README.md')).toBe(true);
    expect(isReadmeFile('docs/README.md')).toBe(false);
  });

  it('sorts manifest files by shallowest directory depth before truncating to 6', () => {
    const result = filterTreeFiles([
      { path: 'apps/web/package.json', type: 'blob', size: 300, sha: '1' },
      { path: 'apps/api/package.json', type: 'blob', size: 300, sha: '2' },
      { path: 'packages/a/package.json', type: 'blob', size: 300, sha: '3' },
      { path: 'packages/b/package.json', type: 'blob', size: 300, sha: '4' },
      { path: 'packages/c/package.json', type: 'blob', size: 300, sha: '5' },
      { path: 'packages/d/package.json', type: 'blob', size: 300, sha: '6' },
      { path: 'packages/e/package.json', type: 'blob', size: 300, sha: '7' },
      { path: 'package.json', type: 'blob', size: 500, sha: '8' },
      { path: 'Cargo.toml', type: 'blob', size: 500, sha: '9' },
    ]);

    expect(result.manifestFiles).toHaveLength(6);
    expect(result.manifestFiles[0]?.path).toBe('Cargo.toml');
    expect(result.manifestFiles[1]?.path).toBe('package.json');
  });
});
