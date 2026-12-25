import type { ErrorCodeType } from '@codegrill/shared';

export class RepoAnalyzerError extends Error {
  public readonly code: ErrorCodeType;
  public readonly httpStatus: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: ErrorCodeType,
    message: string,
    httpStatus: number,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'RepoAnalyzerError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}
