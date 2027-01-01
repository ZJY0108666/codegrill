export const ErrorCode = {
  INVALID_REPO_URL: 'INVALID_REPO_URL',
  REPO_TOO_LARGE: 'REPO_TOO_LARGE',
  UNSUPPORTED_REPO: 'UNSUPPORTED_REPO',
  GITHUB_RATE_LIMITED: 'GITHUB_RATE_LIMITED',
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
  SESSION_BUSY: 'SESSION_BUSY',
  SESSION_INVALID_STATE: 'SESSION_INVALID_STATE',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  NOT_FOUND: 'NOT_FOUND',
  EVIDENCE_VERIFICATION_FAILED: 'EVIDENCE_VERIFICATION_FAILED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCodeType = (typeof ErrorCode)[keyof typeof ErrorCode];

export interface ApiErrorPayload {
  code: ErrorCodeType;
  message: string;
  requestId?: string;
  timestamp?: string;
  details?: Record<string, unknown>;
}
