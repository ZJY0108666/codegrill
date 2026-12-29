import { Injectable } from '@nestjs/common';
import { ErrorCode, REPO_LIMITS } from '@codegrill/shared';
import { validateEnv } from '../../config/env';
import { RepoAnalyzerError } from './repo-analyzer.errors';

export interface GitHubRepoMetadata {
  owner: string;
  repo: string;
  defaultBranch: string;
  sizeKb: number;
  isPrivate: boolean;
}

export interface GitHubTreeEntry {
  path: string;
  type: 'blob' | 'tree' | string;
  size: number;
  sha: string;
}

interface RawRepoResponse {
  private?: boolean;
  size?: number;
  default_branch?: string;
}

interface RawCommitResponse {
  sha?: string;
}

interface RawTreeResponse {
  truncated?: boolean;
  tree?: Array<{
    path?: string;
    type?: string;
    size?: number;
    sha?: string;
  }>;
}

interface RawContentResponse {
  type?: string;
  size?: number;
  encoding?: string;
  content?: string;
}

const GITHUB_API_BASE = 'https://api.github.com';
const REQUEST_TIMEOUT_MS = 12_000;

@Injectable()
export class GitHubClientService {
  private readonly token: string | undefined;

  constructor() {
    const env = validateEnv(process.env);
    this.token = env.GITHUB_TOKEN?.trim() || undefined;
  }

  private buildHeaders(tokenOverride?: string): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'codegrill-analyzer/0.1',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const activeToken = tokenOverride?.trim() || this.token;
    if (activeToken) {
      headers.Authorization = `Bearer ${activeToken}`;
    }
    return headers;
  }

  private async requestJson<T>(apiPath: string, tokenOverride?: string): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const hasUserToken = Boolean(tokenOverride?.trim());
    try {
      const response = await fetch(`${GITHUB_API_BASE}${apiPath}`, {
        method: 'GET',
        headers: this.buildHeaders(tokenOverride),
        signal: controller.signal,
      });

      if (response.status === 401) {
        throw new RepoAnalyzerError(
          ErrorCode.INVALID_REPO_URL,
          hasUserToken
            ? 'GitHub 访问令牌无效或已过期，请检查是否复制完整，或重新生成只读 Fine-grained PAT。'
            : 'GitHub 鉴权失败，请稍后重试。',
          401,
        );
      }

      if (response.status === 404) {
        throw new RepoAnalyzerError(
          ErrorCode.INVALID_REPO_URL,
          hasUserToken
            ? '未找到该仓库或当前令牌未被授权访问此仓库，请确认仓库链接正确且已勾选该仓库（Contents: Read-only）。'
            : '仓库不存在或为私有仓库；若为私有仓库，请展开「私有仓库访问（选填）」填入只读 Fine-grained PAT。',
          404,
        );
      }

      if (response.status === 403 || response.status === 429) {
        const remaining = response.headers.get('x-ratelimit-remaining');
        const resetHeader = response.headers.get('x-ratelimit-reset');
        const resetAt = resetHeader ? new Date(Number(resetHeader) * 1000).toISOString() : undefined;
        if (response.status === 429 || remaining === '0') {
          throw new RepoAnalyzerError(
            ErrorCode.GITHUB_RATE_LIMITED,
            'GitHub 接口访问配额暂时受限，请稍后片刻再试。',
            429,
            resetAt ? { resetAt } : undefined,
          );
        }
        throw new RepoAnalyzerError(
          ErrorCode.INVALID_REPO_URL,
          hasUserToken
            ? '该 GitHub 令牌缺少访问权限，请确认已勾选目标仓库并授予 Contents: Read-only 权限。'
            : '无权访问该 GitHub 仓库；若为私有仓库，请展开「私有仓库访问（选填）」填入只读 Fine-grained PAT。',
          403,
        );
      }

      if (!response.ok) {
        throw new RepoAnalyzerError(
          ErrorCode.INTERNAL_ERROR,
          `GitHub API 响应异常（HTTP ${response.status}）。`,
          502,
          { status: response.status },
        );
      }

      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof RepoAnalyzerError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new RepoAnalyzerError(
          ErrorCode.INTERNAL_ERROR,
          '请求 GitHub API 超时，请稍后重试。',
          504,
        );
      }
      throw new RepoAnalyzerError(
        ErrorCode.INTERNAL_ERROR,
        '无法连接到 GitHub API，请检查网络环境。',
        502,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async getRepoMetadata(
    owner: string,
    repo: string,
    tokenOverride?: string,
  ): Promise<GitHubRepoMetadata> {
    const data = await this.requestJson<RawRepoResponse>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      tokenOverride,
    );

    if (data.private && !tokenOverride?.trim()) {
      throw new RepoAnalyzerError(
        ErrorCode.INVALID_REPO_URL,
        '该仓库为私有仓库，请展开「私有仓库访问（选填）」提供你自己的只读 Fine-grained PAT 后再试。',
        403,
      );
    }

    const sizeKb = Number(data.size ?? 0);
    if (sizeKb > REPO_LIMITS.maxSizeKb) {
      throw new RepoAnalyzerError(
        ErrorCode.REPO_TOO_LARGE,
        `仓库体积为 ${Math.round(sizeKb / 1024)}MB，超出限制（≤ ${REPO_LIMITS.maxSizeKb / 1024}MB）。`,
        413,
        { sizeKb, maxSizeKb: REPO_LIMITS.maxSizeKb },
      );
    }

    return {
      owner,
      repo,
      defaultBranch: data.default_branch || 'main',
      sizeKb,
      isPrivate: Boolean(data.private),
    };
  }

  async getDefaultBranchSha(
    owner: string,
    repo: string,
    branch: string,
    tokenOverride?: string,
  ): Promise<string> {
    const data = await this.requestJson<RawCommitResponse>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(branch)}`,
      tokenOverride,
    );
    if (!data.sha || data.sha.length < 7) {
      throw new RepoAnalyzerError(
        ErrorCode.INTERNAL_ERROR,
        '无法获取默认分支的最新 commit SHA。',
        502,
      );
    }
    return data.sha;
  }

  async getRecursiveTree(
    owner: string,
    repo: string,
    commitSha: string,
    tokenOverride?: string,
  ): Promise<GitHubTreeEntry[]> {
    const data = await this.requestJson<RawTreeResponse>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(commitSha)}?recursive=1`,
      tokenOverride,
    );

    const blobs: GitHubTreeEntry[] = (data.tree ?? [])
      .filter(
        (item): item is { path: string; type: string; size?: number; sha?: string } =>
          typeof item.path === 'string' && item.type === 'blob',
      )
      .map((item) => ({
        path: item.path,
        type: 'blob',
        size: Number(item.size ?? 0),
        sha: item.sha ?? '',
      }));

    if (data.truncated || blobs.length > REPO_LIMITS.maxFiles) {
      throw new RepoAnalyzerError(
        ErrorCode.REPO_TOO_LARGE,
        `仓库文件总数超过限制（≤ ${REPO_LIMITS.maxFiles} 个文件），请改用核心子项目。`,
        413,
        { fileCount: blobs.length, maxFiles: REPO_LIMITS.maxFiles, truncated: Boolean(data.truncated) },
      );
    }

    return blobs;
  }

  async getFileContent(
    owner: string,
    repo: string,
    filePath: string,
    ref: string,
    tokenOverride?: string,
  ): Promise<string | null> {
    const encodedPath = filePath
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');

    const data = await this.requestJson<RawContentResponse>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`,
      tokenOverride,
    );

    if (data.type !== 'file' || typeof data.content !== 'string') {
      return null;
    }

    if ((data.size ?? 0) > REPO_LIMITS.maxFileBytes) {
      return null;
    }

    if (data.encoding === 'base64') {
      return Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8');
    }

    return data.content;
  }

  async getRecentHotPaths(
    owner: string,
    repo: string,
    branch: string,
    tokenOverride?: string,
  ): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    try {
      const commits = await this.requestJson<Array<{ sha?: string }>>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?sha=${encodeURIComponent(branch)}&per_page=5`,
        tokenOverride,
      );
      const shas = commits
        .map((c) => c.sha)
        .filter((sha): sha is string => typeof sha === 'string' && sha.length >= 7)
        .slice(0, 2);

      for (const sha of shas) {
        const detail = await this.requestJson<{
          files?: Array<{ filename?: string }>;
        }>(
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(sha)}`,
          tokenOverride,
        );
        for (const f of detail.files ?? []) {
          if (f.filename) {
            counts[f.filename] = (counts[f.filename] ?? 0) + 1;
          }
        }
      }
    } catch {
      // Git churn is best-effort and must never block repository analysis.
    }
    return counts;
  }
}
