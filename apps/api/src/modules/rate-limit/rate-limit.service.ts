import crypto from 'node:crypto';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { validateEnv } from '../../config/env';

export interface RateLimitDecision {
  allowed: boolean;
  failClosed: boolean;
  reason?: string;
  ipCount?: number;
  globalCount?: number;
}

export interface AtomicCounterClient {
  connect?(): Promise<void>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  quit(): Promise<string | void>;
}

export interface RateLimitOptions {
  nodeEnv: 'development' | 'test' | 'production';
  dailyIpLimit: number;
  dailyGlobalLimit: number;
  client?: AtomicCounterClient | null;
}

const DAILY_TTL_SECONDS = 86_400;

function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function hashClientIp(rawIp: string): string {
  return crypto.createHash('sha256').update(rawIp.trim() || 'unknown').digest('hex').slice(0, 24);
}

@Injectable()
export class RateLimitService implements OnModuleDestroy {
  private readonly nodeEnv: 'development' | 'test' | 'production';
  private readonly dailyIpLimit: number;
  private readonly dailyGlobalLimit: number;
  private readonly redis: AtomicCounterClient | null;
  private redisConnected = false;
  private readonly memoryCounters = new Map<string, { count: number; expiresAt: number }>();

  constructor() {
    const env = validateEnv(process.env);
    this.nodeEnv = env.NODE_ENV;
    this.dailyIpLimit = env.RATE_LIMIT_DAILY_IP;
    this.dailyGlobalLimit = env.RATE_LIMIT_DAILY_GLOBAL;

    if (env.REDIS_URL && env.NODE_ENV !== 'test') {
      const client = new Redis(env.REDIS_URL, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: () => null,
      });
      client.on('error', () => {
        this.redisConnected = false;
      });
      client.on('ready', () => {
        this.redisConnected = true;
      });
      this.redis = client;
    } else {
      this.redis = null;
    }
  }

  static createForTesting(options: RateLimitOptions): RateLimitService {
    const instance = Object.create(RateLimitService.prototype) as Record<string, unknown>;
    instance.nodeEnv = options.nodeEnv;
    instance.dailyIpLimit = options.dailyIpLimit;
    instance.dailyGlobalLimit = options.dailyGlobalLimit;
    instance.redis = options.client ?? null;
    instance.redisConnected = Boolean(options.client && !options.client.connect);
    instance.memoryCounters = new Map<string, { count: number; expiresAt: number }>();
    return instance as unknown as RateLimitService;
  }

  private memoryIncr(key: string): number {
    const now = Date.now();
    const existing = this.memoryCounters.get(key);
    if (!existing || now > existing.expiresAt) {
      this.memoryCounters.set(key, {
        count: 1,
        expiresAt: now + DAILY_TTL_SECONDS * 1000,
      });
      return 1;
    }
    existing.count += 1;
    return existing.count;
  }

  private async atomicIncrWithTtl(key: string): Promise<number> {
    if (!this.redis) {
      throw new Error('Redis client is not configured');
    }
    if (!this.redisConnected && this.redis.connect) {
      await this.redis.connect();
      this.redisConnected = true;
    }
    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, DAILY_TTL_SECONDS);
    }
    return count;
  }

  async consumeInterviewQuota(clientIp: string): Promise<RateLimitDecision> {
    const dateKey = getUtcDateKey();
    const ipHash = hashClientIp(clientIp);
    const ipKey = `codegrill:quota:ip:${dateKey}:${ipHash}`;
    const globalKey = `codegrill:quota:global:${dateKey}`;

    let ipCount: number;
    let globalCount: number;

    if (this.redis) {
      try {
        ipCount = await this.atomicIncrWithTtl(ipKey);
        globalCount = await this.atomicIncrWithTtl(globalKey);
      } catch {
        this.redisConnected = false;
        if (this.nodeEnv === 'production') {
          return {
            allowed: false,
            failClosed: true,
            reason: '限流服务暂不可用，为保护成本已触发安全熔断。',
          };
        }
        ipCount = this.memoryIncr(ipKey);
        globalCount = this.memoryIncr(globalKey);
      }
    } else if (this.nodeEnv === 'production') {
      return {
        allowed: false,
        failClosed: true,
        reason: '限流服务暂不可用，为保护成本已触发安全熔断。',
      };
    } else {
      ipCount = this.memoryIncr(ipKey);
      globalCount = this.memoryIncr(globalKey);
    }

    if (ipCount > this.dailyIpLimit) {
      return {
        allowed: false,
        failClosed: false,
        ipCount,
        globalCount,
        reason: `已达到单 IP 每日模拟面试上限（${this.dailyIpLimit} 次/天），请明天再试。`,
      };
    }

    if (globalCount > this.dailyGlobalLimit) {
      return {
        allowed: false,
        failClosed: false,
        ipCount,
        globalCount,
        reason: `已达到全站每日模拟面试预算上限（${this.dailyGlobalLimit} 次/天），请明天再试。`,
      };
    }

    return {
      allowed: true,
      failClosed: false,
      ipCount,
      globalCount,
    };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => undefined);
    }
  }
}
