import { z } from 'zod';

export const ChallengeLanguageSchema = z.enum([
  'javascript',
  'typescript',
  'python',
  'go',
  'java',
  'rust',
  'other',
]);
export type ChallengeLanguage = z.infer<typeof ChallengeLanguageSchema>;

export const ReviewTaskTypeSchema = z.enum(['bug_fix', 'edge_hardening', 'refactor']);
export type ReviewTaskType = z.infer<typeof ReviewTaskTypeSchema>;

export const ChallengeTestCaseSchema = z.object({
  name: z.string().trim().min(1).max(80),
  args: z.array(z.unknown()).max(6),
  expected: z.unknown(),
});
export type ChallengeTestCase = z.infer<typeof ChallengeTestCaseSchema>;

export const SandboxCodeChallengeSchema = z.object({
  mode: z.literal('sandbox').optional().default('sandbox'),
  language: z.enum(['javascript', 'typescript']).optional().default('javascript'),
  title: z.string().trim().min(2).max(80),
  description: z.string().trim().min(10).max(900),
  functionName: z.string().regex(/^[A-Za-z_$][A-Za-z0-9_$]*$/, '函数名不合法'),
  starterCode: z.string().trim().min(10).max(3_000),
  referenceSolution: z.string().trim().min(10).max(4_000),
  tests: z.array(ChallengeTestCaseSchema).min(3).max(8),
  hint: z.string().trim().max(240).optional(),
  source: z.enum(['llm', 'bank']).optional().default('llm'),
  fallbackReason: z.string().trim().max(240).optional(),
});
export type SandboxCodeChallenge = z.infer<typeof SandboxCodeChallengeSchema>;

export const ReviewCodeChallengeSchema = z.object({
  mode: z.literal('review'),
  language: z.enum(['python', 'go', 'java', 'rust', 'other']),
  taskType: ReviewTaskTypeSchema.optional().default('edge_hardening'),
  filePath: z.string().trim().min(1).max(300),
  symbolName: z.string().trim().min(1).max(160),
  title: z.string().trim().min(2).max(80),
  description: z.string().trim().min(10).max(1_000),
  starterCode: z.string().trim().min(10).max(4_000),
  referenceSolution: z.string().trim().min(10).max(4_000),
  checklist: z.array(z.string().trim().min(2).max(200)).min(3).max(5),
  hint: z.string().trim().max(240).optional(),
  source: z.enum(['llm', 'bank']).optional().default('llm'),
  fallbackReason: z.string().trim().max(240).optional(),
});
export type ReviewCodeChallenge = z.infer<typeof ReviewCodeChallengeSchema>;

export const CodeChallengeSchema = z.union([
  ReviewCodeChallengeSchema,
  SandboxCodeChallengeSchema,
]);
export type CodeChallenge = z.infer<typeof CodeChallengeSchema>;

export const GenerateChallengeRequestSchema = z.object({
  preferBank: z.boolean().optional().default(false),
});
export type GenerateChallengeRequest = z.infer<typeof GenerateChallengeRequestSchema>;

export const ReviewChallengeRequestSchema = z.object({
  code: z
    .string()
    .trim()
    .min(10, '提交的代码至少需要 10 个字符。')
    .max(6_000, '单次评审代码不能超过 6,000 个字符。'),
});
export type ReviewChallengeRequest = z.infer<typeof ReviewChallengeRequestSchema>;

export const CodeReviewVerdictSchema = z.enum(['pass', 'partial', 'needs_work']);
export type CodeReviewVerdict = z.infer<typeof CodeReviewVerdictSchema>;

export const CodeReviewCheckItemSchema = z.object({
  dimension: z.enum(['correctness', 'edge_cases', 'idiomatic_perf']),
  label: z.string().trim().min(1).max(40),
  passed: z.boolean(),
  detail: z.string().trim().min(2).max(320),
});
export type CodeReviewCheckItem = z.infer<typeof CodeReviewCheckItemSchema>;

export const CodeReviewLineNoteSchema = z.object({
  line: z.number().int().min(1).optional(),
  severity: z.enum(['issue', 'suggestion', 'praise']),
  comment: z.string().trim().min(2).max(320),
});
export type CodeReviewLineNote = z.infer<typeof CodeReviewLineNoteSchema>;

export const CodeChallengeReviewResultSchema = z.object({
  verdict: CodeReviewVerdictSchema,
  score: z.number().int().min(0).max(100),
  summary: z.string().trim().min(4).max(400),
  checks: z.array(CodeReviewCheckItemSchema).min(3).max(5),
  lineNotes: z.array(CodeReviewLineNoteSchema).max(6).optional().default([]),
  improvements: z.array(z.string().trim().min(2).max(260)).min(1).max(4),
  source: z.enum(['llm', 'heuristic']).optional().default('llm'),
});
export type CodeChallengeReviewResult = z.infer<typeof CodeChallengeReviewResultSchema>;
