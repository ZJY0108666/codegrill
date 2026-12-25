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

  private async consumeQuotaBucket(options: {
    ipKey: string;
    globalKey: string;
    ipLimit: number;
    globalLimit: number;
    label: string;
  }): Promise<RateLimitDecision> {
    let ipCount: number;
    let globalCount: number;

    if (this.redis) {
      try {
        ipCount = await this.atomicIncrWithTtl(options.ipKey);
        globalCount = await this.atomicIncrWithTtl(options.globalKey);
      } catch {
        this.redisConnected = false;
        if (this.nodeEnv === 'production') {
          return {
            allowed: false,
            failClosed: true,
            reason: '限流服务暂不可用，为保护成本已触发安全熔断。',
          };
        }
        ipCount = this.memoryIncr(options.ipKey);
        globalCount = this.memoryIncr(options.globalKey);
      }
    } else if (this.nodeEnv === 'production') {
      return {
        allowed: false,
        failClosed: true,
        reason: '限流服务暂不可用，为保护成本已触发安全熔断。',
      };
    } else {
      ipCount = this.memoryIncr(options.ipKey);
      globalCount = this.memoryIncr(options.globalKey);
    }

    if (ipCount > options.ipLimit) {
      return {
        allowed: false,
        failClosed: false,
        ipCount,
        globalCount,
        reason: `已达到单 IP 每日${options.label}上限（${options.ipLimit} 次/天），请明天再试。`,
      };
    }

    if (globalCount > options.globalLimit) {
      return {
        allowed: false,
        failClosed: false,
        ipCount,
        globalCount,
        reason: `已达到全站每日${options.label}预算上限（${options.globalLimit} 次/天），请明天再试。`,
      };
    }

    return {
      allowed: true,
      failClosed: false,
      ipCount,
      globalCount,
    };
  }

  async consumeInterviewQuota(clientIp: string): Promise<RateLimitDecision> {
    const dateKey = getUtcDateKey();
    const ipHash = hashClientIp(clientIp);
    return this.consumeQuotaBucket({
      ipKey: `codegrill:quota:ip:${dateKey}:${ipHash}`,
      globalKey: `codegrill:quota:global:${dateKey}`,
      ipLimit: this.dailyIpLimit,
      globalLimit: this.dailyGlobalLimit,
      label: '模拟面试',
    });
  }

  async consumeAnalyzeQuota(clientIp: string): Promise<RateLimitDecision> {
    const dateKey = getUtcDateKey();
    const ipHash = hashClientIp(clientIp);
    return this.consumeQuotaBucket({
      ipKey: `codegrill:quota:analyze:ip:${dateKey}:${ipHash}`,
      globalKey: `codegrill:quota:analyze:global:${dateKey}`,
      ipLimit: this.dailyIpLimit * 4,
      globalLimit: this.dailyGlobalLimit * 4,
      label: '仓库解析',
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => undefined);
    }
  }
}
