import { z } from 'zod';

export const ApiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
  DATABASE_URL: z.string().min(1).optional(),
  REDIS_URL: z.string().min(1).optional(),
  GITHUB_TOKEN: z.string().optional(),
  LLM_BASE_URL: z.string().url().default('https://api.deepseek.com/v1'),
  LLM_API_KEY: z.string().optional(),
  LLM_FAST_MODEL: z.string().min(1).default('deepseek-chat'),
  LLM_STRONG_MODEL: z.string().min(1).default('deepseek-reasoner'),
  RATE_LIMIT_DAILY_IP: z.coerce.number().int().positive().default(5),
  RATE_LIMIT_DAILY_GLOBAL: z.coerce.number().int().positive().default(200),
});

export type ApiEnv = z.infer<typeof ApiEnvSchema>;

export function validateEnv(rawEnv: Record<string, string | undefined>): ApiEnv {
  const result = ApiEnvSchema.safeParse(rawEnv);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid API environment configuration: ${details}`);
  }
  return result.data;
}
