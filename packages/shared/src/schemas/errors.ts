export const ErrorCode = {
  INVALID_REPO_URL: 'INVALID_REPO_URL',
  REPO_TOO_LARGE: 'REPO_TOO_LARGE',
  GITHUB_RATE_LIMITED: 'GITHUB_RATE_LIMITED',
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
  EVIDENCE_VERIFICATION_FAILED: 'EVIDENCE_VERIFICATION_FAILED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCodeType = (typeof ErrorCode)[keyof typeof ErrorCode];

export interface ApiErrorPayload {
  code: ErrorCodeType;
  message: string;
  details?: Record<string, unknown>;
}
