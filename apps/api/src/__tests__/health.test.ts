import { describe, expect, it } from 'vitest';
import { validateEnv } from '../config/env';
import { HealthController } from '../health/health.controller';

describe('HealthController', () => {
  it('returns ok status payload', () => {
    const controller = new HealthController();
    const res = controller.check();
    expect(res.status).toBe('ok');
    expect(res.service).toBe('codegrill-api');
    expect(res.phase).toBe('phase-0');
    expect(Number.isNaN(Date.parse(res.timestamp))).toBe(false);
  });
});

describe('validateEnv', () => {
  it('parses valid defaults', () => {
    const env = validateEnv({});
    expect(env.API_PORT).toBe(3001);
    expect(env.RATE_LIMIT_DAILY_IP).toBe(5);
    expect(env.LLM_FAST_MODEL).toBe('deepseek-chat');
  });

  it('throws on invalid API_PORT or LLM_BASE_URL', () => {
    expect(() => validateEnv({ API_PORT: '99999' })).toThrow(
      /Invalid API environment configuration/,
    );
    expect(() => validateEnv({ LLM_BASE_URL: 'not-a-url' })).toThrow(
      /Invalid API environment configuration/,
    );
  });
});
