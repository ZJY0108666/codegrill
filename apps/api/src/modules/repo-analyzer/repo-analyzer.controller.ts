import { Body, Controller, HttpCode, HttpException, Post, UseGuards } from '@nestjs/common';
import { ErrorCode, type ApiErrorPayload, type RepoAnalysisResult } from '@codegrill/shared';
import { AnalyzeRateLimitGuard } from '../rate-limit/analyze-rate-limit.guard';
import { RepoAnalyzerError } from './repo-analyzer.errors';
import { RepoAnalyzerService } from './repo-analyzer.service';

@Controller('repos')
export class RepoAnalyzerController {
  constructor(private readonly analyzer: RepoAnalyzerService) {}

  @Post('analyze')
  @UseGuards(AnalyzeRateLimitGuard)
  @HttpCode(200)
  async analyze(@Body() body: unknown): Promise<RepoAnalysisResult> {
    try {
      return await this.analyzer.analyze(body);
    } catch (error) {
      if (error instanceof RepoAnalyzerError) {
        const payload: ApiErrorPayload = {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        };
        throw new HttpException(payload, error.httpStatus);
      }

      const fallback: ApiErrorPayload = {
        code: ErrorCode.INTERNAL_ERROR,
        message: '仓库静态解析发生未知错误。',
      };
      throw new HttpException(fallback, 500);
    }
  }
}
