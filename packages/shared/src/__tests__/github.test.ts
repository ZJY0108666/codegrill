import { describe, expect, it } from 'vitest';
import {
  GitHubUrlValidationError,
  PublicGitHubUrlSchema,
  REPO_LIMITS,
  parsePublicGitHubUrl,
} from '../schemas/github';

describe('parsePublicGitHubUrl', () => {
  it('accepts valid public GitHub repository URLs and normalizes them', () => {
    expect(parsePublicGitHubUrl('https://github.com/vercel/swr')).toEqual({
      owner: 'vercel',
      repo: 'swr',
      normalizedUrl: 'https://github.com/vercel/swr',
    });

    expect(parsePublicGitHubUrl('  https://github.com/gin-gonic/gin.git/  ')).toEqual({
      owner: 'gin-gonic',
      repo: 'gin',
      normalizedUrl: 'https://github.com/gin-gonic/gin',
    });
  });

  it('rejects non-HTTPS, non-github.com hosts, private IPs, and SSRF attempts', () => {
    const invalidUrls = [
      '',
      'http://github.com/vercel/swr',
      'git@github.com:vercel/swr.git',
      'https://gitlab.com/org/repo',
      'https://127.0.0.1/owner/repo',
      'https://169.254.169.254/latest/meta-data',
      'https://github.com:8443/vercel/swr',
      'https://user:pass@github.com/vercel/swr',
      'https://github.com/vercel/swr?tab=readme',
      'https://github.com/vercel/swr#readme',
      'https://github.com/vercel/swr/tree/main',
      'https://github.com/../etc/passwd',
      'https://github.com/owner/repo..evil',
    ];

    for (const url of invalidUrls) {
      expect(() => parsePublicGitHubUrl(url), `expected rejection for: ${url}`).toThrow(
        GitHubUrlValidationError,
      );
    }
  });

  it('works with PublicGitHubUrlSchema and exposes repo limits', () => {
    const parsed = PublicGitHubUrlSchema.parse('https://github.com/pallets/flask/');
    expect(parsed).toBe('https://github.com/pallets/flask');
    expect(REPO_LIMITS.maxSizeKb).toBe(204_800);
    expect(REPO_LIMITS.maxFiles).toBe(10_000);
  });

  it('supports Monorepo tree subpath URLs while blocking traversal segments', () => {
    expect(parsePublicGitHubUrl('https://github.com/vercel/next.js/tree/canary/packages/next/')).toEqual({
      owner: 'vercel',
      repo: 'next.js',
      branch: 'canary',
      subpath: 'packages/next',
      normalizedUrl: 'https://github.com/vercel/next.js/tree/canary/packages/next',
    });

    expect(() =>
      parsePublicGitHubUrl('https://github.com/vercel/swr/tree/main/../secret'),
    ).toThrow(GitHubUrlValidationError);
    expect(() =>
      parsePublicGitHubUrl('https://github.com/vercel/swr/tree/main'),
    ).toThrow(GitHubUrlValidationError);
  });
});
