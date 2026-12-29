import { describe, expect, it } from 'vitest';
import { validateEnv } from '../config/env';
import { HealthController } from '../health/health.controller';
import { TelemetryService } from '../modules/observability/telemetry.service';

describe('HealthController', () => {
  it('returns ok status payload with telemetry snapshot', () => {
    const controller = new HealthController(TelemetryService.createForTesting(500_000));
    const res = controller.check();
    expect(res.status).toBe('ok');
    expect(res.service).toBe('codegrill-api');
    expect(res.version).toBe('1.0.0');
    expect(res.telemetry.sessionsCreated).toBe(0);
    expect(res.storage).toMatchObject({
      mode: 'memory_only',
      healthy: true,
      persistent: false,
    });
    expect(Number.isNaN(Date.parse(res.timestamp))).toBe(false);
    expect(controller.ready().ready).toBe(true);
  });
});

describe('validateEnv', () => {
  it('parses valid defaults', () => {
    const env = validateEnv({});
    expect(env.API_PORT).toBe(3001);
    expect(env.RATE_LIMIT_DAILY_IP).toBe(5);
    expect(env.DAILY_TOKEN_BUDGET_ALERT).toBe(500_000);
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
