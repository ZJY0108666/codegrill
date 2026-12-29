import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ErrorCode, type ApiErrorPayload } from '@codegrill/shared';
import { RepoAnalyzerError } from '../modules/repo-analyzer/repo-analyzer.errors';
import { redactSecrets } from './secret-redactor';

interface BodyParserError {
  status?: number;
  type?: string;
  message?: string;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();

    if (res.headersSent || res.writableEnded) {
      return;
    }

    const headerReqId = res.getHeader('x-request-id') ?? req.headers['x-request-id'];
    const requestId = typeof headerReqId === 'string' && headerReqId.trim() ? headerReqId : undefined;
    const timestamp = new Date().toISOString();

    let status = 500;
    let payload: ApiErrorPayload = {
      code: ErrorCode.INTERNAL_ERROR,
      message: '服务暂时遇到异常，请稍后重试。',
      ...(requestId ? { requestId } : {}),
      timestamp,
    };

    if (exception instanceof RepoAnalyzerError) {
      status = exception.httpStatus;
      payload = {
        code: exception.code,
        message: exception.message,
        ...(requestId ? { requestId } : {}),
        timestamp,
        ...(exception.details ? { details: exception.details } : {}),
      };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'object' && body !== null) {
        const obj = body as { code?: ApiErrorPayload['code']; message?: string | string[]; details?: Record<string, unknown> };
        const message = Array.isArray(obj.message) ? obj.message.join('; ') : (obj.message ?? '请求处理失败。');
        payload = {
          code: obj.code ?? (status === 404 ? ErrorCode.NOT_FOUND : ErrorCode.INTERNAL_ERROR),
          message,
          ...(requestId ? { requestId } : {}),
          timestamp,
          ...(obj.details ? { details: obj.details } : {}),
        };
      } else {
        payload = {
          code: status === 404 ? ErrorCode.NOT_FOUND : ErrorCode.INTERNAL_ERROR,
          message: String(body),
          ...(requestId ? { requestId } : {}),
          timestamp,
        };
      }
    } else if (typeof exception === 'object' && exception !== null) {
      const err = exception as BodyParserError;
      if (err.status === 413 || err.type === 'entity.too.large') {
        status = 413;
        payload = {
          code: ErrorCode.PAYLOAD_TOO_LARGE,
          message: '请求体过大（上限 64KB），请精简提交内容。',
          ...(requestId ? { requestId } : {}),
          timestamp,
        };
      } else if (err.status === 400 && err.type === 'entity.parse.failed') {
        status = 400;
        payload = {
          code: ErrorCode.INVALID_REPO_URL,
          message: '请求 JSON 格式不合法。',
          ...(requestId ? { requestId } : {}),
          timestamp,
        };
      }
    }

    payload.message = redactSecrets(payload.message);

    if (status >= 500) {
      console.error(
        JSON.stringify({
          ts: timestamp,
          level: 'error',
          event: 'UNHANDLED_EXCEPTION',
          requestId,
          method: req.method,
          path: redactSecrets(req.originalUrl?.split('?')[0] ?? req.url),
          status,
          errorName: exception instanceof Error ? exception.name : typeof exception,
        }),
      );
    }

    res.status(status).json(payload);
  }
}
