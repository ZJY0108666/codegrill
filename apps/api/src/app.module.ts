import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller';
import { InterviewModule } from './modules/interview/interview.module';
import { RateLimitModule } from './modules/rate-limit/rate-limit.module';
import { RepoAnalyzerModule } from './modules/repo-analyzer/repo-analyzer.module';

@Module({
  imports: [RateLimitModule, RepoAnalyzerModule, InterviewModule],
  controllers: [HealthController],
})
export class AppModule {}
