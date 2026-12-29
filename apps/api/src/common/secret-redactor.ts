import { ErrorCode } from '@codegrill/shared';
import { RepoAnalyzerError } from '../modules/repo-analyzer/repo-analyzer.errors';

const GITHUB_PAT_PATTERN = /^(?:github_pat_[A-Za-z0-9_]{20,240}|gh[pousr]_[A-Za-z0-9]{20,240})$/;

const SECRET_REDACTION_PATTERNS: RegExp[] = [
  /\b(?:github_pat_[A-Za-z0-9_]{10,}|gh[pousr]_[A-Za-z0-9]{10,})\b/g,
  /\bsk-[A-Za-z0-9]{16,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{12,}/gi,
  /postgres(?:ql)?:\/\/[^\s'"]+/gi,
];

export function redactSecrets(input: string): string {
  let output = input;
  for (const pattern of SECRET_REDACTION_PATTERNS) {
    output = output.replace(pattern, '[REDACTED]');
  }
  return output;
}

export function parseOptionalGitHubPat(rawHeader?: string | string[]): string | undefined {
  if (rawHeader === undefined) return undefined;
  if (Array.isArray(rawHeader)) {
    throw new RepoAnalyzerError(
      ErrorCode.INVALID_REPO_URL,
      'GitHub 访问令牌请求头格式不正确，请只传递单个令牌。',
      400,
    );
  }
  const trimmed = rawHeader.trim();
  if (!trimmed) return undefined;
  if (/\s/.test(trimmed) || !GITHUB_PAT_PATTERN.test(trimmed)) {
    throw new RepoAnalyzerError(
      ErrorCode.INVALID_REPO_URL,
      'GitHub 访问令牌格式不正确，请粘贴完整的只读 Fine-grained PAT（以 github_pat_ 开头）或经典 PAT。',
      400,
    );
  }
  return trimmed;
}
