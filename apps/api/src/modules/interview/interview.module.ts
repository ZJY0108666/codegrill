import { Module } from '@nestjs/common';
import { RepoAnalyzerModule } from '../repo-analyzer/repo-analyzer.module';
import { InterviewController } from './interview.controller';
import { InterviewService } from './interview.service';
import { LlmClientService } from './llm-client.service';
import { SessionStoreService } from './session-store.service';

@Module({
  imports: [RepoAnalyzerModule],
  controllers: [InterviewController],
  providers: [LlmClientService, SessionStoreService, InterviewService],
  exports: [InterviewService],
})
export class InterviewModule {}
