import { describe, expect, it, vi } from 'vitest';
import { RateLimitService, type AtomicCounterClient } from '../rate-limit.service';

describe('RateLimitService', () => {
  it('enforces per-IP daily limit using memory fallback in dev/test', async () => {
    const service = RateLimitService.createForTesting({
      nodeEnv: 'test',
      dailyIpLimit: 2,
      dailyGlobalLimit: 10,
    });

    const r1 = await service.consumeInterviewQuota('203.0.113.1');
    const r2 = await service.consumeInterviewQuota('203.0.113.1');
    const r3 = await service.consumeInterviewQuota('203.0.113.1');

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.failClosed).toBe(false);
    expect(r3.reason).toContain('单 IP');
  });

  it('enforces global daily limit across distinct IPs', async () => {
    const service = RateLimitService.createForTesting({
      nodeEnv: 'test',
      dailyIpLimit: 5,
      dailyGlobalLimit: 2,
    });

    expect((await service.consumeInterviewQuota('10.0.0.1')).allowed).toBe(true);
    expect((await service.consumeInterviewQuota('10.0.0.2')).allowed).toBe(true);
    const blocked = await service.consumeInterviewQuota('10.0.0.3');
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toContain('全站');
  });

  it('fails closed in production when Redis is missing or throws', async () => {
    const noRedis = RateLimitService.createForTesting({
      nodeEnv: 'production',
      dailyIpLimit: 5,
      dailyGlobalLimit: 200,
      client: null,
    });
    const d1 = await noRedis.consumeInterviewQuota('198.51.100.2');
    expect(d1.allowed).toBe(false);
    expect(d1.failClosed).toBe(true);

    const brokenRedis: AtomicCounterClient = {
      incr: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      expire: vi.fn().mockResolvedValue(1),
      quit: vi.fn().mockResolvedValue('OK'),
    };
    const withBrokenRedis = RateLimitService.createForTesting({
      nodeEnv: 'production',
      dailyIpLimit: 5,
      dailyGlobalLimit: 200,
      client: brokenRedis,
    });
    const d2 = await withBrokenRedis.consumeInterviewQuota('198.51.100.3');
    expect(d2.allowed).toBe(false);
    expect(d2.failClosed).toBe(true);
  });

  it('uses Redis atomic incr and sets TTL on first hit', async () => {
    const counters = new Map<string, number>();
    const expire = vi.fn().mockResolvedValue(1);
    const client: AtomicCounterClient = {
      incr: vi.fn(async (key: string) => {
        const next = (counters.get(key) ?? 0) + 1;
        counters.set(key, next);
        return next;
      }),
      expire,
      quit: vi.fn().mockResolvedValue('OK'),
    };

    const service = RateLimitService.createForTesting({
      nodeEnv: 'production',
      dailyIpLimit: 2,
      dailyGlobalLimit: 100,
      client,
    });

    const first = await service.consumeInterviewQuota('203.0.113.9');
    expect(first.allowed).toBe(true);
    expect(first.ipCount).toBe(1);
    expect(first.globalCount).toBe(1);
    expect(expire).toHaveBeenCalledTimes(2);
  });

  it('enforces 4x analyze quota bucket independently and fails closed in production', async () => {
    const service = RateLimitService.createForTesting({
      nodeEnv: 'test',
      dailyIpLimit: 1,
      dailyGlobalLimit: 2,
    });

    // Interview quota allows 1/day/IP; analyze quota allows 4/day/IP independently.
    expect((await service.consumeInterviewQuota('203.0.113.5')).allowed).toBe(true);
    expect((await service.consumeInterviewQuota('203.0.113.5')).allowed).toBe(false);

    for (let i = 0; i < 4; i += 1) {
      expect((await service.consumeAnalyzeQuota('203.0.113.5')).allowed).toBe(true);
    }
    const analyzeBlocked = await service.consumeAnalyzeQuota('203.0.113.5');
    expect(analyzeBlocked.allowed).toBe(false);
    expect(analyzeBlocked.reason).toContain('仓库解析');

    const prodNoRedis = RateLimitService.createForTesting({
      nodeEnv: 'production',
      dailyIpLimit: 5,
      dailyGlobalLimit: 200,
      client: null,
    });
    const closed = await prodNoRedis.consumeAnalyzeQuota('203.0.113.5');
    expect(closed.allowed).toBe(false);
    expect(closed.failClosed).toBe(true);
  });

  it('uses atomic Lua eval when available, supports 24x session action quota, and bounds memory counters', async () => {
    const evalMock = vi.fn().mockResolvedValue(1);
    const client: AtomicCounterClient = {
      incr: vi.fn().mockResolvedValue(1),
      expire: vi.fn().mockResolvedValue(1),
      eval: evalMock,
      quit: vi.fn().mockResolvedValue('OK'),
    };
    const redisService = RateLimitService.createForTesting({
      nodeEnv: 'production',
      dailyIpLimit: 1,
      dailyGlobalLimit: 10,
      client,
    });

    const actionRes = await redisService.consumeSessionActionQuota('203.0.113.8');
    expect(actionRes.allowed).toBe(true);
    expect(evalMock).toHaveBeenCalledTimes(2);
    expect(client.incr).not.toHaveBeenCalled();

    const memService = RateLimitService.createForTesting({
      nodeEnv: 'test',
      dailyIpLimit: 1,
      dailyGlobalLimit: 100,
    });
    for (let i = 0; i < 24; i += 1) {
      expect((await memService.consumeSessionActionQuota('203.0.113.7')).allowed).toBe(true);
    }
    const blocked = await memService.consumeSessionActionQuota('203.0.113.7');
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toContain('面试交互');

    const mapRef = (memService as unknown as { memoryCounters: Map<string, unknown> }).memoryCounters;
    for (let i = 0; i < 10_010; i += 1) {
      (memService as unknown as { memoryIncr: (k: string) => number }).memoryIncr(`k-${i}`);
    }
    expect(mapRef.size).toBeLessThanOrEqual(10_000);
  });
});
