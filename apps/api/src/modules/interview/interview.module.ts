import { Module } from '@nestjs/common';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { RepoAnalyzerModule } from '../repo-analyzer/repo-analyzer.module';
import { InterviewController } from './interview.controller';
import { InterviewJobService } from './interview-job.service';
import { InterviewService } from './interview.service';
import { LlmClientService } from './llm-client.service';
import { SessionStoreService } from './session-store.service';
import { ShareController } from './share.controller';

@Module({
  imports: [RepoAnalyzerModule, RateLimitModule],
  controllers: [InterviewController, ShareController],
  providers: [LlmClientService, SessionStoreService, InterviewService, InterviewJobService],
  exports: [InterviewService, InterviewJobService, SessionStoreService],
})
export class InterviewModule {}
