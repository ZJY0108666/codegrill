import { describe, expect, it } from 'vitest';
import { extractJdKeywords, scoreAndSelectFiles } from '../file-scorer';

describe('file-scorer', () => {
  it('extracts both English technical tokens and mapped Chinese keywords', () => {
    const keywords = extractJdKeywords('熟悉 Redis 缓存、JWT 鉴权、并发控制与 router 设计');
    expect(keywords).toContain('redis');
    expect(keywords).toContain('cache');
    expect(keywords).toContain('jwt');
    expect(keywords).toContain('auth');
    expect(keywords).toContain('concurrent');
    expect(keywords).toContain('router');
  });

  it('prioritizes core JD-matching source files over tests and tiny files', () => {
    const selected = scoreAndSelectFiles(
      [
        { path: 'src/auth/token.service.ts', sizeBytes: 5_200, language: 'typescript' },
        { path: 'src/auth/__tests__/token.service.test.ts', sizeBytes: 4_800, language: 'typescript' },
        { path: 'src/index.ts', sizeBytes: 120, language: 'typescript' },
        { path: 'src/cache/redis.adapter.ts', sizeBytes: 6_100, language: 'typescript' },
        { path: 'examples/demo.ts', sizeBytes: 3_000, language: 'typescript' },
        { path: 'examples/auth/router.ts', sizeBytes: 5_000, language: 'typescript' },
      ],
      '负责后端鉴权与缓存架构，熟悉 Redis、Token 校验。',
      'backend',
      2,
    );

    expect(selected.map((f) => f.path)).toEqual([
      'src/auth/token.service.ts',
      'src/cache/redis.adapter.ts',
    ]);
    expect(selected[0]?.scoreReasons.some((r) => r.startsWith('kw:'))).toBe(true);
  });

  it('penalizes top-level examples and tests directories cleanly', () => {
    const selected = scoreAndSelectFiles(
      [
        { path: 'examples/route-middleware/index.js', sizeBytes: 4_000, language: 'javascript' },
        { path: 'lib/application.js', sizeBytes: 4_000, language: 'javascript' },
      ],
      '负责后端路由与中间件架构设计。',
      'backend',
      1,
    );
    expect(selected[0]?.path).toBe('lib/application.js');
  });

  it('penalizes pure type definition files below executable logic files', () => {
    const selected = scoreAndSelectFiles(
      [
        { path: 'src/types.ts', sizeBytes: 4_000, language: 'typescript' },
        { path: 'src/cache.ts', sizeBytes: 4_000, language: 'typescript' },
      ],
      '负责缓存架构设计与性能优化。',
      'backend',
      2,
    );
    expect(selected[0]?.path).toBe('src/cache.ts');
    expect(selected.find((f) => f.path === 'src/types.ts')?.scoreReasons).toContain(
      'penalty:type-def',
    );
  });
});
