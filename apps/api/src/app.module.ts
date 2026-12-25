import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller';
import { InterviewModule } from './modules/interview/interview.module';
import { RepoAnalyzerModule } from './modules/repo-analyzer/repo-analyzer.module';

@Module({
  imports: [RepoAnalyzerModule, InterviewModule],
  controllers: [HealthController],
})
export class AppModule {}
