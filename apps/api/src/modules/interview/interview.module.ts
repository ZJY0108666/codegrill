import { Module } from '@nestjs/common';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { RepoAnalyzerModule } from '../repo-analyzer/repo-analyzer.module';
import { InterviewController } from './interview.controller';
import { InterviewJobService } from './interview-job.service';
import { InterviewService } from './interview.service';
import { LlmClientService } from './llm-client.service';
import { SessionStoreService } from './session-store.service';

@Module({
  imports: [RepoAnalyzerModule, RateLimitModule],
  controllers: [InterviewController],
  providers: [LlmClientService, SessionStoreService, InterviewService, InterviewJobService],
  exports: [InterviewService, InterviewJobService],
})
export class InterviewModule {}
