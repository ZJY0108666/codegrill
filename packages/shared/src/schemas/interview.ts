import { z } from 'zod';
import { PublicGitHubUrlSchema } from './github';

export const TargetRoleSchema = z.enum(['frontend', 'backend', 'fullstack']);
export type TargetRole = z.infer<typeof TargetRoleSchema>;

export const InterviewStrictnessSchema = z.enum(['gentle', 'standard', 'pressure']);
export type InterviewStrictness = z.infer<typeof InterviewStrictnessSchema>;

export const InterviewRoundsSchema = z.union([z.literal(4), z.literal(6), z.literal(8)]);
export type InterviewRounds = z.infer<typeof InterviewRoundsSchema>;

export const SenioritySchema = z.enum(['intern', 'junior', 'senior']);
export type Seniority = z.infer<typeof SenioritySchema>;

export const CompanyStyleSchema = z.enum([
  'general',
  'bytedance',
  'ali_meituan',
  'tencent',
  'faang_en',
]);
export type CompanyStyle = z.infer<typeof CompanyStyleSchema>;

export const InterviewModeSchema = z.enum(['practice', 'realistic']);
export type InterviewMode = z.infer<typeof InterviewModeSchema>;

export const HotspotStackIdSchema = z.enum([
  'react_nextjs',
  'ts_node_nestjs',
  'redis',
  'sql_prisma',
  'go_gin',
  'python_fastapi',
  'rust_tokio',
  'java_spring',
  'http_sse_security',
]);
export type HotspotStackId = z.infer<typeof HotspotStackIdSchema>;

export const HotspotItemSchema = z.object({
  id: z.string().trim().min(1),
  stack: HotspotStackIdSchema,
  seniority: SenioritySchema,
  companyTags: z.array(CompanyStyleSchema).min(1),
  title: z.string().trim().min(2),
  probeAngle: z.string().trim().min(10),
  commonPitfalls: z.array(z.string().trim().min(4)).min(2).max(4),
  bonusPoints: z.array(z.string().trim().min(4)).min(2).max(4),
});
export type HotspotItem = z.infer<typeof HotspotItemSchema>;

export const DEFAULT_INTERVIEW_TURNS = 6;
export const MAX_INTERVIEW_TURNS = 8;

export const CreateInterviewRequestSchema = z.object({
  repoUrl: PublicGitHubUrlSchema,
  jdText: z
    .string()
    .trim()
    .min(20, '目标岗位 JD 至少需要 20 个字符，以便提取考察重点。')
    .max(8_000, '目标岗位 JD 不能超过 8,000 个字符。'),
  targetRole: TargetRoleSchema,
  strictness: InterviewStrictnessSchema.optional().default('standard'),
  maxTurns: InterviewRoundsSchema.optional().default(DEFAULT_INTERVIEW_TURNS),
  focusNote: z
    .string()
    .trim()
    .max(500, '自述与重点考察方向不能超过 500 个字符。')
    .optional()
    .default(''),
  companyStyle: CompanyStyleSchema.optional().default('general'),
  seniority: SenioritySchema.optional().default('junior'),
  interviewMode: InterviewModeSchema.optional().default('practice'),
  introPitch: z
    .string()
    .trim()
    .max(1_000, '开场自述不能超过 1,000 个字符。')
    .optional()
    .default(''),
  enableIntroRound: z.boolean().optional().default(false),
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

export const TurnRubricSchema = z.object({
  accuracy: z.number().int().min(0).max(25),
  edgeCases: z.number().int().min(0).max(25),
  depthAndTradeoff: z.number().int().min(0).max(25),
  clarity: z.number().int().min(0).max(25),
  totalScore: z.number().int().min(0).max(100),
  missingPoints: z.array(z.string().trim().min(1)).max(5).optional().default([]),
  scoreRationale: z.string().trim().min(2).optional(),
});
export type TurnRubric = z.infer<typeof TurnRubricSchema>;

export const TurnEvaluationSchema = z.object({
  depthScore: z.number().int().min(1).max(5),
  coveredPoints: z.array(z.string().trim().min(1)).max(5),
  gapSummary: z.string().trim().min(2),
  action: z.enum(['follow_up', 'next_topic']),
  referenceAnswerHint: z.string().trim().min(5),
  rubric: TurnRubricSchema.optional(),
});
export type TurnEvaluation = z.infer<typeof TurnEvaluationSchema>;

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

export const DimensionScoreSchema = z.object({
  codeDepth: z.number().int().min(0).max(100),
  edgeAndFault: z.number().int().min(0).max(100),
  concurrencyPerf: z.number().int().min(0).max(100),
  architecture: z.number().int().min(0).max(100),
  jdAlignment: z.number().int().min(0).max(100),
});
export type DimensionScore = z.infer<typeof DimensionScoreSchema>;

export const DimensionGradeSchema = z.enum(['S', 'A', 'B', 'C', 'D']);
export type DimensionGrade = z.infer<typeof DimensionGradeSchema>;

export const DimensionDetailSchema = z.object({
  score: z.number().int().min(0).max(100),
  grade: DimensionGradeSchema,
  evidenceTurns: z.array(z.number().int().positive()).max(8).optional().default([]),
  rationale: z.string().trim().min(4),
  improvementTip: z.string().trim().min(4),
});
export type DimensionDetail = z.infer<typeof DimensionDetailSchema>;

export const DimensionDetailsMapSchema = z.object({
  codeDepth: DimensionDetailSchema,
  edgeAndFault: DimensionDetailSchema,
  concurrencyPerf: DimensionDetailSchema,
  architecture: DimensionDetailSchema,
  jdAlignment: DimensionDetailSchema,
});
export type DimensionDetailsMap = z.infer<typeof DimensionDetailsMapSchema>;

export const HotspotCoverageStatusSchema = z.enum(['mastered', 'partial', 'missed']);
export type HotspotCoverageStatus = z.infer<typeof HotspotCoverageStatusSchema>;

export const HotspotCoverageItemSchema = z.object({
  hotspotId: z.string().trim().min(1),
  title: z.string().trim().min(2),
  stack: HotspotStackIdSchema.optional(),
  status: HotspotCoverageStatusSchema,
  evidenceFilePath: z.string().trim().min(1).optional(),
  turnIndex: z.number().int().min(1).max(MAX_INTERVIEW_TURNS).optional(),
  gapAndTip: z.string().trim().min(4),
});
export type HotspotCoverageItem = z.infer<typeof HotspotCoverageItemSchema>;

export const HiringVerdictSchema = z.enum(['strong_hire', 'hire', 'borderline', 'no_hire']);
export type HiringVerdict = z.infer<typeof HiringVerdictSchema>;

export const SeniorityBenchmarkSchema = z.object({
  targetSeniority: SenioritySchema,
  companyStyle: CompanyStyleSchema,
  verdict: HiringVerdictSchema,
  paceComment: z.string().trim().min(4),
  avgTurnDurationSec: z.number().int().min(0).max(3_600).optional(),
  overSoftLimitTurns: z.array(z.number().int().min(1).max(MAX_INTERVIEW_TURNS)).max(8).optional(),
  depthTrend: z.string().trim().min(2).optional(),
  nextActionSummary: z.string().trim().min(4),
});
export type SeniorityBenchmark = z.infer<typeof SeniorityBenchmarkSchema>;

export const DiagnosticReportSchema = z.object({
  overallScore: z.number().int().min(0).max(100),
  dimensions: DimensionScoreSchema.optional(),
  dimensionDetails: DimensionDetailsMapSchema.optional(),
  summary: z.string().trim().min(10),
  strengths: z.array(z.string().trim().min(4)).min(1).max(5),
  blindSpots: z.array(BlindSpotItemSchema).min(1).max(6),
  starRewrites: z.array(StarRewriteSchema).min(2).max(3),
  englishStarRewrites: z.array(StarRewriteSchema).max(3).optional(),
  hotspotCoverage: z.array(HotspotCoverageItemSchema).max(10).optional(),
  seniorityBenchmark: SeniorityBenchmarkSchema.optional(),
});
export type DiagnosticReport = z.infer<typeof DiagnosticReportSchema>;

export const ReportCorePartSchema = DiagnosticReportSchema.omit({
  starRewrites: true,
  englishStarRewrites: true,
});
export type ReportCorePart = z.infer<typeof ReportCorePartSchema>;

export const ReportStarPartSchema = z.object({
  starRewrites: z.array(StarRewriteSchema).min(2).max(3),
  englishStarRewrites: z.array(StarRewriteSchema).max(3).optional(),
});
export type ReportStarPart = z.infer<typeof ReportStarPartSchema>;
