import { describe, expect, it } from 'vitest';
import {
  HotspotItemSchema,
  type HotspotStackId,
  type TechStackFingerprint,
} from '@codegrill/shared';
import { HOTSPOT_BANK, matchHotspots } from '../hotspot-bank';

const ALL_STACKS: HotspotStackId[] = [
  'react_nextjs',
  'ts_node_nestjs',
  'redis',
  'sql_prisma',
  'go_gin',
  'python_fastapi',
  'rust_tokio',
  'java_spring',
  'http_sse_security',
];

describe('hotspot-bank', () => {
  it('validates all hotspot entries against schema and covers all 9 mainstream stacks', () => {
    const covered = new Set<HotspotStackId>();
    const ids = new Set<string>();
    for (const item of HOTSPOT_BANK) {
      const parsed = HotspotItemSchema.safeParse(item);
      expect(parsed.success, `invalid hotspot ${item.id}`).toBe(true);
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);
      covered.add(item.stack);
    }
    expect(HOTSPOT_BANK.length).toBeGreaterThanOrEqual(27);
    for (const stack of ALL_STACKS) {
      expect(covered.has(stack), `missing stack ${stack}`).toBe(true);
    }
  });

  it('ranks hotspots by repo fingerprints + JD overlap with multi-stack diversity', () => {
    const goRedisFps: TechStackFingerprint[] = [
      {
        id: 'gin',
        name: 'Go / Gin',
        category: 'backend',
        evidenceSource: 'manifest:go.mod + import:router.go',
        confidence: 0.95,
      },
      {
        id: 'redis',
        name: 'Redis',
        category: 'cache_queue',
        evidenceSource: 'manifest:go.mod',
        confidence: 0.78,
      },
      {
        id: 'postgresql',
        name: 'PostgreSQL',
        category: 'database',
        evidenceSource: 'manifest:go.mod',
        confidence: 0.78,
      },
    ];

    const matched = matchHotspots({
      fingerprints: goRedisFps,
      jdText: '负责高并发 Go API 服务开发，熟悉 Gin 中间件、Redis 缓存击穿与分布式锁限流、PostgreSQL 索引。',
      targetRole: 'backend',
      seniority: 'senior',
      companyStyle: 'ali_meituan',
      limit: 6,
    });

    expect(matched).toHaveLength(6);
    const stacks = new Set(matched.map((item) => item.stack));
    expect(stacks.has('go_gin')).toBe(true);
    expect(stacks.has('redis')).toBe(true);
    expect(stacks.has('sql_prisma')).toBe(true);
    // Multi-stack diversity cap (max 2 per stack when >= 3 stacks detected)
    for (const stack of stacks) {
      const count = matched.filter((item) => item.stack === stack).length;
      expect(count).toBeLessThanOrEqual(2);
    }
  });

  it('calibrates ordering by seniority and company style and stays non-empty on cold start', () => {
    const reactFps: TechStackFingerprint[] = [
      {
        id: 'react',
        name: 'React',
        category: 'frontend',
        evidenceSource: 'manifest:package.json',
        confidence: 0.95,
      },
      {
        id: 'nextjs',
        name: 'Next.js',
        category: 'frontend',
        evidenceSource: 'manifest:package.json',
        confidence: 0.95,
      },
    ];

    const internTop = matchHotspots({
      fingerprints: reactFps,
      jdText: '负责 React 前端开发与状态管理性能优化。',
      targetRole: 'frontend',
      seniority: 'intern',
      companyStyle: 'general',
      limit: 4,
    });
    const seniorTop = matchHotspots({
      fingerprints: reactFps,
      jdText: '负责 Next.js 架构设计与缓存一致性优化。',
      targetRole: 'frontend',
      seniority: 'senior',
      companyStyle: 'faang_en',
      limit: 4,
    });

    expect(internTop[0]?.seniority).not.toBe('senior');
    expect(seniorTop[0]?.seniority).toBe('senior');
    expect(internTop.map((i) => i.id)).not.toEqual(seniorTop.map((i) => i.id));

    // Cold start with empty fingerprints must still return diverse baseline hotspots
    const fallback = matchHotspots({
      fingerprints: [],
      jdText: '通用软件开发工程师',
      targetRole: 'backend',
      limit: 4,
    });
    expect(fallback.length).toBe(4);
    expect(fallback.some((item) => item.stack === 'http_sse_security')).toBe(true);
  });
});
