import type { TargetRole } from '@codegrill/shared';
import type { FilteredSourceFile } from './file-filter';

export interface ScoredSourceFile extends FilteredSourceFile {
  score: number;
  scoreReasons: string[];
}

const STOPWORDS = new Set([
  'and',
  'the',
  'for',
  'with',
  'that',
  'this',
  'from',
  'are',
  'you',
  'your',
  'will',
  'have',
  'has',
  'not',
  'but',
  'can',
  'all',
  'use',
  'using',
  'used',
  'into',
  'about',
  'more',
  'work',
  'team',
  'good',
  'etc',
]);

const CHINESE_KEYWORD_MAP: Array<[string, string[]]> = [
  ['缓存', ['cache', 'redis', 'memo']],
  ['鉴权', ['auth', 'jwt', 'token', 'guard', 'session']],
  ['认证', ['auth', 'jwt', 'token', 'login', 'oauth']],
  ['并发', ['concurrent', 'lock', 'mutex', 'queue', 'pool', 'worker']],
  ['锁', ['lock', 'mutex']],
  ['路由', ['route', 'router', 'controller', 'handler', 'tree']],
  ['接口', ['api', 'controller', 'handler', 'endpoint', 'route']],
  ['中间件', ['middleware', 'interceptor', 'filter', 'plugin']],
  ['状态', ['state', 'store', 'hook', 'context', 'reducer']],
  ['数据库', ['db', 'database', 'prisma', 'sql', 'repo', 'repository', 'model', 'schema']],
  ['事务', ['transaction', 'tx', 'prisma', 'sql']],
  ['队列', ['queue', 'worker', 'job', 'bull', 'async']],
  ['异步', ['async', 'worker', 'queue', 'promise', 'stream']],
  ['性能', ['perf', 'cache', 'memo', 'pool', 'batch', 'optimize']],
  ['组件', ['component', 'ui', 'view', 'page']],
  ['异常', ['error', 'exception', 'handler', 'retry', 'fallback']],
  ['安全', ['security', 'sanitize', 'validate', 'guard', 'csrf', 'ssrf']],
];

const CORE_DIR_NAMES = new Set([
  'src',
  'app',
  'lib',
  'pkg',
  'internal',
  'core',
  'server',
  'api',
  'services',
  'modules',
  'components',
  'hooks',
  'engine',
]);

const ROLE_HINTS: Record<TargetRole, string[]> = {
  frontend: ['component', 'hook', 'page', 'state', 'store', 'cache', 'use', 'ui', 'client', 'web'],
  backend: [
    'controller',
    'service',
    'server',
    'router',
    'route',
    'middleware',
    'handler',
    'db',
    'repo',
    'model',
    'auth',
    'worker',
    'queue',
  ],
  fullstack: [
    'api',
    'service',
    'controller',
    'route',
    'component',
    'hook',
    'store',
    'auth',
    'schema',
    'prisma',
    'cache',
  ],
};

function isPureTypeFile(lowerPath: string): boolean {
  return (
    lowerPath.endsWith('.d.ts') ||
    /(?:^|\/)(?:types?|interfaces?|typings?)\.tsx?$/.test(lowerPath)
  );
}

function isTestOrExampleFile(lowerPath: string): boolean {
  const padded = `/${lowerPath}`;
  return (
    padded.includes('/__tests__/') ||
    padded.includes('/tests/') ||
    padded.includes('/test/') ||
    padded.includes('/examples/') ||
    padded.includes('/example/') ||
    padded.includes('/docs/') ||
    padded.includes('/fixtures/') ||
    padded.includes('/benchmarks/') ||
    padded.includes('/benchmark/') ||
    lowerPath.endsWith('.test.ts') ||
    lowerPath.endsWith('.test.tsx') ||
    lowerPath.endsWith('.test.js') ||
    lowerPath.endsWith('.spec.ts') ||
    lowerPath.endsWith('.spec.js') ||
    lowerPath.endsWith('_test.go') ||
    lowerPath.endsWith('_test.py') ||
    padded.includes('/test_')
  );
}

export function extractJdKeywords(jdText: string): string[] {
  const keywords = new Set<string>();
  const englishTokens = jdText.toLowerCase().match(/[a-z][a-z0-9_+-]{1,}/g) ?? [];
  for (const token of englishTokens) {
    const cleaned = token.replace(/[+-]+$/g, '');
    if (cleaned.length >= 2 && !STOPWORDS.has(cleaned)) {
      keywords.add(cleaned);
    }
  }

  for (const [zhTerm, mapped] of CHINESE_KEYWORD_MAP) {
    if (jdText.includes(zhTerm)) {
      for (const word of mapped) {
        keywords.add(word);
      }
    }
  }

  return Array.from(keywords);
}

export function scoreAndSelectFiles(
  sourceFiles: FilteredSourceFile[],
  jdText: string,
  targetRole: TargetRole,
  limit = 12,
): ScoredSourceFile[] {
  const jdKeywords = extractJdKeywords(jdText);
  const roleHints = ROLE_HINTS[targetRole];

  const scored = sourceFiles.map((file): ScoredSourceFile => {
    const lowerPath = file.path.toLowerCase();
    const segments = lowerPath.split('/');
    let score = 0;
    const reasons: string[] = [];

    // 1. Core directory boost
    const inCoreDir = segments.slice(0, -1).some((seg) => CORE_DIR_NAMES.has(seg));
    if (inCoreDir) {
      score += 3;
      reasons.push('core-dir');
    } else if (segments.length <= 2) {
      score += 1.5;
      reasons.push('root-module');
    }

    // 2. Role affinity boost
    let roleHits = 0;
    for (const hint of roleHints) {
      if (lowerPath.includes(hint)) {
        roleHits += 1;
        if (roleHits <= 2) {
          score += 2.5;
          reasons.push(`role:${hint}`);
        }
      }
    }

    // 3. JD keyword hits in file path
    let kwHits = 0;
    for (const kw of jdKeywords) {
      if (kw.length < 3) continue;
      if (lowerPath.includes(kw)) {
        kwHits += 1;
        if (kwHits <= 4) {
          score += 3;
          reasons.push(`kw:${kw}`);
        }
      }
    }

    // 4. Size sweet spot (avoid tiny barrel files and overly huge generated files)
    if (file.sizeBytes >= 1_000 && file.sizeBytes <= 45_000) {
      score += 2;
      reasons.push('size:sweet-spot');
    } else if (file.sizeBytes < 300) {
      score -= 1.5;
    } else if (file.sizeBytes > 100_000) {
      score -= 1;
    }

    // 5. Pure type-definition penalty so runtime modules rank first
    if (isPureTypeFile(lowerPath)) {
      score -= 4;
      reasons.push('penalty:type-def');
    }

    // 6. Test / example penalty (strong enough to beat keyword hits in example paths)
    if (isTestOrExampleFile(lowerPath)) {
      score -= 20;
      reasons.push('penalty:test-or-example');
    }

    // 6. Mild preference for shallower files
    if (segments.length <= 4) {
      score += 0.5;
    }

    return {
      ...file,
      score: Number(score.toFixed(2)),
      scoreReasons: reasons,
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.sizeBytes - a.sizeBytes;
  });

  return scored.slice(0, limit);
}
