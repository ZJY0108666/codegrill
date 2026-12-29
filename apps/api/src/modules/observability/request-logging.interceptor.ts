import crypto from 'node:crypto';
import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';
import { redactSecrets } from '../../common/secret-redactor';

@Injectable()
export class RequestLoggingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const incomingId = req.headers['x-request-id'];
    const requestId =
      typeof incomingId === 'string' && incomingId.trim()
        ? incomingId.trim().slice(0, 64)
        : crypto.randomUUID();
    res.setHeader('x-request-id', requestId);

    const start = Date.now();
    const method = req.method;
    const reqPath = redactSecrets(req.originalUrl?.split('?')[0] ?? req.url);

    const emit = (level: 'info' | 'warn' | 'error', statusCode: number, errorCode?: string) => {
      const line = JSON.stringify({
        ts: new Date().toISOString(),
        level,
        requestId,
        method,
        path: reqPath,
        statusCode,
        durationMs: Date.now() - start,
        ...(errorCode ? { errorCode: redactSecrets(errorCode) } : {}),
      });
      if (level === 'error') {
        console.error(line);
      } else {
        console.log(line);
      }
    };

    return next.handle().pipe(
      tap({
        next: () => {
          emit('info', res.statusCode);
        },
        error: (err: unknown) => {
          if (err instanceof HttpException) {
            const status = err.getStatus();
            const body = err.getResponse() as { code?: string } | string;
            const code = typeof body === 'object' && body !== null ? body.code : undefined;
            emit(status >= 500 ? 'error' : 'warn', status, code);
          } else {
            emit('error', 500, 'INTERNAL_ERROR');
          }
        },
      }),
    );
  }
}
