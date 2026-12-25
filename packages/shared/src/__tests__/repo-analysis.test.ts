import { describe, expect, it } from 'vitest';
import {
  AnalyzeRepoRequestSchema,
  CodeSymbolSchema,
  RepoAnalysisResultSchema,
} from '../schemas/repo-analysis';

describe('repo-analysis schemas', () => {
  it('validates AnalyzeRepoRequestSchema and normalizes repo URL', () => {
    const res = AnalyzeRepoRequestSchema.safeParse({
      repoUrl: 'https://github.com/gin-gonic/gin.git',
      jdText: '负责高并发 Go 后端 API 开发，熟悉路由树、中间件链与性能优化。',
      targetRole: 'backend',
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.repoUrl).toBe('https://github.com/gin-gonic/gin');
    }
  });

  it('rejects invalid line range in CodeSymbolSchema', () => {
    const bad = CodeSymbolSchema.safeParse({
      name: 'serveHTTP',
      kind: 'method',
      signature: 'func (e *Engine) ServeHTTP(...)',
      startLine: 100,
      endLine: 50,
      exported: true,
    });
    expect(bad.success).toBe(false);
  });

  it('validates RepoAnalysisResultSchema', () => {
    const parsed = RepoAnalysisResultSchema.safeParse({
      owner: 'gin-gonic',
      repo: 'gin',
      normalizedUrl: 'https://github.com/gin-gonic/gin',
      defaultBranch: 'master',
      commitSha: 'abcdef1234567890',
      totalFiles: 120,
      filteredFiles: 45,
      sizeKb: 4200,
      languageSummary: { go: 40, other: 5 },
      manifests: [{ path: 'go.mod', summary: 'module github.com/gin-gonic/gin' }],
      readmeExcerpt: 'Gin is a HTTP web framework written in Go.',
      indexedFiles: [
        {
          path: 'gin.go',
          language: 'go',
          sizeBytes: 12000,
          lineCount: 400,
          score: 18.5,
          scoreReasons: ['role:backend', 'kw:router'],
          symbols: [
            {
              name: 'New',
              kind: 'function',
              signature: 'func New(opts ...OptionFunc) *Engine',
              startLine: 120,
              endLine: 155,
              exported: true,
            },
          ],
          previewSnippet: 'func New(opts ...OptionFunc) *Engine {',
        },
      ],
      repoMap: '# gin-gonic/gin@abcdef1\n## gin.go\n- function New (L120-L155)',
      estimatedRepoMapTokens: 20,
      cached: false,
      analyzedAt: new Date().toISOString(),
    });
    expect(parsed.success).toBe(true);
  });
});
