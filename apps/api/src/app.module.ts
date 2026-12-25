import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller';
import { RepoAnalyzerModule } from './modules/repo-analyzer/repo-analyzer.module';

@Module({
  imports: [RepoAnalyzerModule],
  controllers: [HealthController],
})
export class AppModule {}
