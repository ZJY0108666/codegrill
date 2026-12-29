import { Module } from '@nestjs/common';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { GitHubClientService } from './github-client.service';
import { RepoAnalyzerController } from './repo-analyzer.controller';
import { RepoAnalyzerService } from './repo-analyzer.service';
import { RepoCacheService } from './repo-cache.service';

@Module({
  imports: [RateLimitModule],
  controllers: [RepoAnalyzerController],
  providers: [GitHubClientService, RepoCacheService, RepoAnalyzerService],
  exports: [RepoAnalyzerService, RepoCacheService],
})
export class RepoAnalyzerModule {}
