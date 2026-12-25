import { Module } from '@nestjs/common';
import { AnalyzeRateLimitGuard } from './analyze-rate-limit.guard';
import { RateLimitGuard } from './rate-limit.guard';
import { RateLimitService } from './rate-limit.service';

@Module({
  providers: [RateLimitService, RateLimitGuard, AnalyzeRateLimitGuard],
  exports: [RateLimitService, RateLimitGuard, AnalyzeRateLimitGuard],
})
export class RateLimitModule {}
