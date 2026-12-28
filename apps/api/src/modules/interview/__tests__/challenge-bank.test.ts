import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { CodeChallengeSchema } from '@codegrill/shared';
import { pickBankChallenge } from '../challenge-bank';

function runInNodeVm(code: string, functionName: string, args: unknown[]): unknown {
  const context = vm.createContext({ Math, Object, Array, Map, Set, JSON });
  vm.runInContext(code, context, { timeout: 500 });
  const fn = context[functionName] as ((...params: unknown[]) => unknown) | undefined;
  if (typeof fn !== 'function') {
    throw new Error(`Function ${functionName} was not defined`);
  }
  return fn(...args);
}

describe('challenge-bank', () => {
  it('every built-in bank challenge satisfies schema and passes 100% of its own tests', () => {
    const probes = [
      { file: 'src/cache/lru.ts', sym: 'evictEntry', intent: 'cache capacity eviction' },
      { file: 'src/utils/serialize.ts', sym: 'stableHashKey', intent: 'stable key serialize' },
      { file: 'src/net/retry.ts', sym: 'onErrorRetry', intent: 'timeout error backoff' },
      { file: 'src/middleware/dedupe.ts', sym: 'dedupeRequest', intent: 'concurrent inflight' },
    ];

    for (const probe of probes) {
      const challenge = pickBankChallenge(probe.file, probe.sym, probe.intent);
      const parsed = CodeChallengeSchema.safeParse(challenge);
      expect(parsed.success, `schema failed for ${probe.file}`).toBe(true);
      expect(challenge.source).toBe('bank');

      for (const tc of challenge.tests) {
        const actual = runInNodeVm(challenge.referenceSolution, challenge.functionName, tc.args);
        expect(actual, `${challenge.title} -> ${tc.name}`).toEqual(tc.expected);
      }
    }
  });
});
