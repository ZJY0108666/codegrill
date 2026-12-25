import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  CreateInterviewRequestSchema,
  DiagnosticReportSchema,
  ErrorCode,
  InterviewQuestionSchema,
  MAX_INTERVIEW_TURNS,
  SubmitAnswerRequestSchema,
  type DiagnosticReport,
  type InterviewQuestion,
  type InterviewSessionState,
  type InterviewTurnRecord,
} from '@codegrill/shared';
import { RepoAnalyzerError } from '../repo-analyzer/repo-analyzer.errors';
import { RepoAnalyzerService } from '../repo-analyzer/repo-analyzer.service';
import {
  evidenceKey,
  pickFallbackEvidence,
  verifyCodeEvidence,
} from './evidence-verifier';
import { LlmClientService } from './llm-client.service';
import {
  buildQuestionMessages,
  buildReportMessages,
  formatReportMarkdown,
} from './prompt-builder';
import { SessionStoreService } from './session-store.service';

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error('Response does not contain a valid JSON object');
  }
}

@Injectable()
export class InterviewService {
  constructor(
    private readonly repoAnalyzer: RepoAnalyzerService,
    private readonly llmClient: LlmClientService,
    private readonly sessionStore: SessionStoreService,
  ) {}

  async createSession(rawInput: unknown): Promise<InterviewSessionState> {
    const parsed = CreateInterviewRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? '创建面试请求参数不合法。';
      throw new RepoAnalyzerError(ErrorCode.INVALID_REPO_URL, message, 400);
    }

    const analysis = await this.repoAnalyzer.analyze(parsed.data);
    const now = new Date().toISOString();
    const session: InterviewSessionState = {
      id: crypto.randomUUID(),
      owner: analysis.owner,
      repo: analysis.repo,
      commitSha: analysis.commitSha,
      targetRole: parsed.data.targetRole,
      jdText: parsed.data.jdText,
      status: 'INTERVIEWING',
      currentTurn: 1,
      maxTurns: MAX_INTERVIEW_TURNS,
      repoAnalysis: analysis,
      turns: [],
      tokenUsed: 0,
      llmMode: this.llmClient.getMode(),
      createdAt: now,
      updatedAt: now,
    };

    const { turn, tokensUsed } = await this.generateTurnWithVerification(session, 1);
    session.turns.push(turn);
    session.tokenUsed += tokensUsed;
    session.updatedAt = new Date().toISOString();

    return this.sessionStore.create(session);
  }

  getSession(id: string): InterviewSessionState {
    const session = this.sessionStore.get(id);
    if (!session) {
      throw new RepoAnalyzerError(
        ErrorCode.INVALID_REPO_URL,
        '面试会话不存在或已过期，请重新创建。',
        404,
      );
    }
    return session;
  }

  async submitAnswer(id: string, rawBody: unknown): Promise<InterviewSessionState> {
    const session = this.getSession(id);
    if (session.status !== 'INTERVIEWING') {
      throw new RepoAnalyzerError(
        ErrorCode.INTERNAL_ERROR,
        '该面试会话已结束，无法继续提交回答。',
        409,
      );
    }

    const parsed = SubmitAnswerRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? '回答内容不合法。';
      throw new RepoAnalyzerError(ErrorCode.INVALID_REPO_URL, message, 400);
    }

    const activeTurn = session.turns[session.turns.length - 1];
    if (!activeTurn) {
      throw new RepoAnalyzerError(ErrorCode.INTERNAL_ERROR, '会话缺少当前提问轮次。', 500);
    }

    activeTurn.userAnswer = parsed.data.answer;
    activeTurn.answeredAt = new Date().toISOString();

    if (session.currentTurn < session.maxTurns) {
      const nextTurnIndex = session.currentTurn + 1;
      const { turn, tokensUsed } = await this.generateTurnWithVerification(session, nextTurnIndex);
      session.turns.push(turn);
      session.currentTurn = nextTurnIndex;
      session.tokenUsed += tokensUsed;
    } else {
      const { report, tokensUsed } = await this.generateReportWithVerification(session);
      session.report = report;
      session.reportMarkdown = formatReportMarkdown(session, report);
      session.status = 'COMPLETED';
      session.tokenUsed += tokensUsed;
    }

    session.updatedAt = new Date().toISOString();
    return this.sessionStore.update(session);
  }

  async generateTurnWithVerification(
    session: InterviewSessionState,
    turnIndex: number,
  ): Promise<{ turn: InterviewTurnRecord; tokensUsed: number }> {
    const usedKeys = new Set(session.turns.map((t) => evidenceKey(t.evidence)));

    if (this.llmClient.getMode() === 'mock') {
      const mockQ = this.llmClient.generateMockQuestion(session, turnIndex, usedKeys);
      const matched = session.repoAnalysis.indexedFiles.find(
        (f) => f.path === mockQ.evidence.filePath,
      );
      return {
        turn: {
          ...mockQ,
          codeSnippet:
            matched?.previewSnippet ??
            `// ${mockQ.evidence.filePath} [L${mockQ.evidence.startLine}-L${mockQ.evidence.endLine}]`,
        },
        tokensUsed: 0,
      };
    }

    let tokensUsed = 0;
    let lastError: string | undefined;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const messages = buildQuestionMessages(session, turnIndex, lastError);
        const res = await this.llmClient.generateJson(messages, 'strong');
        tokensUsed += res.tokensUsed;

        const rawObj = extractJsonObject(res.rawJson);
        const validated = InterviewQuestionSchema.safeParse({
          ...(typeof rawObj === 'object' && rawObj !== null ? rawObj : {}),
          turnIndex,
        });

        if (!validated.success) {
          lastError = validated.error.issues[0]?.message ?? 'JSON Schema 校验失败';
          continue;
        }

        const verified = verifyCodeEvidence(
          validated.data.evidence,
          session.repoAnalysis.indexedFiles,
        );
        if (!verified.valid) {
          lastError = verified.reason ?? '代码证据校验失败';
          continue;
        }

        const q: InterviewQuestion = validated.data;
        return {
          turn: {
            ...q,
            codeSnippet:
              verified.matchedFile?.previewSnippet ??
              `// ${q.evidence.filePath} [L${q.evidence.startLine}-L${q.evidence.endLine}]`,
          },
          tokensUsed,
        };
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'LLM 调用失败';
      }
    }

    // Deterministic fallback after 2 failed attempts (zero hallucinated evidence guarantee)
    const fallbackQ = this.llmClient.generateMockQuestion(session, turnIndex, usedKeys);
    const picked = pickFallbackEvidence(session.repoAnalysis.indexedFiles, usedKeys);
    return {
      turn: {
        ...fallbackQ,
        evidence: picked.evidence,
        codeSnippet: picked.codeSnippet,
      },
      tokensUsed,
    };
  }

  async generateReportWithVerification(
    session: InterviewSessionState,
  ): Promise<{ report: DiagnosticReport; tokensUsed: number }> {
    if (this.llmClient.getMode() === 'mock') {
      return {
        report: this.llmClient.generateMockReport(session),
        tokensUsed: 0,
      };
    }

    let tokensUsed = 0;
    let lastError: string | undefined;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const messages = buildReportMessages(session, lastError);
        const res = await this.llmClient.generateJson(messages, 'strong');
        tokensUsed += res.tokensUsed;

        const rawObj = extractJsonObject(res.rawJson);
        const validated = DiagnosticReportSchema.safeParse(rawObj);
        if (!validated.success) {
          lastError = validated.error.issues[0]?.message ?? '报告 Schema 校验失败';
          continue;
        }

        const badSpot = validated.data.blindSpots.find(
          (spot) => !verifyCodeEvidence(spot.evidence, session.repoAnalysis.indexedFiles).valid,
        );
        if (badSpot) {
          const check = verifyCodeEvidence(badSpot.evidence, session.repoAnalysis.indexedFiles);
          lastError = check.reason ?? '报告盲区代码证据校验失败';
          continue;
        }

        return {
          report: validated.data,
          tokensUsed,
        };
      } catch (err) {
        lastError = err instanceof Error ? err.message : '报告生成失败';
      }
    }

    return {
      report: this.llmClient.generateMockReport(session),
      tokensUsed,
    };
  }
}
