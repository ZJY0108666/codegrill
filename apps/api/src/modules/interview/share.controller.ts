import { Controller, Get, HttpException, Param } from '@nestjs/common';
import { ErrorCode, type ApiErrorPayload, type SharedReportPayload } from '@codegrill/shared';
import { RepoAnalyzerError } from '../repo-analyzer/repo-analyzer.errors';
import { InterviewService } from './interview.service';

@Controller('share')
export class ShareController {
  constructor(private readonly interviewService: InterviewService) {}

  @Get(':id')
  async getShared(@Param('id') id: string): Promise<SharedReportPayload> {
    try {
      return await this.interviewService.getSharedReport(id);
    } catch (error) {
      if (error instanceof RepoAnalyzerError) {
        const payload: ApiErrorPayload = {
          code: error.code,
          message: error.message,
        };
        throw new HttpException(payload, error.httpStatus);
      }
      throw new HttpException(
        { code: ErrorCode.INTERNAL_ERROR, message: '无法加载分享报告。' } satisfies ApiErrorPayload,
        500,
      );
    }
  }
}
