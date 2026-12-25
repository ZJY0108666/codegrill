import { z } from 'zod';
import { CodeEvidenceSchema, DiagnosticReportSchema, TargetRoleSchema } from './interview';
import { RepoAnalysisResultSchema } from './repo-analysis';

export const SessionStatusSchema = z.enum(['INTERVIEWING', 'COMPLETED', 'FAILED']);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const LlmModeSchema = z.enum(['live', 'mock']);
export type LlmMode = z.infer<typeof LlmModeSchema>;

export const SubmitAnswerRequestSchema = z.object({
  answer: z
    .string()
    .trim()
    .min(5, '回答至少需要 5 个字符，请简要阐述你的实现思路或取舍。')
    .max(4_000, '单轮回答不能超过 4,000 个字符。'),
});
export type SubmitAnswerRequest = z.infer<typeof SubmitAnswerRequestSchema>;

export const InterviewTurnRecordSchema = z.object({
  turnIndex: z.number().int().min(1),
  question: z.string().trim().min(1),
  intent: z.string().trim().min(1),
  evidence: CodeEvidenceSchema,
  codeSnippet: z.string(),
  userAnswer: z.string().optional(),
  turnFeedback: z.string().optional(),
  answeredAt: z.string().optional(),
});
export type InterviewTurnRecord = z.infer<typeof InterviewTurnRecordSchema>;

export const InterviewSessionStateSchema = z.object({
  id: z.string().trim().min(1),
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  commitSha: z.string().trim().min(7),
  targetRole: TargetRoleSchema,
  jdText: z.string(),
  status: SessionStatusSchema,
  currentTurn: z.number().int().min(1),
  maxTurns: z.number().int().min(1),
  repoAnalysis: RepoAnalysisResultSchema,
  turns: z.array(InterviewTurnRecordSchema),
  report: DiagnosticReportSchema.optional(),
  reportMarkdown: z.string().optional(),
  tokenUsed: z.number().int().nonnegative(),
  llmMode: LlmModeSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type InterviewSessionState = z.infer<typeof InterviewSessionStateSchema>;

export type SseInterviewEvent =
  | { type: 'turn_chunk'; turnIndex: number; delta: string }
  | { type: 'turn_ready'; session: InterviewSessionState }
  | { type: 'report_ready'; session: InterviewSessionState }
  | { type: 'error'; code: string; message: string };
