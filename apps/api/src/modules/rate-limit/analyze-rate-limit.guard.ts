import { CanActivate, ExecutionContext, HttpException, Injectable, Optional } from '@nestjs/common';
import type { Request } from 'express';
import { ErrorCode, type ApiErrorPayload } from '@codegrill/shared';
import { TelemetryService } from '../observability/telemetry.service';
import { extractClientIp } from './rate-limit.guard';
import { RateLimitService } from './rate-limit.service';

@Injectable()
export class AnalyzeRateLimitGuard implements CanActivate {
  constructor(
    private readonly rateLimit: RateLimitService,
    @Optional() private readonly telemetry?: TelemetryService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const clientIp = extractClientIp(req);
    const decision = await this.rateLimit.consumeAnalyzeQuota(clientIp);

    if (!decision.allowed) {
      this.telemetry?.recordRateLimitBlocked();
      const payload: ApiErrorPayload = {
        code: ErrorCode.QUOTA_EXCEEDED,
        message: decision.reason ?? '仓库解析请求过于频繁，已触发配额限制。',
      };
      throw new HttpException(payload, decision.failClosed ? 503 : 429);
    }

    return true;
  }
}
