import { z } from 'zod';
import { PublicGitHubUrlSchema } from './github';

export const TargetRoleSchema = z.enum(['frontend', 'backend', 'fullstack']);
export type TargetRole = z.infer<typeof TargetRoleSchema>;

export const MAX_INTERVIEW_TURNS = 6;

export const CreateInterviewRequestSchema = z.object({
  repoUrl: PublicGitHubUrlSchema,
  jdText: z
    .string()
    .trim()
    .min(20, '目标岗位 JD 至少需要 20 个字符，以便提取考察重点。')
    .max(8_000, '目标岗位 JD 不能超过 8,000 个字符。'),
  targetRole: TargetRoleSchema,
});
export type CreateInterviewRequest = z.infer<typeof CreateInterviewRequestSchema>;

export const CodeEvidenceSchema = z
  .object({
    filePath: z.string().trim().min(1),
    symbolName: z.string().trim().min(1),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
  })
  .refine((data) => data.endLine >= data.startLine, {
    message: 'endLine 必须大于或等于 startLine。',
    path: ['endLine'],
  });
export type CodeEvidence = z.infer<typeof CodeEvidenceSchema>;

export const InterviewQuestionSchema = z.object({
  turnIndex: z.number().int().min(1).max(MAX_INTERVIEW_TURNS),
  question: z.string().trim().min(10),
  intent: z.string().trim().min(4),
  evidence: CodeEvidenceSchema,
});
export type InterviewQuestion = z.infer<typeof InterviewQuestionSchema>;

export const BlindSpotItemSchema = z.object({
  title: z.string().trim().min(2),
  severity: z.enum(['high', 'medium', 'low']),
  analysis: z.string().trim().min(10),
  suggestion: z.string().trim().min(5),
  evidence: CodeEvidenceSchema,
});
export type BlindSpotItem = z.infer<typeof BlindSpotItemSchema>;

export const StarRewriteSchema = z.object({
  title: z.string().trim().min(2),
  situation: z.string().trim().min(5),
  task: z.string().trim().min(5),
  action: z.string().trim().min(5),
  result: z.string().trim().min(5),
  markdown: z.string().trim().min(10),
});
export type StarRewrite = z.infer<typeof StarRewriteSchema>;

export const DiagnosticReportSchema = z.object({
  overallScore: z.number().int().min(0).max(100),
  summary: z.string().trim().min(10),
  strengths: z.array(z.string().trim().min(4)).min(1).max(5),
  blindSpots: z.array(BlindSpotItemSchema).min(1).max(6),
  starRewrites: z.array(StarRewriteSchema).min(2).max(3),
});
export type DiagnosticReport = z.infer<typeof DiagnosticReportSchema>;
