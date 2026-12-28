import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  ErrorCode,
  type ApiErrorPayload,
  type CodeChallenge,
  type InterviewSessionState,
  type InterviewSessionSummary,
  type RetryTurnPracticeResponse,
  type SseInterviewEvent,
  type SseJobEvent,
} from '@codegrill/shared';
import { RateLimitGuard } from '../rate-limit/rate-limit.guard';
import { RepoAnalyzerError } from '../repo-analyzer/repo-analyzer.errors';
import { InterviewJobService } from './interview-job.service';
import { InterviewService } from './interview.service';
import { hashClientId } from './session-store.service';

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

const SSE_KEEPALIVE_INTERVAL_MS = 10_000;

function writeSseEvent(res: Response, event: SseInterviewEvent | SseJobEvent): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

function startSseKeepAlive(res: Response): () => void {
  const timer = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      clearInterval(timer);
      return;
    }
    res.write(': keepalive\n\n');
  }, SSE_KEEPALIVE_INTERVAL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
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
  constructor(
    private readonly interviewService: InterviewService,
    private readonly jobService: InterviewJobService,
  ) {}

  @Get()
  async list(
    @Headers('x-codegrill-client-id') clientId?: string,
    @Query('repo') repo?: string,
  ): Promise<InterviewSessionSummary[]> {
    const clientHash = hashClientId(clientId);
    if (!clientHash) return [];
    return this.interviewService.listSessions(clientHash, repo);
  }

  @Post('jobs')
  @UseGuards(RateLimitGuard)
  @HttpCode(202)
  createJob(
    @Body() body: unknown,
    @Headers('x-codegrill-client-id') clientId?: string,
  ): { jobId: string } {
    return this.jobService.startJob(body, hashClientId(clientId));
  }

  @Get('jobs/:jobId/stream')
  streamJob(@Param('jobId') jobId: string, @Req() req: Request, @Res() res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let stopKeepAlive: () => void = () => undefined;
    const sub = this.jobService.subscribe(
      jobId,
      (evt) => writeSseEvent(res, evt),
      () => {
        stopKeepAlive();
        if (!res.writableEnded && !res.destroyed) {
          res.end();
        }
      },
    );

    if (!sub.found) {
      writeSseEvent(res, {
        type: 'job_error',
        code: ErrorCode.NOT_FOUND,
        message: '解析任务不存在或已过期，请重新发起。',
      });
      res.end();
      return;
    }

    stopKeepAlive = startSseKeepAlive(res);
    req.on('close', () => {
      stopKeepAlive();
      sub.unsubscribe();
    });
  }

  @Post()
  @UseGuards(RateLimitGuard)
  @HttpCode(201)
  async create(
    @Body() body: unknown,
    @Headers('x-codegrill-client-id') clientId?: string,
  ): Promise<InterviewSessionState> {
    try {
      return await this.interviewService.createSession(body, hashClientId(clientId));
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Get(':id')
  async getOne(@Param('id') id: string): Promise<InterviewSessionState> {
    try {
      return await this.interviewService.getSession(id);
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

  @Post(':id/finish')
  @HttpCode(200)
  async finishEarly(@Param('id') id: string): Promise<InterviewSessionState> {
    try {
      return await this.interviewService.finishSessionEarly(id);
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Post(':id/turns/:turnIndex/retry')
  @HttpCode(200)
  async retryTurnPractice(
    @Param('id') id: string,
    @Param('turnIndex') turnIndex: string,
    @Body() body: unknown,
  ): Promise<RetryTurnPracticeResponse> {
    try {
      return await this.interviewService.retryTurnPractice(id, Number(turnIndex), body);
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Post(':id/turns/:turnIndex/challenge')
  @HttpCode(200)
  async generateChallenge(
    @Param('id') id: string,
    @Param('turnIndex') turnIndex: string,
    @Body() body: unknown,
  ): Promise<CodeChallenge> {
    try {
      return await this.interviewService.generateTurnChallenge(id, Number(turnIndex), body);
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Post(':id/answer-stream')
  @HttpCode(200)
  async answerStream(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const stopKeepAlive = startSseKeepAlive(res);
    req.on('close', () => {
      stopKeepAlive();
    });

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
      stopKeepAlive();
      res.end();
    }
  }

  @Get(':id/report.md')
  async getReportMarkdown(@Param('id') id: string, @Res() res: Response): Promise<void> {
    try {
      const session = await this.interviewService.getSession(id);
      if (!session.reportMarkdown) {
        throw new RepoAnalyzerError(
          ErrorCode.INTERNAL_ERROR,
          '诊断报告尚未生成，请先完成全部追问。',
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
