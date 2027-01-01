import { describe, expect, it } from 'vitest';
import { ErrorCode } from '@codegrill/shared';
import {
  formatApiError,
  formatNetworkError,
  sanitizeErrorMessage,
} from '../lib/error-messages';

describe('error-messages helper', () => {
  it('returns user-friendly network errors without dev commands or internal terms', () => {
    const contexts = ['interview', 'analyze', 'history', 'session', 'stream', 'share'] as const;
    for (const ctx of contexts) {
      const msg = formatNetworkError(ctx);
      expect(msg.length).toBeGreaterThan(5);
      expect(msg).not.toMatch(/pnpm|localhost|127\.0\.0\.1|后端|API_BASE_URL/i);
    }
    expect(formatNetworkError('stream')).toContain('你的回答已保留');
  });

  it('sanitizes internal engineering terms and version tags from raw messages', () => {
    expect(sanitizeErrorMessage('请先运行 pnpm dev:api 启动后端服务')).toBe(
      '服务暂时遇到异常，请稍后重试。',
    );
    expect(sanitizeErrorMessage('请配置服务端 GITHUB_TOKEN 后重试')).toBe(
      '服务暂时遇到异常，请稍后重试。',
    );
    expect(sanitizeErrorMessage('v1.0 仅支持公开 GitHub 仓库')).toBe('仅支持公开 GitHub 仓库');
    expect(sanitizeErrorMessage('无法访问 http://localhost:3001')).toBe(
      '服务暂时遇到异常，请稍后重试。',
    );
    expect(sanitizeErrorMessage('Repo Map 超过 4000 tokens')).toBe(
      '服务暂时遇到异常，请稍后重试。',
    );
    const syntheticPat = ['github', 'pat', '11FRONT22MASK33TEST44'].join('_');
    expect(sanitizeErrorMessage(`令牌错误：Bearer ${syntheticPat}`)).not.toContain(syntheticPat);
    expect(sanitizeErrorMessage(`令牌错误：Bearer ${syntheticPat}`)).toContain('[REDACTED]');
  });

  it('maps API error codes and HTTP statuses cleanly', () => {
    expect(
      formatApiError(
        { code: ErrorCode.GITHUB_RATE_LIMITED, message: '请配置服务端 GITHUB_TOKEN' },
        429,
      ),
    ).toBe('GitHub 访问配额暂时受限，请稍等片刻后重试。');

    const futureReset = new Date(Date.now() + 20 * 60_000);
    const expectedHh = String(futureReset.getHours()).padStart(2, '0');
    const expectedMm = String(futureReset.getMinutes()).padStart(2, '0');
    expect(
      formatApiError(
        { code: ErrorCode.GITHUB_RATE_LIMITED, message: 'rate limit' },
        429,
        '解析仓库',
        { resetAt: futureReset.toISOString() },
      ),
    ).toContain(`预计 ${expectedHh}:${expectedMm} 恢复`);

    expect(
      formatApiError({ code: ErrorCode.NOT_FOUND, message: '' }, 404, '加载会话'),
    ).toBe('未找到对应内容或会话已过期。');

    expect(
      formatApiError(
        { code: ErrorCode.QUOTA_EXCEEDED, message: '今日配额已用完，请明日再试。' },
        429,
      ),
    ).toBe('今日配额已用完，请明日再试。');

    expect(formatApiError(null, 502, '解析仓库')).toBe('解析仓库失败（HTTP 502），请稍后重试。');
  });
});
