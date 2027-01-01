import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  CodeChallengeReviewResultSchema,
  CodeChallengeSchema,
  type InterviewTurnRecord,
} from '@codegrill/shared';
import {
  buildHeuristicCodeReview,
  buildNativeReviewChallenge,
  isJsSandboxLanguage,
  pickBankChallenge,
  resolveChallengeLanguage,
} from '../challenge-bank';

function runInNodeVm(code: string, functionName: string, args: unknown[]): unknown {
  const context = vm.createContext({ Math, Object, Array, Map, Set, JSON });
  vm.runInContext(code, context, { timeout: 500 });
  const fn = context[functionName] as ((...params: unknown[]) => unknown) | undefined;
  if (typeof fn !== 'function') {
    throw new Error(`Function ${functionName} was not defined`);
  }
  return fn(...args);
}

function makeTurn(filePath: string, symbolName: string, snippet: string): InterviewTurnRecord {
  return {
    turnIndex: 1,
    question: `请说明 ${filePath} 中 ${symbolName} 的边界处理？`,
    intent: '考察异常边界处理与并发安全',
    evidence: { filePath, symbolName, startLine: 10, endLine: 25 },
    codeSnippet: snippet,
    isFollowUp: false,
  };
}

describe('challenge-bank', () => {
  it('all 8 built-in JS bank challenges satisfy schema and pass 100% of tests', () => {
    const probes = [
      { file: 'src/cache/lru.ts', sym: 'evictEntry', intent: 'cache capacity eviction' },
      { file: 'src/utils/serialize.ts', sym: 'stableHashKey', intent: 'stable key serialize' },
      { file: 'src/net/retry.ts', sym: 'onErrorRetry', intent: 'timeout error backoff' },
      { file: 'src/middleware/dedupe.ts', sym: 'dedupeRequest', intent: 'concurrent inflight' },
      { file: 'src/guard/rate-limit.ts', sym: 'allowRequest', intent: 'rate limit token bucket' },
      { file: 'src/store/session.ts', sym: 'dbCall', intent: 'circuit breaker fallback recover' },
      { file: 'src/config/merge.ts', sym: 'mergeConfig', intent: 'safe deep merge prototype' },
      { file: 'src/jobs/pool.ts', sym: 'dispatchBatch', intent: 'worker queue pool schedule' },
    ];

    const titles = new Set<string>();
    for (const probe of probes) {
      const challenge = pickBankChallenge(probe.file, probe.sym, probe.intent, 'typescript');
      const parsed = CodeChallengeSchema.safeParse(challenge);
      expect(parsed.success, `schema failed for ${probe.file}`).toBe(true);
      expect(challenge.mode).toBe('sandbox');
      expect(challenge.language).toBe('typescript');
      expect(challenge.source).toBe('bank');
      titles.add(challenge.title);

      for (const tc of challenge.tests) {
        const actual = runInNodeVm(challenge.referenceSolution, challenge.functionName, tc.args);
        expect(actual, `${challenge.title} -> ${tc.name}`).toEqual(tc.expected);
      }
    }
    expect(titles.size).toBe(8);
  });

  it('routes languages strictly by file extension and falls back to indexed language', () => {
    expect(resolveChallengeLanguage('other', 'src/app.tsx')).toBe('typescript');
    expect(resolveChallengeLanguage('other', 'src/index.mjs')).toBe('javascript');
    expect(resolveChallengeLanguage('other', 'flask/app.py')).toBe('python');
    expect(resolveChallengeLanguage('other', 'router/tree.go')).toBe('go');
    expect(resolveChallengeLanguage('other', 'src/error.rs')).toBe('rust');
    expect(resolveChallengeLanguage('other', 'Main.java')).toBe('java');
    expect(resolveChallengeLanguage('go', 'unknown_file')).toBe('go');
    expect(resolveChallengeLanguage(undefined, 'Makefile')).toBe('other');

    expect(isJsSandboxLanguage('javascript')).toBe(true);
    expect(isJsSandboxLanguage('typescript')).toBe(true);
    expect(isJsSandboxLanguage('python')).toBe(false);
    expect(isJsSandboxLanguage('go')).toBe(false);
    expect(isJsSandboxLanguage('rust')).toBe(false);
    expect(isJsSandboxLanguage('java')).toBe(false);
  });

  it('builds native review challenges for Python/Go/Rust/Java with zero JS leakage', () => {
    const cases = [
      {
        lang: 'python' as const,
        file: 'src/flask/app.py',
        sym: 'full_dispatch_request',
        snippet: 'def full_dispatch_request(self):\n    return self.dispatch_request()',
      },
      {
        lang: 'go' as const,
        file: 'gin.go',
        sym: 'handleHTTPRequest',
        snippet: 'func (engine *Engine) handleHTTPRequest(c *Context) {\n    c.Next()\n}',
      },
      {
        lang: 'rust' as const,
        file: 'src/error.rs',
        sym: 'from_msg',
        snippet: 'pub fn from_msg(msg: &str) -> Error {\n    Error::new(msg).unwrap()\n}',
      },
      {
        lang: 'java' as const,
        file: 'src/Service.java',
        sym: 'processOrder',
        snippet: 'public String processOrder(String id) {\n    return repo.find(id);\n}',
      },
    ];

    for (const tc of cases) {
      const challenge = buildNativeReviewChallenge(tc.lang, makeTurn(tc.file, tc.sym, tc.snippet));
      expect(CodeChallengeSchema.safeParse(challenge).success).toBe(true);
      expect(challenge.mode).toBe('review');
      expect(challenge.language).toBe(tc.lang);
      expect(challenge.filePath).toBe(tc.file);
      expect(challenge.symbolName).toBe(tc.sym);
      expect(challenge.checklist.length).toBeGreaterThanOrEqual(3);
      expect(challenge.starterCode).toContain(tc.snippet);
      expect(challenge.referenceSolution).not.toContain('function stableKey');
      expect(challenge.referenceSolution).not.toContain('function lruSimulate');
    }
  });

  it('scores non-JS code submissions heuristically across needs_work, partial, and pass', () => {
    const goChallenge = buildNativeReviewChallenge(
      'go',
      makeTurn('gin.go', 'ServeHTTP', 'func ServeHTTP(w http.ResponseWriter, r *http.Request) {}'),
    );

    const unchanged = buildHeuristicCodeReview(goChallenge, goChallenge.starterCode);
    expect(CodeChallengeReviewResultSchema.safeParse(unchanged).success).toBe(true);
    expect(unchanged.verdict).toBe('needs_work');
    expect(unchanged.source).toBe('heuristic');

    const partial = buildHeuristicCodeReview(
      goChallenge,
      'func ServeHTTP(w http.ResponseWriter, r *http.Request) {\n  if r == nil {\n    return\n  }\n  w.WriteHeader(http.StatusOK)\n}',
    );
    expect(partial.verdict).toBe('partial');

    const passed = buildHeuristicCodeReview(
      goChallenge,
      [
        'func ServeHTTP(ctx context.Context, r *http.Request) error {',
        '  if r == nil {',
        '    return errors.New("nil request")',
        '  }',
        '  if err := ctx.Err(); err != nil {',
        '    return fmt.Errorf("request canceled: %w", err)',
        '  }',
        '  defer cleanup()',
        '  return nil',
        '}',
      ].join('\n'),
    );
    expect(passed.verdict).toBe('pass');
    expect(passed.score).toBeGreaterThanOrEqual(80);
    expect(passed.checks.every((c) => c.passed)).toBe(true);

    // Rust anti-pattern (.unwrap()) must be flagged with a line note
    const rustChallenge = buildNativeReviewChallenge(
      'rust',
      makeTurn('src/error.rs', 'parse', 'pub fn parse(input: &str) -> usize { input.len() }'),
    );
    const rustWithUnwrap = buildHeuristicCodeReview(
      rustChallenge,
      'pub fn parse(input: Option<&str>) -> usize {\n  match input {\n    Some(s) => s.parse::<usize>().unwrap(),\n    None => 0,\n  }\n}',
    );
    expect(rustWithUnwrap.verdict).toBe('partial');
    expect(rustWithUnwrap.lineNotes.some((n) => n.comment.includes('.unwrap()'))).toBe(true);
  });

  it('produces English-only native review challenges and heuristic reviews for faang_en', () => {
    const pyChallenge = buildNativeReviewChallenge(
      'python',
      makeTurn('app/router.py', 'dispatch', 'def dispatch(req):\n    return req'),
      'faang_en',
    );
    expect(pyChallenge.title).not.toMatch(/[\u4e00-\u9fa5]/);
    expect(pyChallenge.description).not.toMatch(/[\u4e00-\u9fa5]/);
    expect(pyChallenge.checklist.every((c) => !/[\u4e00-\u9fa5]/.test(c))).toBe(true);
    expect(pyChallenge.hint).not.toMatch(/[\u4e00-\u9fa5]/);

    const review = buildHeuristicCodeReview(
      pyChallenge,
      'def dispatch(req: dict) -> dict:\n    if req is None:\n        raise ValueError("missing")\n    return req\n',
      'faang_en',
    );
    expect(review.verdict).toBe('pass');
    expect(review.summary).not.toMatch(/[\u4e00-\u9fa5]/);
    expect(review.checks.every((c) => !/[\u4e00-\u9fa5]/.test(c.label) && !/[\u4e00-\u9fa5]/.test(c.detail))).toBe(true);
    expect(review.lineNotes.every((n) => !/[\u4e00-\u9fa5]/.test(n.comment))).toBe(true);
    expect(review.improvements.every((t) => !/[\u4e00-\u9fa5]/.test(t))).toBe(true);
  });
});
