import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { validateEnv } from '../../config/env';

interface MemoryCacheEntry {
  value: string;
  expiresAt: number;
}

@Injectable()
export class RepoCacheService implements OnModuleDestroy {
  private readonly memory = new Map<string, MemoryCacheEntry>();
  private readonly redis: Redis | null = null;
  private redisHealthy = false;

  constructor() {
    const env = validateEnv(process.env);
    if (env.REDIS_URL && env.NODE_ENV !== 'test') {
      const client = new Redis(env.REDIS_URL, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: () => null,
      });
      client.on('error', () => {
        this.redisHealthy = false;
      });
      client.on('ready', () => {
        this.redisHealthy = true;
      });
      this.redis = client;
    }
  }

  private async ensureRedisConnected(): Promise<boolean> {
    if (!this.redis) return false;
    if (this.redisHealthy) return true;
    try {
      await this.redis.connect();
      this.redisHealthy = true;
      return true;
    } catch {
      this.redisHealthy = false;
      return false;
    }
  }

  async get<T>(key: string): Promise<T | null> {
    if (await this.ensureRedisConnected()) {
      try {
        const raw = await this.redis?.get(key);
        if (raw) {
          return JSON.parse(raw) as T;
        }
      } catch {
        this.redisHealthy = false;
      }
    }

    const entry = this.memory.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.memory.delete(key);
      return null;
    }
    return JSON.parse(entry.value) as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    const serialized = JSON.stringify(value);
    if (await this.ensureRedisConnected()) {
      try {
        await this.redis?.set(key, serialized, 'EX', ttlSeconds);
        return;
      } catch {
        this.redisHealthy = false;
      }
    }

    this.memory.set(key, {
      value: serialized,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => undefined);
    }
  }
}
