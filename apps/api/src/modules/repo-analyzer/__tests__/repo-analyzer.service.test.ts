import { describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '@codegrill/shared';
import type { GitHubClientService } from '../github-client.service';
import { RepoAnalyzerError } from '../repo-analyzer.errors';
import { RepoAnalyzerService } from '../repo-analyzer.service';
import { RepoCacheService } from '../repo-cache.service';

function createMockGitHubClient() {
  return {
    getRepoMetadata: vi.fn().mockResolvedValue({
      owner: 'vercel',
      repo: 'swr',
      defaultBranch: 'main',
      sizeKb: 3_200,
      isPrivate: false,
    }),
    getDefaultBranchSha: vi.fn().mockResolvedValue('abc1234567890def'),
    getRecursiveTree: vi.fn().mockResolvedValue([
      { path: 'README.md', type: 'blob', size: 1200, sha: 'r1' },
      { path: 'package.json', type: 'blob', size: 500, sha: 'p1' },
      { path: 'src/cache.ts', type: 'blob', size: 2200, sha: 'c1' },
      { path: 'src/cache.test.ts', type: 'blob', size: 1800, sha: 't1' },
    ]),
    getFileContent: vi.fn(async (_owner: string, _repo: string, filePath: string) => {
      if (filePath === 'README.md') return '# SWR\nReact Hooks for Data Fetching.';
      if (filePath === 'package.json') {
        return JSON.stringify({ name: 'swr', dependencies: { react: '^19.0.0' } });
      }
      if (filePath === 'src/cache.ts') {
        return 'export function getCache(key: string): string {\n  return key;\n}\n';
      }
      return '';
    }),
  } as unknown as GitHubClientService;
}

describe('RepoAnalyzerService', () => {
  it('runs the full 4-stage pipeline and hits cache on the second call', async () => {
    const github = createMockGitHubClient();
    const cache = new RepoCacheService();
    const service = new RepoAnalyzerService(github, cache);

    const input = {
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构与 React Hooks 性能优化，熟悉 TypeScript。',
      targetRole: 'frontend',
    };

    const first = await service.analyze(input);
    expect(first.cached).toBe(false);
    expect(first.owner).toBe('vercel');
    expect(first.repo).toBe('swr');
    expect(first.indexedFiles[0]?.path).toBe('src/cache.ts');
    expect(first.indexedFiles[0]?.symbols[0]?.name).toBe('getCache');
    expect(first.estimatedRepoMapTokens).toBeGreaterThan(0);
    expect(first.estimatedRepoMapTokens).toBeLessThanOrEqual(4_000);

    const fileCallsAfterFirst = vi.mocked(github.getFileContent).mock.calls.length;
    expect(fileCallsAfterFirst).toBe(4); // README + package.json + cache.ts + penalized cache.test.ts

    const second = await service.analyze(input);
    expect(second.cached).toBe(true);
    expect(github.getRecursiveTree).toHaveBeenCalledTimes(1);
    expect(github.getFileContent).toHaveBeenCalledTimes(fileCallsAfterFirst);
  });

  it('rejects invalid repository URLs before hitting GitHub API', async () => {
    const github = createMockGitHubClient();
    const cache = new RepoCacheService();
    const service = new RepoAnalyzerService(github, cache);

    await expect(
      service.analyze({
        repoUrl: 'https://127.0.0.1/internal/repo',
        jdText: '负责后端服务开发与接口性能优化，熟悉 Go/Node。',
        targetRole: 'backend',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.INVALID_REPO_URL,
      httpStatus: 400,
    });
    expect(github.getRepoMetadata).not.toHaveBeenCalled();
  });

  it('propagates REPO_TOO_LARGE and GITHUB_RATE_LIMITED errors', async () => {
    const githubTooLarge = createMockGitHubClient();
    vi.mocked(githubTooLarge.getRepoMetadata).mockRejectedValueOnce(
      new RepoAnalyzerError(ErrorCode.REPO_TOO_LARGE, 'too large', 413),
    );
    const service1 = new RepoAnalyzerService(githubTooLarge, new RepoCacheService());
    await expect(
      service1.analyze({
        repoUrl: 'https://github.com/org/huge',
        jdText: '负责大型仓库开发与架构设计，熟悉 TypeScript。',
        targetRole: 'fullstack',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.REPO_TOO_LARGE,
      httpStatus: 413,
    });

    const githubRateLimited = createMockGitHubClient();
    vi.mocked(githubRateLimited.getRepoMetadata).mockRejectedValueOnce(
      new RepoAnalyzerError(ErrorCode.GITHUB_RATE_LIMITED, 'rate limited', 429),
    );
    const service2 = new RepoAnalyzerService(githubRateLimited, new RepoCacheService());
    await expect(
      service2.analyze({
        repoUrl: 'https://github.com/org/repo',
        jdText: '负责大型仓库开发与架构设计，熟悉 TypeScript。',
        targetRole: 'fullstack',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.GITHUB_RATE_LIMITED,
      httpStatus: 429,
    });
  });

  it('rejects doc-only or empty repos with 422 UNSUPPORTED_REPO', async () => {
    const githubEmpty = createMockGitHubClient();
    vi.mocked(githubEmpty.getRecursiveTree).mockResolvedValueOnce([
      { path: 'README.md', type: 'blob', size: 300, sha: 'r1' },
    ]);
    const service = new RepoAnalyzerService(githubEmpty, new RepoCacheService());
    await expect(
      service.analyze({
        repoUrl: 'https://github.com/org/docs-only',
        jdText: '负责前端开发与工程化架构设计，熟悉 TypeScript。',
        targetRole: 'frontend',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.UNSUPPORTED_REPO,
      httpStatus: 422,
    });
  });

  it('filters recursive tree entries to the requested Monorepo subpath while preserving root README and manifest', async () => {
    const github = createMockGitHubClient();
    vi.mocked(github.getRecursiveTree).mockResolvedValueOnce([
      { path: 'README.md', type: 'blob', size: 800, sha: 'r1' },
      { path: 'package.json', type: 'blob', size: 400, sha: 'p1' },
      { path: 'packages/core/cache.ts', type: 'blob', size: 1500, sha: 'c1' },
      { path: 'packages/other/ignore.ts', type: 'blob', size: 1500, sha: 'o1' },
    ]);
    vi.mocked(github.getFileContent).mockImplementation(
      async (_owner: string, _repo: string, filePath: string) => {
        if (filePath === 'README.md') return '# Monorepo';
        if (filePath === 'package.json') return JSON.stringify({ name: 'mono' });
        if (filePath === 'packages/core/cache.ts') {
          return 'export function readCoreCache(k: string) { return k; }\n';
        }
        return '';
      },
    );

    const service = new RepoAnalyzerService(github, new RepoCacheService());
    const result = await service.analyze({
      repoUrl: 'https://github.com/vercel/swr/tree/canary/packages/core',
      jdText: '负责前端缓存核心库设计与性能优化，深入理解 TypeScript。',
      targetRole: 'frontend',
    });

    expect(result.defaultBranch).toBe('canary');
    expect(result.subpath).toBe('packages/core');
    expect(result.indexedFiles.map((f) => f.path)).toEqual(['packages/core/cache.ts']);
  });
});
