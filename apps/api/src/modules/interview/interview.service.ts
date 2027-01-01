import crypto from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import {
  CodeChallengeReviewResultSchema,
  CreateInterviewRequestSchema,
  ErrorCode,
  GenerateChallengeRequestSchema,
  InterviewQuestionSchema,
  ReportCorePartSchema,
  ReportStarPartSchema,
  ReviewChallengeRequestSchema,
  ReviewCodeChallengeSchema,
  SandboxCodeChallengeSchema,
  SubmitAnswerRequestSchema,
  SubmitIntroPitchRequestSchema,
  TurnEvaluationSchema,
  TurnProgressiveHintsSchema,
  type CodeChallenge,
  type CodeChallengeReviewResult,
  type CodeEvidence,
  type CodeSlice,
  type CompanyStyle,
  type DiagnosticReport,
  type InterviewQuestion,
  type InterviewSessionState,
  type InterviewTurnRecord,
  type ReportCorePart,
  type ReportStarPart,
  type RetryTurnPracticeResponse,
  type ReviewCodeChallenge,
  type SharedReportPayload,
  type SseInterviewEvent,
  type TurnEvaluation,
  type TurnHintResponse,
  type TurnPracticeAttempt,
  type TurnProgressiveHints,
} from '@codegrill/shared';
import { RepoAnalyzerError } from '../repo-analyzer/repo-analyzer.errors';
import { TelemetryService } from '../observability/telemetry.service';
import {
  RepoAnalyzerService,
  type AnalyzeProgressEvent,
} from '../repo-analyzer/repo-analyzer.service';
import { buildInterviewBlueprint } from './blueprint-planner';
import { matchHotspots } from './hotspot-bank';
import {
  buildHeuristicCodeReview,
  buildNativeReviewChallenge,
  isJsSandboxLanguage,
  pickBankChallenge,
  resolveChallengeLanguage,
} from './challenge-bank';
import {
  buildCodeSlice,
  countConsecutiveSameFileTurns,
  evidenceKey,
  narrowEvidenceWindow,
  pickFallbackEvidence,
  verifyCodeEvidence,
  verifyQuestionGroundTruth,
} from './evidence-verifier';
import { LlmClientService } from './llm-client.service';
import {
  buildChallengeMessages,
  buildChallengeReviewMessages,
  buildCodeReviewChallengeMessages,
  buildEvaluationMessages,
  buildProgressiveHintMessages,
  buildQuestionMessages,
  buildReportMessages,
  buildStreamingQuestionMessages,
  formatReportMarkdown,
} from './prompt-builder';
import { SessionStoreService } from './session-store.service';
import { enrichDiagnosticReport } from './report-analytics';
import { TwoStageQuestionStreamParser } from './stream-question-parser';

function splitForMockStream(text: string, size = 10): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += size) {
    chunks.push(text.slice(i, i + size));
  }
  return chunks;
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clampChallengePayload(rawObj: unknown): Record<string, unknown> {
  if (typeof rawObj !== 'object' || rawObj === null || Array.isArray(rawObj)) {
    return {};
  }
  const obj: Record<string, unknown> = { ...(rawObj as Record<string, unknown>) };
  if (typeof obj.title === 'string') obj.title = obj.title.trim().slice(0, 80);
  if (typeof obj.description === 'string') obj.description = obj.description.trim().slice(0, 900);
  if (typeof obj.hint === 'string') obj.hint = obj.hint.trim().slice(0, 240);
  if (Array.isArray(obj.checklist)) {
    obj.checklist = obj.checklist
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, 5)
      .map((item) => item.trim().slice(0, 220));
  }
  if (typeof obj.starterCode === 'string') obj.starterCode = obj.starterCode.slice(0, 4_000);
  if (typeof obj.referenceSolution === 'string') {
    obj.referenceSolution = obj.referenceSolution.slice(0, 4_000);
  }
  return obj;
}

function resolveQuestionTier(
  session: InterviewSessionState,
  turnIndex: number,
  attempt: number,
): 'fast' | 'strong' {
  if (attempt > 0) return 'fast';
  const configured = (process.env.LLM_QUESTION_TIER ?? 'auto').trim().toLowerCase();
  if (configured === 'strong') return 'strong';
  if (configured === 'fast') return 'fast';
  const bp = session.blueprint?.find((item) => item.turnIndex === turnIndex);
  if (bp?.roundKind === 'stress_test' || session.strictness === 'pressure') {
    return 'strong';
  }
  return 'fast';
}

function extractInterviewerReaction(questionText: string): string | undefined {
  const parts = questionText
    .trim()
    .split(/\r?\n\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return undefined;
  const first = parts[0]!;
  if (first.length < 10 || first.length > 220) return undefined;
  if (first.endsWith('?') || first.endsWith('？')) return undefined;
  return first;
}

const HINT_CONTROL_FLOW_REGEX = /\b(if|return|await|catch|throw|try|for|switch)\b|=>|=/;

function buildFallbackProgressiveHints(
  turn: InterviewTurnRecord,
  companyStyle?: CompanyStyle,
): TurnProgressiveHints {
  const { filePath, symbolName, startLine, endLine } = turn.evidence;
  const highlightStart = turn.codeSlice?.highlightStart ?? startLine;
  const highlightEnd = turn.codeSlice?.highlightEnd ?? endLine;
  const candidateLines = (turn.codeSlice?.lines ?? [])
    .filter((row) => row.lineNumber >= highlightStart && row.lineNumber <= highlightEnd)
    .filter((row) => {
      const t = row.content.trim();
      return (
        t.length >= 6 &&
        !t.startsWith('//') &&
        !t.startsWith('#') &&
        !t.startsWith('/*') &&
        HINT_CONTROL_FLOW_REGEX.test(t)
      );
    })
    .slice(0, 2)
    .map((row) => `[L${row.lineNumber}]`);

  if (companyStyle === 'faang_en') {
    const lineRefEn =
      candidateLines.length > 0
        ? `focus near ${candidateLines.join(', ')}`
        : `inspect branches within [L${highlightStart}-L${highlightEnd}]`;
    return {
      level1: `Start by clarifying scope around ${symbolName}: define inputs/outputs and identify the riskiest state transition before jumping to solutions.`,
      level2: `Open ${filePath} (${symbolName}, [L${highlightStart}-L${highlightEnd}]) and ${lineRefEn} for missing guards on timeout, null, or concurrent updates.`,
      level3: `Suggested 4-step outline: 1) Clarify ${symbolName}'s contract; 2) Trace the main path near ${candidateLines[0] ?? `[L${highlightStart}]`}; 3) Cover edge/concurrency trade-offs; 4) State testability & measurable SLO metrics.`,
    };
  }

  const lineRefText =
    candidateLines.length > 0
      ? `重点关注 ${candidateLines.join('、')} 附近的分支与状态变化`
      : `重点核对 [L${highlightStart}-L${highlightEnd}] 区间内的关键分支与返回值处理`;

  return {
    level1: `先围绕「${turn.intent}」拆解问题：先说清 ${symbolName} 的核心职责与输入/输出契约，再顺着状态流转找出最容易出错的一环。`,
    level2: `打开 ${filePath} 的 ${symbolName}（[L${highlightStart}-L${highlightEnd}]），${lineRefText}；检查异常、空值、超时重试或并发场景下是否缺少守卫条件。`,
    level3: `建议按 4 步作答：1) 一句话概括 ${symbolName} 的核心职责；2) 结合 ${candidateLines[0] ?? `[L${highlightStart}]`} 说明正常执行路径；3) 补充 1~2 个边界/并发兜底方案；4) 点明该实现的取舍与可量化指标（延迟 / 内存 / 命中率）。`,
  };
}

function stripMarkdownCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(trimmed);
  return match?.[1]?.trim() ?? trimmed;
}

function extractJsonObject(raw: string): unknown {
  const cleaned = stripMarkdownCodeFence(raw);
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('Response does not contain a valid JSON object');
  }
}

interface PendingTurnPatch {
  challenge?: CodeChallenge;
  progressiveHints?: TurnProgressiveHints;
  tokensUsed: number;
}

@Injectable()
export class InterviewService {
  private readonly activeSessionLocks = new Set<string>();
  private readonly pendingTurnPatches = new Map<string, Map<number, PendingTurnPatch>>();

  private queuePendingTurnPatch(
    sessionId: string,
    turnIndex: number,
    patch: PendingTurnPatch,
  ): void {
    let byTurn = this.pendingTurnPatches.get(sessionId);
    if (!byTurn) {
      byTurn = new Map<number, PendingTurnPatch>();
      this.pendingTurnPatches.set(sessionId, byTurn);
    }
    const existing = byTurn.get(turnIndex);
    byTurn.set(turnIndex, {
      ...(existing?.challenge ? { challenge: existing.challenge } : {}),
      ...(patch.challenge ? { challenge: patch.challenge } : {}),
      ...(existing?.progressiveHints ? { progressiveHints: existing.progressiveHints } : {}),
      ...(patch.progressiveHints ? { progressiveHints: patch.progressiveHints } : {}),
      tokensUsed: (existing?.tokensUsed ?? 0) + patch.tokensUsed,
    });
  }

  private applyPendingTurnPatches(session: InterviewSessionState): boolean {
    const byTurn = this.pendingTurnPatches.get(session.id);
    if (!byTurn || byTurn.size === 0) return false;
    this.pendingTurnPatches.delete(session.id);

    let changed = false;
    for (const [turnIndex, patch] of byTurn.entries()) {
      const targetTurn = session.turns.find((t) => t.turnIndex === turnIndex);
      if (targetTurn) {
        if (patch.challenge) {
          targetTurn.challenge = patch.challenge;
          changed = true;
        }
        if (patch.progressiveHints) {
          targetTurn.progressiveHints = patch.progressiveHints;
          changed = true;
        }
      }
      if (patch.tokensUsed > 0) {
        session.tokenUsed += patch.tokensUsed;
        changed = true;
      }
    }
    return changed;
  }

  constructor(
    private readonly repoAnalyzer: RepoAnalyzerService,
    private readonly llmClient: LlmClientService,
    private readonly sessionStore: SessionStoreService,
    @Optional() private readonly telemetry?: TelemetryService,
  ) {}

  private attachSlice(session: InterviewSessionState, evidence: CodeEvidence): {
    codeSnippet: string;
    codeSlice?: CodeSlice;
  } {
    const matched = session.repoAnalysis.indexedFiles.find((f) => f.path === evidence.filePath);
    if (!matched) {
      return {
        codeSnippet: `// ${evidence.filePath} [L${evidence.startLine}-L${evidence.endLine}]`,
      };
    }

    const codeSlice = buildCodeSlice({
      owner: session.owner,
      repo: session.repo,
      commitSha: session.commitSha,
      file: matched,
      startLine: evidence.startLine,
      endLine: evidence.endLine,
      contextLines: 5,
    });

    return {
      codeSnippet: codeSlice.lines.map((l) => l.content).join('\n'),
      codeSlice,
    };
  }

  async createSession(
    rawInput: unknown,
    clientIdHash: string | null = null,
    onProgress?: (evt: AnalyzeProgressEvent) => void,
    githubToken?: string,
  ): Promise<InterviewSessionState> {
    const startTime = Date.now();
    const parsed = CreateInterviewRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? '创建面试请求参数不合法。';
      throw new RepoAnalyzerError(ErrorCode.INVALID_REPO_URL, message, 400);
    }

    const analysis = await this.repoAnalyzer.analyze(parsed.data, onProgress, githubToken);
    onProgress?.({
      stage: 'generating_first_turn',
      message: '正在基于核心代码生成第 1 轮追问并强校验行号…',
      elapsedMs: Date.now() - startTime,
    });
    const matchedHotspots = matchHotspots({
      fingerprints: analysis.techStackFingerprints ?? [],
      jdText: parsed.data.jdText,
      targetRole: parsed.data.targetRole,
      seniority: parsed.data.seniority,
      companyStyle: parsed.data.companyStyle,
      limit: Math.max(6, parsed.data.maxTurns),
    });
    const trimmedIntro = parsed.data.introPitch.trim();
    const waitForIntro = Boolean(parsed.data.enableIntroRound) && trimmedIntro.length === 0;
    const now = new Date().toISOString();
    const session: InterviewSessionState = {
      id: crypto.randomUUID(),
      owner: analysis.owner,
      repo: analysis.repo,
      commitSha: analysis.commitSha,
      targetRole: parsed.data.targetRole,
      strictness: parsed.data.strictness,
      companyStyle: parsed.data.companyStyle,
      seniority: parsed.data.seniority,
      interviewMode: parsed.data.interviewMode,
      ...(trimmedIntro ? { introPitch: trimmedIntro, introStatus: 'submitted' as const } : {}),
      ...(waitForIntro ? { introStatus: 'pending' as const } : {}),
      focusNote: parsed.data.focusNote,
      jdText: parsed.data.jdText,
      status: 'INTERVIEWING',
      currentTurn: 1,
      maxTurns: parsed.data.maxTurns,
      repoAnalysis: analysis,
      matchedHotspots,
      blueprint: buildInterviewBlueprint(
        analysis,
        parsed.data.maxTurns,
        parsed.data.targetRole,
        parsed.data.jdText,
        {
          matchedHotspots,
          companyStyle: parsed.data.companyStyle,
          seniority: parsed.data.seniority,
        },
      ),
      turns: [],
      tokenUsed: 0,
      llmMode: this.llmClient.getMode(),
      isPrivateRepo: Boolean(analysis.isPrivateRepo),
      createdAt: now,
      updatedAt: now,
    };

    if (!waitForIntro) {
      const { turn, tokensUsed } = await this.generateTurnWithVerification(session, 1, {
        mode: 'next_topic',
      });
      session.turns.push(turn);
      session.tokenUsed += tokensUsed;
      session.updatedAt = new Date().toISOString();
      this.telemetry?.addTokens(tokensUsed);
    }

    this.telemetry?.recordSessionCreated();
    return this.sessionStore.create(session, clientIdHash);
  }

  async listSessions(clientIdHash: string, repoFilter?: string) {
    return this.sessionStore.listByClient(clientIdHash, repoFilter);
  }

  async deleteSession(id: string, clientIdHash: string): Promise<{ deleted: true }> {
    const deleted = await this.sessionStore.deleteByClient(id, clientIdHash);
    if (!deleted) {
      throw new RepoAnalyzerError(ErrorCode.NOT_FOUND, '未找到可删除的面试记录。', 404);
    }
    return { deleted: true };
  }

  async getSessionUnchecked(id: string): Promise<InterviewSessionState> {
    const entry = await this.sessionStore.getWithOwner(id);
    if (!entry) {
      throw new RepoAnalyzerError(
        ErrorCode.NOT_FOUND,
        '面试会话不存在或已过期，请重新创建。',
        404,
      );
    }
    if (!this.activeSessionLocks.has(id) && this.applyPendingTurnPatches(entry.session)) {
      entry.session.updatedAt = new Date().toISOString();
      await this.sessionStore.update(entry.session).catch(() => undefined);
    }
    return entry.session;
  }

  async getSession(
    id: string,
    callerClientHash?: string | null,
  ): Promise<InterviewSessionState> {
    const entry = await this.sessionStore.getWithOwner(id);
    if (!entry || (entry.clientIdHash !== null && callerClientHash !== entry.clientIdHash)) {
      throw new RepoAnalyzerError(
        ErrorCode.NOT_FOUND,
        '面试会话不存在或已过期，请重新创建。',
        404,
      );
    }
    if (!this.activeSessionLocks.has(id) && this.applyPendingTurnPatches(entry.session)) {
      entry.session.updatedAt = new Date().toISOString();
      await this.sessionStore.update(entry.session).catch(() => undefined);
    }
    return entry.session;
  }

  async getSharedReport(id: string): Promise<SharedReportPayload> {
    const session = await this.getSessionUnchecked(id);
    if (session.isPrivateRepo || session.repoAnalysis.isPrivateRepo) {
      throw new RepoAnalyzerError(
        ErrorCode.INVALID_REPO_URL,
        '私有仓库生成的诊断报告仅限本人本地查看，不支持公开只读分享链接。',
        403,
      );
    }
    if (session.status !== 'COMPLETED' || !session.report || !session.reportMarkdown) {
      throw new RepoAnalyzerError(
        ErrorCode.SESSION_INVALID_STATE,
        '该模拟面试尚未完成，暂不支持公开分享。',
        409,
      );
    }
    return {
      id: session.id,
      owner: session.owner,
      repo: session.repo,
      commitSha: session.commitSha,
      targetRole: session.targetRole,
      strictness: session.strictness,
      ...(session.companyStyle ? { companyStyle: session.companyStyle } : {}),
      ...(session.seniority ? { seniority: session.seniority } : {}),
      maxTurns: session.maxTurns,
      llmMode: session.llmMode,
      report: session.report,
      reportMarkdown: session.reportMarkdown,
      turns: session.turns.map((turn) => ({
        turnIndex: turn.turnIndex,
        question: turn.question,
        intent: turn.intent,
        evidence: turn.evidence,
        isFollowUp: turn.isFollowUp,
        ...(typeof turn.durationSec === 'number' ? { durationSec: turn.durationSec } : {}),
        ...(turn.evaluation ? { evaluation: turn.evaluation } : {}),
      })),
      createdAt: session.createdAt,
    };
  }

  async submitIntroPitch(
    id: string,
    rawBody: unknown,
    callerClientHash?: string | null,
  ): Promise<InterviewSessionState> {
    return this.submitIntroPitchWithProgress(id, rawBody, undefined, undefined, callerClientHash);
  }

  async submitIntroPitchWithProgress(
    id: string,
    rawBody: unknown,
    onEvent?: (evt: SseInterviewEvent) => void,
    signal?: AbortSignal,
    callerClientHash?: string | null,
  ): Promise<InterviewSessionState> {
    const parsed = SubmitIntroPitchRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? '开场自述参数不合法。';
      throw new RepoAnalyzerError(ErrorCode.INVALID_REPO_URL, message, 400);
    }

    if (this.activeSessionLocks.has(id)) {
      throw new RepoAnalyzerError(
        ErrorCode.SESSION_BUSY,
        '当前会话正在处理中，请稍候片刻再试。',
        409,
      );
    }

    this.activeSessionLocks.add(id);
    try {
      const session = await this.getSession(id, callerClientHash);
      if (session.status !== 'INTERVIEWING') {
        throw new RepoAnalyzerError(
          ErrorCode.SESSION_INVALID_STATE,
          '该面试会话已结束，无法提交开场自述。',
          409,
        );
      }
      if (session.turns.some((t) => Boolean(t.userAnswer?.trim()))) {
        throw new RepoAnalyzerError(
          ErrorCode.SESSION_INVALID_STATE,
          '面试已开始正式作答，无法修改开场自述。',
          409,
        );
      }

      const isEn = session.companyStyle === 'faang_en';
      if (parsed.data.skip) {
        session.introStatus = 'skipped';
        if (session.turns.length === 0) {
          onEvent?.({
            type: 'stage',
            stage: 'generating_question',
            message: isEn
              ? 'Preparing your first code-grounded question…'
              : '正在基于核心代码生成第 1 轮提问…',
          });
          const { turn, tokensUsed } = await this.generateTurnWithVerification(session, 1, {
            mode: 'next_topic',
            signal,
            ...(onEvent
              ? {
                  onVerifying: () =>
                    onEvent({
                      type: 'stage',
                      stage: 'verifying_evidence',
                      message: isEn
                        ? 'Verifying referenced file paths and line numbers…'
                        : '正在强校验追问引用的文件路径、符号与行号…',
                    }),
                  onChunk: (delta: string) => onEvent({ type: 'turn_chunk', turnIndex: 1, delta }),
                  onReset: () => onEvent({ type: 'turn_chunk_reset', turnIndex: 1 }),
                }
              : {}),
          });
          session.turns = [turn];
          session.currentTurn = 1;
          session.tokenUsed += tokensUsed;
          this.telemetry?.addTokens(tokensUsed);
        }
      } else {
        session.introPitch = parsed.data.introPitch;
        session.introStatus = 'submitted';
        session.turns = [];
        onEvent?.({
          type: 'stage',
          stage: 'generating_question',
          message: isEn
            ? 'Reviewing your project pitch and anchoring Round 1 to your source code…'
            : '正在结合你的项目自述，定位相关源码并生成第 1 问…',
        });
        const { turn, tokensUsed } = await this.generateTurnWithVerification(session, 1, {
          mode: 'next_topic',
          signal,
          ...(onEvent
            ? {
                onVerifying: () =>
                  onEvent({
                    type: 'stage',
                    stage: 'verifying_evidence',
                    message: isEn
                      ? 'Verifying referenced file paths and line numbers…'
                      : '正在强校验追问引用的文件路径、符号与行号…',
                  }),
                onChunk: (delta: string) => onEvent({ type: 'turn_chunk', turnIndex: 1, delta }),
                onReset: () => onEvent({ type: 'turn_chunk_reset', turnIndex: 1 }),
              }
            : {}),
        });
        session.turns = [turn];
        session.currentTurn = 1;
        session.tokenUsed += tokensUsed;
        this.telemetry?.addTokens(tokensUsed);
      }

      session.updatedAt = new Date().toISOString();
      return this.sessionStore.update(session);
    } finally {
      this.activeSessionLocks.delete(id);
    }
  }

  async submitAnswer(
    id: string,
    rawBody: unknown,
    callerClientHash?: string | null,
  ): Promise<InterviewSessionState> {
    return this.submitAnswerWithProgress(id, rawBody, undefined, undefined, callerClientHash);
  }

  async finishSessionEarly(
    id: string,
    callerClientHash?: string | null,
  ): Promise<InterviewSessionState> {
    if (this.activeSessionLocks.has(id)) {
      throw new RepoAnalyzerError(
        ErrorCode.SESSION_BUSY,
        '当前会话正在处理中，请稍候片刻再交卷。',
        409,
      );
    }

    this.activeSessionLocks.add(id);
    try {
      const session = await this.getSession(id, callerClientHash);
      if (session.status !== 'INTERVIEWING') {
        throw new RepoAnalyzerError(
          ErrorCode.SESSION_INVALID_STATE,
          '该面试会话已结束，无法重复生成报告。',
          409,
        );
      }

      const answeredCount = session.turns.filter((t) => Boolean(t.userAnswer?.trim())).length;
      if (answeredCount < 1) {
        throw new RepoAnalyzerError(
          ErrorCode.SESSION_INVALID_STATE,
          '请至少完成 1 轮回答后再提前交卷生成诊断报告。',
          409,
        );
      }

      const { report, tokensUsed } = await this.generateReportWithVerification(session);
      session.report = report;
      session.reportMarkdown = formatReportMarkdown(session, report);
      session.status = 'COMPLETED';
      session.tokenUsed += tokensUsed;
      this.applyPendingTurnPatches(session);
      session.updatedAt = new Date().toISOString();
      this.telemetry?.addTokens(tokensUsed);
      this.telemetry?.recordSessionCompleted();

      return this.sessionStore.update(session);
    } finally {
      this.activeSessionLocks.delete(id);
    }
  }

  async retryTurnPractice(
    id: string,
    turnIndex: number,
    rawBody: unknown,
    callerClientHash?: string | null,
  ): Promise<RetryTurnPracticeResponse> {
    if (!Number.isInteger(turnIndex) || turnIndex < 1) {
      throw new RepoAnalyzerError(ErrorCode.INVALID_REPO_URL, '轮次编号不合法。', 400);
    }

    const parsed = SubmitAnswerRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? '回答内容不合法。';
      throw new RepoAnalyzerError(ErrorCode.INVALID_REPO_URL, message, 400);
    }

    if (this.activeSessionLocks.has(id)) {
      throw new RepoAnalyzerError(
        ErrorCode.SESSION_BUSY,
        '当前会话正在处理中，请稍候片刻再重试。',
        409,
      );
    }

    this.activeSessionLocks.add(id);
    try {
      const session = await this.getSession(id, callerClientHash);
      const targetTurn = session.turns.find((t) => t.turnIndex === turnIndex);
      if (!targetTurn) {
        throw new RepoAnalyzerError(
          ErrorCode.NOT_FOUND,
          `未找到第 ${turnIndex} 轮提问记录。`,
          404,
        );
      }

      const previousEvaluation = targetTurn.evaluation;
      const { evaluation, tokensUsed } = await this.evaluateTurnAnswer(
        session,
        targetTurn,
        parsed.data.answer,
        0,
      );

      const attempt: TurnPracticeAttempt = {
        answer: parsed.data.answer,
        evaluation,
        attemptedAt: new Date().toISOString(),
      };

      const existing = targetTurn.practiceAttempts ?? [];
      targetTurn.practiceAttempts = [...existing, attempt].slice(-5);
      session.tokenUsed += tokensUsed;
      this.applyPendingTurnPatches(session);
      session.updatedAt = new Date().toISOString();
      this.telemetry?.addTokens(tokensUsed);

      const saved = await this.sessionStore.update(session);
      const deltaTotalScore =
        previousEvaluation?.rubric && evaluation.rubric
          ? evaluation.rubric.totalScore - previousEvaluation.rubric.totalScore
          : undefined;
      const deltaDepthScore = previousEvaluation
        ? evaluation.depthScore - previousEvaluation.depthScore
        : undefined;

      return {
        turnIndex,
        ...(previousEvaluation ? { previousEvaluation } : {}),
        attempt,
        ...(deltaTotalScore !== undefined ? { deltaTotalScore } : {}),
        ...(deltaDepthScore !== undefined ? { deltaDepthScore } : {}),
        session: saved,
      };
    } finally {
      this.activeSessionLocks.delete(id);
    }
  }

  async generateTurnChallenge(
    id: string,
    turnIndex: number,
    rawBody?: unknown,
    callerClientHash?: string | null,
  ): Promise<CodeChallenge> {
    if (!Number.isInteger(turnIndex) || turnIndex < 1) {
      throw new RepoAnalyzerError(ErrorCode.INVALID_REPO_URL, '轮次编号不合法。', 400);
    }

    const parsed = GenerateChallengeRequestSchema.safeParse(rawBody ?? {});
    const preferBank = parsed.success ? parsed.data.preferBank : false;

    const session = await this.getSession(id, callerClientHash);
    const targetTurn = session.turns.find((t) => t.turnIndex === turnIndex);
    if (!targetTurn) {
      throw new RepoAnalyzerError(
        ErrorCode.NOT_FOUND,
        `未找到第 ${turnIndex} 轮提问记录。`,
        404,
      );
    }

    const indexedFile = session.repoAnalysis.indexedFiles.find(
      (f) => f.path === targetTurn.evidence.filePath,
    );
    const resolvedLang = resolveChallengeLanguage(
      indexedFile?.language,
      targetTurn.evidence.filePath,
    );
    const isJsMode = isJsSandboxLanguage(resolvedLang);
    const expectedMode = isJsMode ? 'sandbox' : 'review';

    if (
      targetTurn.challenge &&
      !preferBank &&
      (targetTurn.challenge.mode ?? 'sandbox') === expectedMode
    ) {
      return targetTurn.challenge;
    }

    let challenge: CodeChallenge;
    let tokensUsed = 0;

    if (isJsMode) {
      if (preferBank || this.llmClient.getMode() === 'mock') {
        challenge = pickBankChallenge(
          targetTurn.evidence.filePath,
          targetTurn.evidence.symbolName,
          targetTurn.intent,
          resolvedLang,
        );
      } else {
        try {
          const messages = buildChallengeMessages(session, targetTurn);
          const res = await this.llmClient.generateJson(messages, 'fast', 35_000);
          tokensUsed = res.tokensUsed;
          const rawObj = clampChallengePayload(extractJsonObject(res.rawJson));
          const validated = SandboxCodeChallengeSchema.safeParse({
            ...rawObj,
            mode: 'sandbox',
            language: resolvedLang,
          });
          if (validated.success) {
            challenge = {
              ...validated.data,
              mode: 'sandbox',
              language: resolvedLang,
              source: 'llm',
            };
          } else {
            const reason =
              validated.error.issues[0]?.message ?? 'AI 定制题格式校验未通过';
            challenge = {
              ...pickBankChallenge(
                targetTurn.evidence.filePath,
                targetTurn.evidence.symbolName,
                targetTurn.intent,
                resolvedLang,
              ),
              fallbackReason: (
                session.companyStyle === 'faang_en'
                  ? `AI challenge fell back to built-in bank (${reason}).`
                  : `AI 出题格式未通过校验，已自动切至内置题库（${reason}）。`
              ).slice(0, 240),
            };
          }
        } catch (err) {
          const reason = err instanceof Error ? err.message : 'timeout';
          challenge = {
            ...pickBankChallenge(
              targetTurn.evidence.filePath,
              targetTurn.evidence.symbolName,
              targetTurn.intent,
              resolvedLang,
            ),
            fallbackReason: (
              session.companyStyle === 'faang_en'
                ? `AI challenge generation timed out or failed (${reason}); switched to built-in bank.`
                : `AI 定制出题超时或暂不可用，已自动切至内置题库。`
            ).slice(0, 240),
          };
        }
      }
    } else if (preferBank || this.llmClient.getMode() === 'mock') {
      challenge = buildNativeReviewChallenge(resolvedLang, targetTurn, session.companyStyle);
    } else {
      try {
        const messages = buildCodeReviewChallengeMessages(session, targetTurn, resolvedLang);
        const res = await this.llmClient.generateJson(messages, 'fast', 35_000);
        tokensUsed = res.tokensUsed;
        const rawObj = clampChallengePayload(extractJsonObject(res.rawJson));
        const validated = ReviewCodeChallengeSchema.safeParse({
          ...rawObj,
          mode: 'review',
          language: resolvedLang,
          filePath: targetTurn.evidence.filePath,
          symbolName: targetTurn.evidence.symbolName,
        });
        if (validated.success) {
          challenge = {
            ...validated.data,
            mode: 'review',
            language: resolvedLang,
            filePath: targetTurn.evidence.filePath,
            symbolName: targetTurn.evidence.symbolName,
            source: 'llm',
          };
        } else {
          const reason =
            validated.error.issues[0]?.message ?? 'AI 重构题格式校验未通过';
          challenge = {
            ...buildNativeReviewChallenge(resolvedLang, targetTurn, session.companyStyle),
            fallbackReason: (
              session.companyStyle === 'faang_en'
                ? `AI challenge fell back to source template (${reason}).`
                : `AI 定制题格式未通过校验，已自动切至源码加固模板（${reason}）。`
            ).slice(0, 240),
          };
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'timeout';
        challenge = {
          ...buildNativeReviewChallenge(resolvedLang, targetTurn, session.companyStyle),
          fallbackReason: (
            session.companyStyle === 'faang_en'
              ? `AI challenge generation timed out or failed (${reason}); switched to source template.`
              : `AI 定制题超时或暂不可用，已自动切至源码加固模板。`
          ).slice(0, 240),
        };
      }
    }

    // Never block or collide with an in-flight answer-stream lock so users can practice while waiting.
    if (!this.activeSessionLocks.has(id)) {
      targetTurn.challenge = challenge;
      session.tokenUsed += tokensUsed;
      session.updatedAt = new Date().toISOString();
      this.telemetry?.addTokens(tokensUsed);
      await this.sessionStore.update(session).catch(() => undefined);
    } else {
      this.queuePendingTurnPatch(id, turnIndex, { challenge, tokensUsed });
      if (tokensUsed > 0) {
        this.telemetry?.addTokens(tokensUsed);
      }
    }

    return challenge;
  }

  async reviewTurnChallenge(
    id: string,
    turnIndex: number,
    rawBody: unknown,
    callerClientHash?: string | null,
  ): Promise<CodeChallengeReviewResult> {
    if (!Number.isInteger(turnIndex) || turnIndex < 1) {
      throw new RepoAnalyzerError(ErrorCode.INVALID_REPO_URL, '轮次编号不合法。', 400);
    }

    const parsed = ReviewChallengeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? '提交评审的代码不合法。';
      throw new RepoAnalyzerError(ErrorCode.INVALID_REPO_URL, message, 400);
    }

    const session = await this.getSession(id, callerClientHash);
    const targetTurn = session.turns.find((t) => t.turnIndex === turnIndex);
    if (!targetTurn) {
      throw new RepoAnalyzerError(
        ErrorCode.NOT_FOUND,
        `未找到第 ${turnIndex} 轮提问记录。`,
        404,
      );
    }

    const indexedFile = session.repoAnalysis.indexedFiles.find(
      (f) => f.path === targetTurn.evidence.filePath,
    );
    const resolvedLang = resolveChallengeLanguage(
      indexedFile?.language,
      targetTurn.evidence.filePath,
    );
    if (isJsSandboxLanguage(resolvedLang) && targetTurn.challenge?.mode !== 'review') {
      throw new RepoAnalyzerError(
        ErrorCode.INVALID_REPO_URL,
        '当前题目为 JS 浏览器沙箱题，请直接在右侧运行测试用例。',
        400,
      );
    }

    const reviewChallenge: ReviewCodeChallenge =
      targetTurn.challenge?.mode === 'review'
        ? targetTurn.challenge
        : buildNativeReviewChallenge(
            isJsSandboxLanguage(resolvedLang) ? 'other' : resolvedLang,
            targetTurn,
            session.companyStyle,
          );

    if (this.llmClient.getMode() === 'mock') {
      return buildHeuristicCodeReview(reviewChallenge, parsed.data.code, session.companyStyle);
    }

    let tokensUsed = 0;
    let result: CodeChallengeReviewResult;
    try {
      const messages = buildChallengeReviewMessages(
        session,
        targetTurn,
        reviewChallenge,
        parsed.data.code,
      );
      const res = await this.llmClient.generateJson(messages, 'fast', 35_000);
      tokensUsed = res.tokensUsed;
      const rawObj = extractJsonObject(res.rawJson);
      const validated = CodeChallengeReviewResultSchema.safeParse(rawObj);
      result = validated.success
        ? { ...validated.data, source: 'llm' }
        : buildHeuristicCodeReview(reviewChallenge, parsed.data.code, session.companyStyle);
    } catch {
      result = buildHeuristicCodeReview(reviewChallenge, parsed.data.code, session.companyStyle);
    }

    if (tokensUsed > 0) {
      this.telemetry?.addTokens(tokensUsed);
      if (!this.activeSessionLocks.has(id)) {
        session.tokenUsed += tokensUsed;
        session.updatedAt = new Date().toISOString();
        await this.sessionStore.update(session).catch(() => undefined);
      } else {
        this.queuePendingTurnPatch(id, turnIndex, { tokensUsed });
      }
    }

    return result;
  }

  async getTurnHints(
    id: string,
    turnIndex: number,
    callerClientHash?: string | null,
  ): Promise<TurnHintResponse> {
    if (!Number.isInteger(turnIndex) || turnIndex < 1) {
      throw new RepoAnalyzerError(ErrorCode.INVALID_REPO_URL, '轮次编号不合法。', 400);
    }

    const session = await this.getSession(id, callerClientHash);
    const targetTurn = session.turns.find((t) => t.turnIndex === turnIndex);
    if (!targetTurn) {
      throw new RepoAnalyzerError(
        ErrorCode.NOT_FOUND,
        `未找到第 ${turnIndex} 轮提问记录。`,
        404,
      );
    }

    if (targetTurn.progressiveHints) {
      return {
        turnIndex,
        hints: targetTurn.progressiveHints,
        cached: true,
      };
    }

    let hints: TurnProgressiveHints;
    let tokensUsed = 0;

    if (this.llmClient.getMode() === 'mock') {
      hints = buildFallbackProgressiveHints(targetTurn, session.companyStyle);
    } else {
      try {
        const messages = buildProgressiveHintMessages(session, targetTurn);
        const res = await this.llmClient.generateJson(messages, 'fast', 25_000);
        tokensUsed = res.tokensUsed;
        const rawObj = extractJsonObject(res.rawJson);
        const validated = TurnProgressiveHintsSchema.safeParse(rawObj);
        hints = validated.success
          ? validated.data
          : buildFallbackProgressiveHints(targetTurn, session.companyStyle);
      } catch {
        hints = buildFallbackProgressiveHints(targetTurn, session.companyStyle);
      }
    }

    if (!this.activeSessionLocks.has(id)) {
      targetTurn.progressiveHints = hints;
      session.tokenUsed += tokensUsed;
      session.updatedAt = new Date().toISOString();
      this.telemetry?.addTokens(tokensUsed);
      await this.sessionStore.update(session).catch(() => undefined);
    } else {
      this.queuePendingTurnPatch(id, turnIndex, { progressiveHints: hints, tokensUsed });
      if (tokensUsed > 0) {
        this.telemetry?.addTokens(tokensUsed);
      }
    }

    return {
      turnIndex,
      hints,
      cached: false,
    };
  }

  async submitAnswerWithProgress(
    id: string,
    rawBody: unknown,
    onEvent?: (evt: SseInterviewEvent) => void,
    signal?: AbortSignal,
    callerClientHash?: string | null,
  ): Promise<InterviewSessionState> {
    if (this.activeSessionLocks.has(id)) {
      throw new RepoAnalyzerError(
        ErrorCode.SESSION_BUSY,
        '上一轮回答正在处理中，请稍候片刻再提交。',
        409,
      );
    }

    this.activeSessionLocks.add(id);
    try {
      return await this.processAnswerSubmission(id, rawBody, onEvent, signal, callerClientHash);
    } finally {
      this.activeSessionLocks.delete(id);
    }
  }

  private async processAnswerSubmission(
    id: string,
    rawBody: unknown,
    onEvent?: (evt: SseInterviewEvent) => void,
    signal?: AbortSignal,
    callerClientHash?: string | null,
  ): Promise<InterviewSessionState> {
    const session = await this.getSession(id, callerClientHash);
    if (session.status !== 'INTERVIEWING') {
      throw new RepoAnalyzerError(
        ErrorCode.SESSION_INVALID_STATE,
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
      throw new RepoAnalyzerError(
        ErrorCode.SESSION_INVALID_STATE,
        '请先完成或跳过第 0 轮项目开场自述，再开始作答。',
        409,
      );
    }

    const isRealistic = session.interviewMode === 'realistic';
    const isEn = session.companyStyle === 'faang_en';

    activeTurn.userAnswer = parsed.data.answer;
    if (typeof parsed.data.durationSec === 'number') {
      activeTurn.durationSec = parsed.data.durationSec;
    }
    activeTurn.answeredAt = new Date().toISOString();

    onEvent?.({
      type: 'stage',
      stage: 'evaluating_answer',
      message: isRealistic
        ? isEn
          ? 'Interviewer is reviewing your answer…'
          : '面试官正在理解你的回答…'
        : `正在评估第 ${activeTurn.turnIndex} 轮回答深度与技术漏洞…`,
    });

    const consecutive = countConsecutiveSameFileTurns(session.turns);

    // Speculative parallelism only runs for non-streaming callers so streaming calls
    // always emit genuine token-level deltas without wasting an extra speculative round-trip.
    const nextTurnIndex = session.currentTurn + 1;
    const pregeneration: Promise<{ turn: InterviewTurnRecord; tokensUsed: number } | null> | null =
      !onEvent && session.currentTurn < session.maxTurns && this.llmClient.getMode() === 'live'
        ? this.generateTurnWithVerification(session, nextTurnIndex, { mode: 'next_topic' }).catch(
            () => null,
          )
        : null;

    const { evaluation, tokensUsed: evalTokens } = await this.evaluateTurnAnswer(
      session,
      activeTurn,
      parsed.data.answer,
      consecutive,
    );
    activeTurn.evaluation = evaluation;
    session.tokenUsed += evalTokens;
    this.telemetry?.addTokens(evalTokens);

    if (!isRealistic) {
      onEvent?.({
        type: 'turn_evaluated',
        turnIndex: activeTurn.turnIndex,
        evaluation,
      });
    }

    if (session.currentTurn < session.maxTurns) {
      const mode: 'follow_up' | 'next_topic' =
        evaluation.action === 'follow_up' && consecutive < 2 ? 'follow_up' : 'next_topic';

      onEvent?.({
        type: 'stage',
        stage: 'selecting_evidence',
        message: isRealistic
          ? mode === 'follow_up'
            ? isEn
              ? 'Digging deeper into the module you just discussed…'
              : `顺着刚才的回答继续深挖 ${activeTurn.evidence.filePath}…`
            : isEn
              ? 'Reviewing the next core module…'
              : '面试官正在查看下一个核心模块…'
          : mode === 'follow_up'
            ? `回答深度 ${evaluation.depthScore}/5，锁定 ${activeTurn.evidence.filePath} 继续连环深挖…`
            : '正在筛选下一个核心代码证据…',
      });

      onEvent?.({
        type: 'stage',
        stage: 'generating_question',
        message: isRealistic
          ? isEn
            ? 'Interviewer is preparing the next question…'
            : '面试官正在组织下一轮提问…'
          : `正在生成第 ${nextTurnIndex}/${session.maxTurns} 轮追问…`,
      });

      let generated: { turn: InterviewTurnRecord; tokensUsed: number } | null = null;
      if (pregeneration) {
        if (mode === 'next_topic') {
          generated = await pregeneration;
          if (generated) {
            onEvent?.({
              type: 'stage',
              stage: 'verifying_evidence',
              message: isEn
                ? 'Verifying referenced file paths and line numbers…'
                : '正在强校验追问引用的文件路径、符号与行号…',
            });
          }
        } else {
          void pregeneration.then((r) => {
            if (r) this.telemetry?.addTokens(r.tokensUsed);
          });
        }
      }

      const { turn, tokensUsed } =
        generated ??
        (await this.generateTurnWithVerification(session, nextTurnIndex, {
          mode,
          previousTurn: activeTurn,
          signal,
          onVerifying: () =>
            onEvent?.({
              type: 'stage',
              stage: 'verifying_evidence',
              message: isEn
                ? 'Verifying referenced file paths and line numbers…'
                : '正在强校验追问引用的文件路径、符号与行号…',
            }),
          ...(onEvent
            ? {
                onChunk: (delta: string) =>
                  onEvent({ type: 'turn_chunk', turnIndex: nextTurnIndex, delta }),
                onReset: () => onEvent({ type: 'turn_chunk_reset', turnIndex: nextTurnIndex }),
              }
            : {}),
        }));
      session.turns.push(turn);
      session.currentTurn = nextTurnIndex;
      session.tokenUsed += tokensUsed;
      this.telemetry?.addTokens(tokensUsed);
    } else {
      onEvent?.({
        type: 'stage',
        stage: 'generating_report',
        message: isEn
          ? 'All rounds complete. Compiling your diagnostic report…'
          : isRealistic
            ? '全部轮次已完成，正在汇总诊断报告与简历 STAR 改写…'
            : '全部轮次已完成，正在汇总盲区诊断与简历 STAR 改写报告…',
      });
      const { report, tokensUsed } = await this.generateReportWithVerification(
        session,
        (message) => onEvent?.({ type: 'stage', stage: 'generating_report', message }),
      );
      session.report = report;
      session.reportMarkdown = formatReportMarkdown(session, report);
      session.status = 'COMPLETED';
      session.tokenUsed += tokensUsed;
      this.telemetry?.addTokens(tokensUsed);
      this.telemetry?.recordSessionCompleted();
    }

    this.applyPendingTurnPatches(session);
    session.updatedAt = new Date().toISOString();
    return this.sessionStore.update(session);
  }

  private async evaluateTurnAnswer(
    session: InterviewSessionState,
    turn: InterviewTurnRecord,
    answer: string,
    consecutiveSameFile: number,
  ): Promise<{ evaluation: TurnEvaluation; tokensUsed: number }> {
    const evalOptions = {
      companyStyle: session.companyStyle,
      seniority: session.seniority,
    };
    if (this.llmClient.getMode() === 'mock') {
      return {
        evaluation: this.llmClient.generateMockEvaluation(
          turn,
          answer,
          consecutiveSameFile,
          evalOptions,
        ),
        tokensUsed: 0,
      };
    }

    try {
      const messages = buildEvaluationMessages(session, turn, answer);
      const res = await this.llmClient.generateJson(messages, 'fast');
      const rawObj = extractJsonObject(res.rawJson);
      const validated = TurnEvaluationSchema.safeParse(rawObj);
      if (validated.success) {
        return { evaluation: validated.data, tokensUsed: res.tokensUsed };
      }
      return {
        evaluation: this.llmClient.generateMockEvaluation(
          turn,
          answer,
          consecutiveSameFile,
          evalOptions,
        ),
        tokensUsed: res.tokensUsed,
      };
    } catch {
      return {
        evaluation: this.llmClient.generateMockEvaluation(
          turn,
          answer,
          consecutiveSameFile,
          evalOptions,
        ),
        tokensUsed: 0,
      };
    }
  }

  async generateTurnWithVerification(
    session: InterviewSessionState,
    turnIndex: number,
    options?: {
      mode?: 'follow_up' | 'next_topic';
      previousTurn?: InterviewTurnRecord;
      signal?: AbortSignal;
      onVerifying?: () => void;
      onChunk?: (delta: string) => void;
      onReset?: () => void;
    },
  ): Promise<{ turn: InterviewTurnRecord; tokensUsed: number }> {
    const mode = options?.mode ?? 'next_topic';
    const usedKeys = new Set(session.turns.map((t) => evidenceKey(t.evidence)));

    if (this.llmClient.getMode() === 'mock') {
      const mockQ = this.llmClient.generateMockQuestion(session, turnIndex, usedKeys, {
        mode,
        previousTurn: options?.previousTurn,
      });
      if (options?.onChunk) {
        const chunks = splitForMockStream(mockQ.question, 10);
        const paceMs = process.env.NODE_ENV === 'test' ? 0 : 12;
        for (const chunk of chunks) {
          if (options.signal?.aborted) break;
          options.onChunk(chunk);
          if (paceMs > 0) {
            await delayMs(paceMs);
          }
        }
      }
      options?.onVerifying?.();
      const matchedMockFile = session.repoAnalysis.indexedFiles.find(
        (f) => f.path === mockQ.evidence.filePath,
      );
      const narrowedMockEvidence = narrowEvidenceWindow(
        mockQ.evidence,
        matchedMockFile,
        mockQ.question,
        60,
      );
      const { codeSnippet, codeSlice } = this.attachSlice(session, narrowedMockEvidence);
      const reaction = extractInterviewerReaction(mockQ.question);
      return {
        turn: {
          ...mockQ,
          evidence: narrowedMockEvidence,
          codeSnippet,
          codeSlice,
          isFollowUp: mode === 'follow_up',
          ...(reaction ? { interviewerReaction: reaction } : {}),
        },
        tokensUsed: 0,
      };
    }

    let tokensUsed = 0;
    let lastError: string | undefined;
    let hasEverEmitted = false;
    const isStreaming = Boolean(options?.onChunk);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (options?.signal?.aborted) {
        throw new Error('LLM stream aborted');
      }

      if (isStreaming && attempt > 0 && hasEverEmitted) {
        options?.onReset?.();
        hasEverEmitted = false;
      }

      try {
        const modelTier = resolveQuestionTier(session, turnIndex, attempt);
        let rawObj: unknown;
        let emittedText = '';

        if (isStreaming && options?.onChunk) {
          const messages = buildStreamingQuestionMessages(session, turnIndex, {
            mode,
            previousTurn: options.previousTurn,
            retryError: lastError,
          });
          const parser = new TwoStageQuestionStreamParser((delta) => {
            emittedText += delta;
            hasEverEmitted = true;
            options.onChunk?.(delta);
          });
          const streamRes = await this.llmClient.generateTextStream(messages, modelTier, {
            onDelta: (delta) => parser.push(delta),
            signal: options.signal,
          });
          tokensUsed += streamRes.tokensUsed;

          options.onVerifying?.();
          const parsedStream = parser.finish();
          rawObj = {
            question: parsedStream.question,
            ...(parsedStream.intent ? { intent: parsedStream.intent } : {}),
            ...(parsedStream.evidence !== undefined ? { evidence: parsedStream.evidence } : {}),
          };
        } else {
          const messages = buildQuestionMessages(session, turnIndex, {
            mode,
            previousTurn: options?.previousTurn,
            retryError: lastError,
          });
          const res = await this.llmClient.generateJson(messages, modelTier);
          tokensUsed += res.tokensUsed;

          options?.onVerifying?.();
          rawObj = extractJsonObject(res.rawJson);
        }

        const validated = InterviewQuestionSchema.safeParse({
          ...(typeof rawObj === 'object' && rawObj !== null ? rawObj : {}),
          turnIndex,
        });

        if (!validated.success) {
          lastError = validated.error.issues[0]?.message ?? 'JSON Schema 校验失败';
          this.telemetry?.recordEvidenceRetry();
          continue;
        }

        const verified = verifyCodeEvidence(
          validated.data.evidence,
          session.repoAnalysis.indexedFiles,
        );
        if (!verified.valid) {
          lastError = verified.reason ?? '代码证据校验失败';
          this.telemetry?.recordEvidenceRetry();
          continue;
        }

        const groundTruth = verifyQuestionGroundTruth(
          validated.data.question,
          validated.data.evidence,
          verified.matchedFile,
        );
        if (!groundTruth.valid) {
          lastError = groundTruth.reason ?? '问题引用的代码标识符未出现在目标文件中';
          this.telemetry?.recordEvidenceRetry();
          continue;
        }

        const narrowedEvidence = narrowEvidenceWindow(
          validated.data.evidence,
          verified.matchedFile,
          validated.data.question,
          60,
        );
        const q: InterviewQuestion = {
          ...validated.data,
          evidence: narrowedEvidence,
        };

        if (isStreaming && options?.onChunk && emittedText.trim() !== q.question.trim()) {
          if (hasEverEmitted) {
            options.onReset?.();
          }
          options.onChunk(q.question);
          hasEverEmitted = true;
        }

        const { codeSnippet, codeSlice } = this.attachSlice(session, q.evidence);
        const reaction = extractInterviewerReaction(q.question);
        return {
          turn: {
            ...q,
            codeSnippet,
            codeSlice,
            isFollowUp: mode === 'follow_up',
            ...(reaction ? { interviewerReaction: reaction } : {}),
          },
          tokensUsed,
        };
      } catch (err) {
        if (options?.signal?.aborted) {
          throw err;
        }
        lastError = err instanceof Error ? err.message : 'LLM 调用失败';
      }
    }

    if (options?.signal?.aborted) {
      throw new Error('LLM stream aborted');
    }

    const fallbackQ = this.llmClient.generateMockQuestion(session, turnIndex, usedKeys, {
      mode,
      previousTurn: options?.previousTurn,
    });
    if (isStreaming && options?.onChunk) {
      if (hasEverEmitted) {
        options.onReset?.();
      }
      options.onChunk(fallbackQ.question);
    }

    const picked =
      mode === 'follow_up' && options?.previousTurn
        ? { evidence: options.previousTurn.evidence }
        : pickFallbackEvidence(session.repoAnalysis.indexedFiles, usedKeys);
    const matchedFallbackFile = session.repoAnalysis.indexedFiles.find(
      (f) => f.path === picked.evidence.filePath,
    );
    const narrowedFallback = narrowEvidenceWindow(
      picked.evidence,
      matchedFallbackFile,
      fallbackQ.question,
      60,
    );
    const { codeSnippet, codeSlice } = this.attachSlice(session, narrowedFallback);
    const fallbackReaction = extractInterviewerReaction(fallbackQ.question);
    this.telemetry?.recordEvidenceFallback();

    return {
      turn: {
        ...fallbackQ,
        evidence: narrowedFallback,
        codeSnippet,
        codeSlice,
        isFollowUp: mode === 'follow_up',
        ...(fallbackReaction ? { interviewerReaction: fallbackReaction } : {}),
      },
      tokensUsed,
    };
  }

  async generateReportWithVerification(
    session: InterviewSessionState,
    onStage?: (message: string) => void,
  ): Promise<{ report: DiagnosticReport; tokensUsed: number }> {
    if (this.llmClient.getMode() === 'mock') {
      return {
        report: this.llmClient.generateMockReport(session),
        tokensUsed: 0,
      };
    }

    const isEn = session.companyStyle === 'faang_en';
    // Core scoring (strong model) and STAR rewriting (fast model) are independent, so they
    // run in parallel: total latency becomes max(core, star) instead of their sum.
    let coreDone = false;
    let starsDone = false;
    const corePromise = this.generateReportCore(session).then((result) => {
      coreDone = true;
      if (!starsDone) {
        onStage?.(
          isEn
            ? 'Core scoring complete; finalizing STAR resume bullets…'
            : '五维盲区评估已完成，正在收尾中英文 STAR 简历改写…',
        );
      }
      return result;
    });
    const starsPromise = this.generateReportStars(session).then((result) => {
      starsDone = true;
      if (!coreDone) {
        onStage?.(
          isEn
            ? 'STAR rewrites ready; finalizing deep blind-spot scoring…'
            : 'STAR 简历改写已就绪，正在完成深度评分与证据校验…',
        );
      }
      return result;
    });
    const [core, stars] = await Promise.all([corePromise, starsPromise]);

    const tokensUsed = core.tokensUsed + stars.tokensUsed;
    if (core.part && stars.part) {
      return {
        report: enrichDiagnosticReport(session, {
          ...core.part,
          starRewrites: stars.part.starRewrites,
          ...(stars.part.englishStarRewrites
            ? { englishStarRewrites: stars.part.englishStarRewrites }
            : {}),
        }),
        tokensUsed,
      };
    }

    const mockReport = this.llmClient.generateMockReport(session);
    const englishStars = stars.part?.englishStarRewrites ?? mockReport.englishStarRewrites;
    return {
      report: enrichDiagnosticReport(session, {
        ...(core.part ?? mockReport),
        starRewrites: stars.part?.starRewrites ?? mockReport.starRewrites,
        ...(englishStars ? { englishStarRewrites: englishStars } : {}),
      }),
      tokensUsed,
    };
  }

  private async generateReportCore(
    session: InterviewSessionState,
  ): Promise<{ part: ReportCorePart | null; tokensUsed: number }> {
    let tokensUsed = 0;
    let lastError: string | undefined;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const messages = buildReportMessages(session, lastError, 'core');
        const modelTier = attempt === 0 ? 'strong' : 'fast';
        const res = await this.llmClient.generateJson(
          messages,
          modelTier,
          modelTier === 'strong' ? 150_000 : 90_000,
        );
        tokensUsed += res.tokensUsed;

        const rawObj = extractJsonObject(res.rawJson);
        const validated = ReportCorePartSchema.safeParse(rawObj);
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

        return { part: validated.data, tokensUsed };
      } catch (err) {
        lastError = err instanceof Error ? err.message : '报告生成失败';
      }
    }

    return { part: null, tokensUsed };
  }

  private async generateReportStars(
    session: InterviewSessionState,
  ): Promise<{ part: ReportStarPart | null; tokensUsed: number }> {
    let tokensUsed = 0;
    let lastError: string | undefined;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const messages = buildReportMessages(session, lastError, 'star');
        const res = await this.llmClient.generateJson(messages, 'fast', 90_000);
        tokensUsed += res.tokensUsed;

        const rawObj = extractJsonObject(res.rawJson);
        const validated = ReportStarPartSchema.safeParse(rawObj);
        if (!validated.success) {
          lastError = validated.error.issues[0]?.message ?? 'STAR Schema 校验失败';
          continue;
        }
        return { part: validated.data, tokensUsed };
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'STAR 生成失败';
      }
    }

    return { part: null, tokensUsed };
  }
}
