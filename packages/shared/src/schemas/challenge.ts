import { z } from 'zod';

export const ChallengeTestCaseSchema = z.object({
  name: z.string().trim().min(1).max(80),
  args: z.array(z.unknown()).max(6),
  expected: z.unknown(),
});
export type ChallengeTestCase = z.infer<typeof ChallengeTestCaseSchema>;

export const CodeChallengeSchema = z.object({
  title: z.string().trim().min(2).max(80),
  description: z.string().trim().min(10).max(900),
  functionName: z.string().regex(/^[A-Za-z_$][A-Za-z0-9_$]*$/, '函数名不合法'),
  starterCode: z.string().trim().min(10).max(3_000),
  referenceSolution: z.string().trim().min(10).max(4_000),
  tests: z.array(ChallengeTestCaseSchema).min(3).max(8),
  hint: z.string().trim().max(240).optional(),
  source: z.enum(['llm', 'bank']).optional().default('llm'),
});
export type CodeChallenge = z.infer<typeof CodeChallengeSchema>;

export const GenerateChallengeRequestSchema = z.object({
  preferBank: z.boolean().optional().default(false),
});
export type GenerateChallengeRequest = z.infer<typeof GenerateChallengeRequestSchema>;
