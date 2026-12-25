import { z } from 'zod';
import { ErrorCode } from './errors';

export const REPO_LIMITS = {
  maxSizeKb: 204_800, // 200 MB
  maxFiles: 10_000,
  maxFileBytes: 512_000, // 500 KB per file
  maxRepoMapTokens: 4_000,
  maxTurnContextTokens: 16_000,
} as const;

const GITHUB_PUBLIC_REPO_REGEX =
  /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/;

const GITHUB_MONOREPO_SUBPATH_REGEX =
  /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/tree\/([A-Za-z0-9_.-]+)\/(.+?)\/?$/;

const SAFE_SEGMENT_REGEX = /^(?!\.\.?$)[A-Za-z0-9_.-]+$/;

export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  normalizedUrl: string;
  branch?: string;
  subpath?: string;
}

export class GitHubUrlValidationError extends Error {
  public readonly code = ErrorCode.INVALID_REPO_URL;

  constructor(message: string) {
    super(message);
    this.name = 'GitHubUrlValidationError';
  }
}

/**
 * Strictly validates and normalizes a public GitHub repository URL.
 * Blocks non-HTTPS protocols, non-github.com hosts, private IPs, query/hash smuggling,
 * path traversal segments, and extra path segments.
 */
export function parsePublicGitHubUrl(rawUrl: string): ParsedGitHubRepo {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new GitHubUrlValidationError('GitHub 仓库链接不能为空。');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    throw new GitHubUrlValidationError('请输入有效的 HTTPS GitHub 仓库链接。');
  }

  if (parsedUrl.protocol !== 'https:') {
    throw new GitHubUrlValidationError('仅支持 HTTPS 协议的公开 GitHub 仓库链接。');
  }

  if (parsedUrl.hostname !== 'github.com' || parsedUrl.port !== '') {
    throw new GitHubUrlValidationError('仅允许 github.com 域名下的公开仓库。');
  }

  if (parsedUrl.username || parsedUrl.password) {
    throw new GitHubUrlValidationError('仓库链接不允许包含账号凭据。');
  }

  if (parsedUrl.search || parsedUrl.hash) {
    throw new GitHubUrlValidationError('请提供纯净的仓库根地址（不包含查询参数或锚点）。');
  }

  const match = GITHUB_PUBLIC_REPO_REGEX.exec(trimmed);
  if (match) {
    const owner = match[1];
    const repo = match[2];
    if (!owner || !repo || !SAFE_SEGMENT_REGEX.test(owner) || !SAFE_SEGMENT_REGEX.test(repo)) {
      throw new GitHubUrlValidationError('仓库 owner 或 repo 名称包含非法字符。');
    }

    if (owner.includes('..') || repo.includes('..')) {
      throw new GitHubUrlValidationError('仓库名称不允许包含路径穿越序列（..）。');
    }

    return {
      owner,
      repo,
      normalizedUrl: `https://github.com/${owner}/${repo}`,
    };
  }

  const treeMatch = GITHUB_MONOREPO_SUBPATH_REGEX.exec(trimmed);
  if (treeMatch) {
    const owner = treeMatch[1];
    const repo = treeMatch[2];
    const branch = treeMatch[3];
    const rawSubpath = treeMatch[4];
    if (
      !owner ||
      !repo ||
      !branch ||
      !rawSubpath ||
      !SAFE_SEGMENT_REGEX.test(owner) ||
      !SAFE_SEGMENT_REGEX.test(repo) ||
      !SAFE_SEGMENT_REGEX.test(branch)
    ) {
      throw new GitHubUrlValidationError('仓库链接、分支名或子目录包含非法字符。');
    }

    if (owner.includes('..') || repo.includes('..') || branch.includes('..')) {
      throw new GitHubUrlValidationError('仓库链接不允许包含路径穿越序列（..）。');
    }

    const segments = rawSubpath.split('/').filter(Boolean);
    if (segments.length === 0) {
      throw new GitHubUrlValidationError(
        'Monorepo 子目录链接必须指定具体目录，例如 .../tree/main/packages/core。',
      );
    }
    for (const seg of segments) {
      if (!SAFE_SEGMENT_REGEX.test(seg) || seg.includes('..')) {
        throw new GitHubUrlValidationError('子目录路径包含非法字符或路径穿越序列（..）。');
      }
    }
    const subpath = segments.join('/');
    return {
      owner,
      repo,
      branch,
      subpath,
      normalizedUrl: `https://github.com/${owner}/${repo}/tree/${branch}/${subpath}`,
    };
  }

  throw new GitHubUrlValidationError(
    '仅支持标准格式：https://github.com/<owner>/<repo> 或 .../tree/<branch>/<subpath>。',
  );
}

export const PublicGitHubUrlSchema = z.string().transform((value, ctx) => {
  try {
    return parsePublicGitHubUrl(value).normalizedUrl;
  } catch (err) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: err instanceof Error ? err.message : '非法的 GitHub 仓库链接。',
    });
    return z.NEVER;
  }
});
