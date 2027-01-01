import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ErrorCode,
  type ApiErrorPayload,
  type CodeChallenge,
  type CodeChallengeReviewResult,
  type InterviewJobSnapshot,
  type InterviewSessionState,
  type InterviewSessionSummary,
  type RetryTurnPracticeResponse,
  type SseInterviewEvent,
  type SseJobEvent,
  type TurnHintResponse,
} from '@codegrill/shared';
import { parseOptionalGitHubPat } from '../../common/secret-redactor';
import { RateLimitGuard } from '../rate-limit/rate-limit.guard';
import { SessionActionRateLimitGuard } from '../rate-limit/session-action-rate-limit.guard';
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
    @Headers('x-github-token') rawGithubToken?: string,
  ): { jobId: string } {
    try {
      const githubToken = parseOptionalGitHubPat(rawGithubToken);
      return this.jobService.startJob(body, hashClientId(clientId), githubToken);
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Get('jobs/:jobId')
  async getJobSnapshot(@Param('jobId') jobId: string): Promise<InterviewJobSnapshot> {
    const snapshot = await this.jobService.getJobSnapshot(jobId);
    if (!snapshot) {
      throw toHttpException(
        new RepoAnalyzerError(
          ErrorCode.NOT_FOUND,
          '解析任务不存在或已过期，请重新发起。',
          404,
        ),
      );
    }
    return snapshot;
  }

  @Get('jobs/:jobId/stream')
  async streamJob(@Param('jobId') jobId: string, @Res() res: Response): Promise<void> {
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
      const cached = await this.jobService.getJobSnapshot(jobId);
      if (cached) {
        for (const stage of cached.stages) {
          writeSseEvent(res, {
            type: 'job_stage',
            stage: stage.stage,
            message: stage.message,
            elapsedMs: stage.elapsedMs,
            ...(stage.stats ? { stats: stage.stats } : {}),
          });
        }
      }

      if (cached?.status === 'completed' && cached.sessionId) {
        try {
          const session = await this.interviewService.getSessionUnchecked(cached.sessionId);
          writeSseEvent(res, {
            type: 'job_completed',
            sessionId: cached.sessionId,
            session,
          });
        } catch {
          writeSseEvent(res, {
            type: 'job_error',
            code: ErrorCode.NOT_FOUND,
            message: '解析任务对应的会话不存在或已过期，请重新发起。',
          });
        }
      } else if (cached?.status === 'failed' && cached.error) {
        writeSseEvent(res, {
          type: 'job_error',
          code: cached.error.code,
          message: cached.error.message,
        });
      } else {
        writeSseEvent(res, {
          type: 'job_error',
          code: ErrorCode.NOT_FOUND,
          message: '解析任务不存在或已过期，请重新发起。',
        });
      }
      res.end();
      return;
    }

    stopKeepAlive = startSseKeepAlive(res);
    res.on('close', () => {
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
    @Headers('x-github-token') rawGithubToken?: string,
  ): Promise<InterviewSessionState> {
    try {
      const githubToken = parseOptionalGitHubPat(rawGithubToken);
      return await this.interviewService.createSession(
        body,
        hashClientId(clientId),
        undefined,
        githubToken,
      );
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Get(':id')
  async getOne(
    @Param('id') id: string,
    @Headers('x-codegrill-client-id') clientId?: string,
  ): Promise<InterviewSessionState> {
    try {
      return await this.interviewService.getSession(id, hashClientId(clientId));
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Delete(':id')
  @HttpCode(200)
  async removeOne(
    @Param('id') id: string,
    @Headers('x-codegrill-client-id') clientId?: string,
  ): Promise<{ deleted: true }> {
    const clientHash = hashClientId(clientId);
    if (!clientHash) {
      throw toHttpException(
        new RepoAnalyzerError(ErrorCode.NOT_FOUND, '未找到可删除的面试记录。', 404),
      );
    }
    try {
      return await this.interviewService.deleteSession(id, clientHash);
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Post(':id/intro')
  @UseGuards(SessionActionRateLimitGuard)
  @HttpCode(200)
  async submitIntro(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-codegrill-client-id') clientId?: string,
  ): Promise<InterviewSessionState> {
    try {
      return await this.interviewService.submitIntroPitch(id, body, hashClientId(clientId));
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Post(':id/intro-stream')
  @UseGuards(SessionActionRateLimitGuard)
  @HttpCode(200)
  async submitIntroStream(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-codegrill-client-id') clientId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    const stopKeepAlive = startSseKeepAlive(res);
    res.on('close', () => {
      stopKeepAlive();
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const updated = await this.interviewService.submitIntroPitchWithProgress(
        id,
        body,
        (evt) => {
          writeSseEvent(res, evt);
        },
        abortController.signal,
        hashClientId(clientId),
      );

      if (abortController.signal.aborted) return;
      writeSseEvent(res, { type: 'turn_ready', session: updated });
    } catch (error) {
      if (abortController.signal.aborted) return;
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
          message: '生成第 1 轮追问失败，请稍后重试。',
        });
      }
    } finally {
      stopKeepAlive();
      if (!res.writableEnded && !res.destroyed) {
        res.end();
      }
    }
  }

  @Post(':id/answer')
  @UseGuards(SessionActionRateLimitGuard)
  @HttpCode(200)
  async answer(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-codegrill-client-id') clientId?: string,
  ): Promise<InterviewSessionState> {
    try {
      return await this.interviewService.submitAnswer(id, body, hashClientId(clientId));
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Post(':id/finish')
  @UseGuards(SessionActionRateLimitGuard)
  @HttpCode(200)
  async finishEarly(
    @Param('id') id: string,
    @Headers('x-codegrill-client-id') clientId?: string,
  ): Promise<InterviewSessionState> {
    try {
      return await this.interviewService.finishSessionEarly(id, hashClientId(clientId));
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Post(':id/turns/:turnIndex/retry')
  @UseGuards(SessionActionRateLimitGuard)
  @HttpCode(200)
  async retryTurnPractice(
    @Param('id') id: string,
    @Param('turnIndex') turnIndex: string,
    @Body() body: unknown,
    @Headers('x-codegrill-client-id') clientId?: string,
  ): Promise<RetryTurnPracticeResponse> {
    try {
      return await this.interviewService.retryTurnPractice(
        id,
        Number(turnIndex),
        body,
        hashClientId(clientId),
      );
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Post(':id/turns/:turnIndex/challenge')
  @UseGuards(SessionActionRateLimitGuard)
  @HttpCode(200)
  async generateChallenge(
    @Param('id') id: string,
    @Param('turnIndex') turnIndex: string,
    @Body() body: unknown,
    @Headers('x-codegrill-client-id') clientId?: string,
  ): Promise<CodeChallenge> {
    try {
      return await this.interviewService.generateTurnChallenge(
        id,
        Number(turnIndex),
        body,
        hashClientId(clientId),
      );
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Post(':id/turns/:turnIndex/challenge/review')
  @UseGuards(SessionActionRateLimitGuard)
  @HttpCode(200)
  async reviewChallenge(
    @Param('id') id: string,
    @Param('turnIndex') turnIndex: string,
    @Body() body: unknown,
    @Headers('x-codegrill-client-id') clientId?: string,
  ): Promise<CodeChallengeReviewResult> {
    try {
      return await this.interviewService.reviewTurnChallenge(
        id,
        Number(turnIndex),
        body,
        hashClientId(clientId),
      );
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Post(':id/turns/:turnIndex/hint')
  @UseGuards(SessionActionRateLimitGuard)
  @HttpCode(200)
  async getTurnHints(
    @Param('id') id: string,
    @Param('turnIndex') turnIndex: string,
    @Headers('x-codegrill-client-id') clientId?: string,
  ): Promise<TurnHintResponse> {
    try {
      return await this.interviewService.getTurnHints(
        id,
        Number(turnIndex),
        hashClientId(clientId),
      );
    } catch (error) {
      throw toHttpException(error);
    }
  }

  @Post(':id/answer-stream')
  @UseGuards(SessionActionRateLimitGuard)
  @HttpCode(200)
  async answerStream(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-codegrill-client-id') clientId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    const stopKeepAlive = startSseKeepAlive(res);
    res.on('close', () => {
      stopKeepAlive();
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const updated = await this.interviewService.submitAnswerWithProgress(
        id,
        body,
        (evt) => {
          writeSseEvent(res, evt);
        },
        abortController.signal,
        hashClientId(clientId),
      );

      if (abortController.signal.aborted) return;

      if (updated.status === 'COMPLETED') {
        writeSseEvent(res, { type: 'report_ready', session: updated });
      } else {
        writeSseEvent(res, { type: 'turn_ready', session: updated });
      }
    } catch (error) {
      if (abortController.signal.aborted) return;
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
      if (!res.writableEnded && !res.destroyed) {
        res.end();
      }
    }
  }

  @Get(':id/report.md')
  async getReportMarkdown(
    @Param('id') id: string,
    @Headers('x-codegrill-client-id') clientId: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    try {
      const session = await this.interviewService.getSession(id, hashClientId(clientId));
      if (!session.reportMarkdown) {
        throw new RepoAnalyzerError(
          ErrorCode.SESSION_INVALID_STATE,
          '诊断报告尚未生成，请先完成全部追问。',
          409,
        );
      }
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="codegrill-${session.owner}-${session.repo}.md"`,
      );
      return session.reportMarkdown;
    } catch (error) {
      throw toHttpException(error);
    }
  }
}
