import { CanActivate, ExecutionContext, HttpException, Injectable, Optional } from '@nestjs/common';
import type { Request } from 'express';
import { ErrorCode, type ApiErrorPayload } from '@codegrill/shared';
import { TelemetryService } from '../observability/telemetry.service';
import { RateLimitService } from './rate-limit.service';

export function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return req.ip || 'unknown';
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly rateLimit: RateLimitService,
    @Optional() private readonly telemetry?: TelemetryService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const clientIp = extractClientIp(req);
    const decision = await this.rateLimit.consumeInterviewQuota(clientIp);

    if (!decision.allowed) {
      this.telemetry?.recordRateLimitBlocked();
      const payload: ApiErrorPayload = {
        code: ErrorCode.QUOTA_EXCEEDED,
        message: decision.reason ?? '请求过于频繁，已触发配额限制。',
      };
      throw new HttpException(payload, decision.failClosed ? 503 : 429);
    }

    return true;
  }
}
