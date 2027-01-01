import { describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '@codegrill/shared';
import { GitHubClientService } from '../github-client.service';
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
    const fpIds = (first.techStackFingerprints ?? []).map((f) => f.id);
    expect(fpIds).toContain('react');
    expect(fpIds).toContain('typescript_node');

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

  it('skips shared cache completely for private repos or requests carrying a user PAT', async () => {
    const github = createMockGitHubClient();
    vi.mocked(github.getRepoMetadata).mockResolvedValueOnce({
      owner: 'acme',
      repo: 'private-core',
      defaultBranch: 'main',
      sizeKb: 1_000,
      isPrivate: true,
    });
    const cache = new RepoCacheService();
    const getSpy = vi.spyOn(cache, 'get');
    const setSpy = vi.spyOn(cache, 'set');
    const service = new RepoAnalyzerService(github, cache);
    const syntheticPat = ['github', 'pat', '11PRIVATE22TOKEN33VALUE44'].join('_');

    const result = await service.analyze(
      {
        repoUrl: 'https://github.com/acme/private-core',
        jdText: '负责核心私有服务端架构与并发一致性设计，熟悉 TypeScript。',
        targetRole: 'backend',
      },
      undefined,
      syntheticPat,
    );

    expect(result.isPrivateRepo).toBe(true);
    expect(result.cached).toBe(false);
    expect(getSpy).not.toHaveBeenCalled();
    expect(setSpy).not.toHaveBeenCalled();
    expect(github.getRepoMetadata).toHaveBeenCalledWith('acme', 'private-core', syntheticPat);
    expect(github.getRecursiveTree).toHaveBeenCalledWith(
      'acme',
      'private-core',
      'abc1234567890def',
      syntheticPat,
    );
    expect(JSON.stringify(result)).not.toContain(syntheticPat);
  });

  it('GitHubClientService enforces PAT requirements and maps 401/403 cleanly without leaking token', async () => {
    const client = new GitHubClientService();
    const syntheticPat = ['github', 'pat', '11CHECK22STATUS33CODES44'].join('_');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // Private repo without user PAT -> 403
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ private: true, size: 100, default_branch: 'main' }), {
        status: 200,
      }),
    );
    await expect(client.getRepoMetadata('acme', 'secret')).rejects.toMatchObject({
      httpStatus: 403,
    });

    // Private repo with user PAT -> succeeds and sends Authorization header
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ private: true, size: 100, default_branch: 'main' }), {
        status: 200,
      }),
    );
    const meta = await client.getRepoMetadata('acme', 'secret', syntheticPat);
    expect(meta.isPrivate).toBe(true);
    const sentHeaders = (fetchSpy.mock.calls[1]?.[1]?.headers ?? {}) as Record<string, string>;
    expect(sentHeaders.Authorization).toBe(`Bearer ${syntheticPat}`);

    // 401 with PAT -> friendly error, no token echo
    fetchSpy.mockResolvedValueOnce(new Response('{}', { status: 401 }));
    try {
      await client.getRepoMetadata('acme', 'secret', syntheticPat);
      expect.fail('Expected 401');
    } catch (err) {
      expect(err).toMatchObject({ httpStatus: 401 });
      expect((err as Error).message).toContain('无效或已过期');
      expect((err as Error).message).not.toContain(syntheticPat);
    }

    // 403 (non-rate-limit) with PAT -> Contents: Read-only guidance, no token echo
    fetchSpy.mockResolvedValueOnce(
      new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '4999' } }),
    );
    try {
      await client.getRepoMetadata('acme', 'secret', syntheticPat);
      expect.fail('Expected 403');
    } catch (err) {
      expect(err).toMatchObject({ httpStatus: 403 });
      expect((err as Error).message).toContain('Contents: Read-only');
      expect((err as Error).message).not.toContain(syntheticPat);
    }

    fetchSpy.mockRestore();
  });

  it('falls back to sample snapshot for featured demo repo when anonymous GitHub quota is rate-limited', async () => {
    const github = createMockGitHubClient();
    vi.mocked(github.getRepoMetadata).mockRejectedValueOnce(
      new RepoAnalyzerError(ErrorCode.GITHUB_RATE_LIMITED, 'rate limited', 429),
    );
    const cache = new RepoCacheService();
    const service = new RepoAnalyzerService(github, cache);

    const result = await service.analyze({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端核心架构设计与性能优化，深入理解 React Hooks 与请求去重。',
      targetRole: 'frontend',
    });

    expect(result.owner).toBe('vercel');
    expect(result.repo).toBe('swr');
    expect(result.indexedFiles.length).toBeGreaterThan(0);
    expect(result.repoMap).toContain('vercel/swr');
  });

  it('evicts oldest entries from RepoCacheService memory map past 100 entries', async () => {
    const cache = new RepoCacheService();
    for (let i = 0; i < 105; i += 1) {
      await cache.set(`key-${i}`, { i }, 300);
    }
    expect(await cache.get('key-0')).toBeNull();
    expect(await cache.get<{ i: number }>('key-104')).toEqual({ i: 104 });
  });
});
