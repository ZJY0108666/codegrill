import { Module } from '@nestjs/common';
import { GitHubClientService } from './github-client.service';
import { RepoAnalyzerController } from './repo-analyzer.controller';
import { RepoAnalyzerService } from './repo-analyzer.service';
import { RepoCacheService } from './repo-cache.service';

@Module({
  controllers: [RepoAnalyzerController],
  providers: [GitHubClientService, RepoCacheService, RepoAnalyzerService],
  exports: [RepoAnalyzerService],
})
export class RepoAnalyzerModule {}
