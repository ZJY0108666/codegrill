import { z } from 'zod';
import { CodeChallengeSchema } from './challenge';
import {
  CodeEvidenceSchema,
  CompanyStyleSchema,
  DiagnosticReportSchema,
  HotspotItemSchema,
  InterviewModeSchema,
  InterviewStrictnessSchema,
  SenioritySchema,
  TargetRoleSchema,
  TurnEvaluationSchema,
  type TurnEvaluation,
} from './interview';
import { CodeSliceSchema, RepoAnalysisResultSchema } from './repo-analysis';

export const SessionStatusSchema = z.enum(['INTERVIEWING', 'COMPLETED', 'FAILED']);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const LlmModeSchema = z.enum(['live', 'mock']);
export type LlmMode = z.infer<typeof LlmModeSchema>;

export const MAX_TURN_DURATION_SEC = 3_600;

export const SubmitAnswerRequestSchema = z.object({
  answer: z
    .string()
    .trim()
    .min(5, '回答至少需要 5 个字符，请简要阐述你的实现思路或取舍。')
    .max(4_000, '单轮回答不能超过 4,000 个字符。'),
  durationSec: z.number().int().min(0).max(MAX_TURN_DURATION_SEC).optional(),
});
export type SubmitAnswerRequest = z.infer<typeof SubmitAnswerRequestSchema>;

export const IntroRoundStatusSchema = z.enum(['pending', 'submitted', 'skipped']);
export type IntroRoundStatus = z.infer<typeof IntroRoundStatusSchema>;

export const SubmitIntroPitchRequestSchema = z
  .object({
    introPitch: z
      .string()
      .trim()
      .max(1_000, '开场自述不能超过 1,000 个字符。')
      .optional()
      .default(''),
    skip: z.boolean().optional().default(false),
  })
  .refine((data) => data.skip || data.introPitch.length >= 10, {
    message: '请简要介绍项目痛点与你负责的模块（至少 10 个字），或点击「跳过，直接开问」。',
    path: ['introPitch'],
  });
export type SubmitIntroPitchRequest = z.infer<typeof SubmitIntroPitchRequestSchema>;

export const TurnPracticeAttemptSchema = z.object({
  answer: z.string().trim().min(5).max(4_000),
  evaluation: TurnEvaluationSchema,
  attemptedAt: z.string(),
});
export type TurnPracticeAttempt = z.infer<typeof TurnPracticeAttemptSchema>;

export const TurnProgressiveHintsSchema = z.object({
  level1: z.string().trim().min(4).max(320),
  level2: z.string().trim().min(4).max(400),
  level3: z.string().trim().min(4).max(500),
});
export type TurnProgressiveHints = z.infer<typeof TurnProgressiveHintsSchema>;

export interface TurnHintResponse {
  turnIndex: number;
  hints: TurnProgressiveHints;
  cached: boolean;
}

export const InterviewTurnRecordSchema = z.object({
  turnIndex: z.number().int().min(1),
  question: z.string().trim().min(1),
  intent: z.string().trim().min(1),
  evidence: CodeEvidenceSchema,
  codeSnippet: z.string(),
  codeSlice: CodeSliceSchema.optional(),
  isFollowUp: z.boolean().optional().default(false),
  interviewerReaction: z.string().trim().min(1).optional(),
  userAnswer: z.string().optional(),
  turnFeedback: z.string().optional(),
  evaluation: TurnEvaluationSchema.optional(),
  practiceAttempts: z.array(TurnPracticeAttemptSchema).optional(),
  challenge: CodeChallengeSchema.optional(),
  progressiveHints: TurnProgressiveHintsSchema.optional(),
  durationSec: z.number().int().min(0).max(MAX_TURN_DURATION_SEC).optional(),
  answeredAt: z.string().optional(),
});
export type InterviewTurnRecord = z.infer<typeof InterviewTurnRecordSchema>;

export interface RetryTurnPracticeResponse {
  turnIndex: number;
  previousEvaluation?: TurnEvaluation;
  attempt: TurnPracticeAttempt;
  deltaTotalScore?: number;
  deltaDepthScore?: number;
  session: InterviewSessionState;
}

export const InterviewBlueprintDimensionSchema = z.enum([
  'core_flow',
  'edge_and_fault',
  'concurrency_perf',
  'architecture',
  'jd_deep_dive',
  'testing_evolution',
]);
export type InterviewBlueprintDimension = z.infer<typeof InterviewBlueprintDimensionSchema>;

export const BlueprintRoundKindSchema = z.enum(['standard', 'stress_test', 'retrospective']);
export type BlueprintRoundKind = z.infer<typeof BlueprintRoundKindSchema>;

export const InterviewBlueprintItemSchema = z.object({
  turnIndex: z.number().int().min(1),
  dimension: InterviewBlueprintDimensionSchema,
  label: z.string().trim().min(1),
  focusPrompt: z.string().trim().min(2),
  targetFilePath: z.string().optional(),
  targetSymbolName: z.string().optional(),
  hotspotId: z.string().trim().min(1).optional(),
  roundKind: BlueprintRoundKindSchema.optional(),
});
export type InterviewBlueprintItem = z.infer<typeof InterviewBlueprintItemSchema>;

export const InterviewSessionStateSchema = z.object({
  id: z.string().trim().min(1),
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  commitSha: z.string().trim().min(7),
  targetRole: TargetRoleSchema,
  strictness: InterviewStrictnessSchema,
  companyStyle: CompanyStyleSchema.optional(),
  seniority: SenioritySchema.optional(),
  interviewMode: InterviewModeSchema.optional(),
  introPitch: z.string().optional(),
  introStatus: IntroRoundStatusSchema.optional(),
  focusNote: z.string(),
  jdText: z.string(),
  status: SessionStatusSchema,
  currentTurn: z.number().int().min(1),
  maxTurns: z.number().int().min(1),
  repoAnalysis: RepoAnalysisResultSchema,
  matchedHotspots: z.array(HotspotItemSchema).optional(),
  blueprint: z.array(InterviewBlueprintItemSchema).optional(),
  turns: z.array(InterviewTurnRecordSchema),
  report: DiagnosticReportSchema.optional(),
  reportMarkdown: z.string().optional(),
  tokenUsed: z.number().int().nonnegative(),
  llmMode: LlmModeSchema,
  isPrivateRepo: z.boolean().optional().default(false),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type InterviewSessionState = z.infer<typeof InterviewSessionStateSchema>;

export const InterviewSessionSummarySchema = z.object({
  id: z.string().trim().min(1),
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  commitSha: z.string().trim().min(7),
  targetRole: TargetRoleSchema,
  strictness: InterviewStrictnessSchema,
  companyStyle: CompanyStyleSchema.optional(),
  seniority: SenioritySchema.optional(),
  interviewMode: InterviewModeSchema.optional(),
  status: SessionStatusSchema,
  currentTurn: z.number().int().min(1),
  maxTurns: z.number().int().min(1),
  overallScore: z.number().int().min(0).max(100).optional(),
  llmMode: LlmModeSchema,
  isPrivateRepo: z.boolean().optional().default(false),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type InterviewSessionSummary = z.infer<typeof InterviewSessionSummarySchema>;

export const SharedTurnSummarySchema = z.object({
  turnIndex: z.number().int().min(1),
  question: z.string().trim().min(1),
  intent: z.string().trim().min(1),
  evidence: CodeEvidenceSchema,
  isFollowUp: z.boolean().optional(),
  durationSec: z.number().int().min(0).max(MAX_TURN_DURATION_SEC).optional(),
  evaluation: TurnEvaluationSchema.optional(),
});
export type SharedTurnSummary = z.infer<typeof SharedTurnSummarySchema>;

export const SharedReportPayloadSchema = z.object({
  id: z.string().trim().min(1),
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  commitSha: z.string().trim().min(7),
  targetRole: TargetRoleSchema,
  strictness: InterviewStrictnessSchema,
  companyStyle: CompanyStyleSchema.optional(),
  seniority: SenioritySchema.optional(),
  maxTurns: z.number().int().min(1),
  llmMode: LlmModeSchema,
  report: DiagnosticReportSchema,
  reportMarkdown: z.string(),
  turns: z.array(SharedTurnSummarySchema),
  createdAt: z.string(),
});
export type SharedReportPayload = z.infer<typeof SharedReportPayloadSchema>;

export type SseInterviewStage =
  | 'evaluating_answer'
  | 'selecting_evidence'
  | 'verifying_evidence'
  | 'generating_question'
  | 'generating_report';

export type SseInterviewEvent =
  | { type: 'stage'; stage: SseInterviewStage; message: string }
  | { type: 'turn_evaluated'; turnIndex: number; evaluation: TurnEvaluation }
  | { type: 'turn_chunk'; turnIndex: number; delta: string }
  | { type: 'turn_chunk_reset'; turnIndex: number }
  | { type: 'turn_ready'; session: InterviewSessionState }
  | { type: 'report_ready'; session: InterviewSessionState }
  | { type: 'error'; code: string; message: string };

export type InterviewJobStage =
  | 'metadata_gate'
  | 'fetching_tree'
  | 'filtering_noise'
  | 'scoring_and_graph'
  | 'extracting_ast'
  | 'generating_first_turn';

export interface InterviewJobStageEntry {
  stage: InterviewJobStage;
  message: string;
  elapsedMs: number;
  stats?: Record<string, number | string>;
}

export interface InterviewJobSnapshot {
  jobId: string;
  status: 'running' | 'completed' | 'failed';
  stages: InterviewJobStageEntry[];
  sessionId?: string;
  error?: { code: string; message: string; details?: Record<string, unknown> };
  updatedAt: string;
}

export type SseJobEvent =
  | {
      type: 'job_stage';
      stage: InterviewJobStage;
      message: string;
      elapsedMs: number;
      stats?: Record<string, number | string>;
    }
  | { type: 'job_completed'; sessionId: string; session: InterviewSessionState }
  | { type: 'job_error'; code: string; message: string; details?: Record<string, unknown> };
