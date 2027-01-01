import { Module } from '@nestjs/common';
import { AnalyzeRateLimitGuard } from './analyze-rate-limit.guard';
import { RateLimitGuard } from './rate-limit.guard';
import { RateLimitService } from './rate-limit.service';
import { SessionActionRateLimitGuard } from './session-action-rate-limit.guard';

@Module({
  providers: [RateLimitService, RateLimitGuard, AnalyzeRateLimitGuard, SessionActionRateLimitGuard],
  exports: [RateLimitService, RateLimitGuard, AnalyzeRateLimitGuard, SessionActionRateLimitGuard],
})
export class RateLimitModule {}
