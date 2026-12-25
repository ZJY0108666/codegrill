import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { HealthController } from './health/health.controller';
import { InterviewModule } from './modules/interview/interview.module';
import { ObservabilityModule } from './modules/observability/observability.module';
import { RequestLoggingInterceptor } from './modules/observability/request-logging.interceptor';
import { RateLimitModule } from './modules/rate-limit/rate-limit.module';
import { RepoAnalyzerModule } from './modules/repo-analyzer/repo-analyzer.module';

@Module({
  imports: [ObservabilityModule, RateLimitModule, RepoAnalyzerModule, InterviewModule],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: RequestLoggingInterceptor,
    },
  ],
})
export class AppModule {}
