import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ErrorCode,
  type ApiErrorPayload,
  type InterviewSessionState,
  type SseInterviewEvent,
} from '@codegrill/shared';
import { RateLimitGuard } from '../rate-limit/rate-limit.guard';
import { RepoAnalyzerError } from '../repo-analyzer/repo-analyzer.errors';
import { InterviewService } from './interview.service';

function toHttpException(error: unknown): HttpException {
  if (error instanceof RepoAnalyzerError) {
    const payload: ApiErrorPayload = {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    };
    return new HttpException(payload, error.httpStatus);
  }
  const fallback: ApiErrorPayload = {
    code: ErrorCode.INTERNAL_ERROR,
    message: '面试服务发生未知错误。',
  };
  return new HttpException(fallback, 500);
}

function writeSseEvent(res: Response, event: SseInterviewEvent): void {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

function splitIntoChunks(text: string, size = 10): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += size) {
    chunks.push(text.slice(i, i + size));
  }
  return chunks;
}

@Controller('interviews')
export class InterviewController {
  constructor(private readonly interviewService: InterviewService) {}

  @Post()
  @UseGuards(RateLimitGuard)
  @HttpCode(201)
  async create(@Body() body: unknown): Promise<InterviewSessionState> {
    try {
      return await this.interviewService.createSession(body);
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Get(':id')
  getOne(@Param('id') id: string): InterviewSessionState {
    try {
      return this.interviewService.getSession(id);
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Post(':id/answer')
  @HttpCode(200)
  async answer(
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<InterviewSessionState> {
    try {
      return await this.interviewService.submitAnswer(id, body);
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Post(':id/answer-stream')
  async answerStream(
    @Param('id') id: string,
    @Body() body: unknown,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      const updated = await this.interviewService.submitAnswerWithProgress(id, body, (evt) => {
        writeSseEvent(res, evt);
      });

      if (updated.status === 'COMPLETED') {
        writeSseEvent(res, { type: 'report_ready', session: updated });
      } else {
        const latestTurn = updated.turns[updated.turns.length - 1];
        if (latestTurn) {
          for (const chunk of splitIntoChunks(latestTurn.question, 10)) {
            writeSseEvent(res, {
              type: 'turn_chunk',
              turnIndex: latestTurn.turnIndex,
              delta: chunk,
            });
          }
        }
        writeSseEvent(res, { type: 'turn_ready', session: updated });
      }
    } catch (error) {
      if (error instanceof RepoAnalyzerError) {
        writeSseEvent(res, {
          type: 'error',
          code: error.code,
          message: error.message,
        });
      } else {
        writeSseEvent(res, {
          type: 'error',
          code: ErrorCode.INTERNAL_ERROR,
          message: '流式生成失败，请稍后重试。',
        });
      }
    } finally {
      res.end();
    }
  }

  @Get(':id/report.md')
  getReportMarkdown(@Param('id') id: string, @Res() res: Response): void {
    try {
      const session = this.interviewService.getSession(id);
      if (!session.reportMarkdown) {
        throw new RepoAnalyzerError(
          ErrorCode.INTERNAL_ERROR,
          '诊断报告尚未生成，请先完成全部 6 轮追问。',
          409,
        );
      }
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="codegrill-${session.owner}-${session.repo}.md"`,
      );
      res.send(session.reportMarkdown);
    } catch (error) {
      const httpErr = toHttpException(error);
      res.status(httpErr.getStatus()).json(httpErr.getResponse());
    }
  }
}
