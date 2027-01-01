import { ErrorCode, type ApiErrorPayload } from '@codegrill/shared';

export type ErrorContext = 'interview' | 'analyze' | 'history' | 'session' | 'stream' | 'share';

const INTERNAL_LEAK_REGEX =
  /pnpm\s+dev|localhost:\d+|127\.0\.0\.1|GITHUB_TOKEN|NEXT_PUBLIC_|启动后端|后端服务|Repo Map/i;

const SECRET_REDACTION_REGEX =
  /(?:github_pat_[A-Za-z0-9_]{10,}|gh[pousr]_[A-Za-z0-9]{10,}|Bearer\s+[A-Za-z0-9._-]{12,})/gi;

const VERSION_TAG_REGEX = /\bv\d+\.\d+\s*/gi;

export function sanitizeErrorMessage(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const redacted = trimmed.replace(SECRET_REDACTION_REGEX, '[REDACTED]');
  if (INTERNAL_LEAK_REGEX.test(redacted)) {
    return '服务暂时遇到异常，请稍后重试。';
  }
  return redacted.replace(VERSION_TAG_REGEX, '').trim();
}

export function formatNetworkError(context: ErrorContext = 'interview'): string {
  if (context === 'stream') {
    return '连接意外中断，你的回答已保留，请点击重试继续。';
  }
  if (context === 'share') {
    return '无法连接到服务，请检查网络后重试。';
  }
  return '服务暂时不可达，请检查网络连接后重试。';
}

export function formatApiError(
  payload: Pick<ApiErrorPayload, 'code' | 'message'> | null | undefined,
  httpStatus: number,
  fallbackAction = '请求处理',
  details?: Record<string, unknown>,
): string {
  if (payload?.code === ErrorCode.GITHUB_RATE_LIMITED) {
    const rawResetAt = details?.resetAt;
    if (typeof rawResetAt === 'string' && rawResetAt.trim()) {
      const parsed = new Date(rawResetAt);
      if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now()) {
        const hh = String(parsed.getHours()).padStart(2, '0');
        const mm = String(parsed.getMinutes()).padStart(2, '0');
        return `GitHub 访问配额暂时受限，预计 ${hh}:${mm} 恢复（或展开上方「私有仓库访问」填入只读 PAT 立即继续）。`;
      }
    }
    return 'GitHub 访问配额暂时受限，请稍等片刻后重试。';
  }
  if (payload?.code === ErrorCode.QUOTA_EXCEEDED) {
    return sanitizeErrorMessage(payload.message) || '今日使用次数已达上限，请明天再来。';
  }
  if (payload?.code === ErrorCode.NOT_FOUND || httpStatus === 404) {
    return sanitizeErrorMessage(payload?.message ?? '') || '未找到对应内容或会话已过期。';
  }

  const cleaned = payload?.message ? sanitizeErrorMessage(payload.message) : '';
  if (cleaned) return cleaned;
  return `${fallbackAction}失败（HTTP ${httpStatus}），请稍后重试。`;
}
