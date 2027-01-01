import { describe, expect, it } from 'vitest';
import {
  analyzeAnswerSignals,
  appendCodePatch,
  appendRawCodePatch,
  composeRawStructuredAnswer,
  composeStructuredAnswer,
} from '../lib/answer-signals';

describe('answer-signals', () => {
  it('detects code references, edge cases, and tradeoff/metric signals accurately', () => {
    const empty = analyzeAnswerSignals('大概就是直接存起来，使用 col1 和 url2 字段', 'getCache');
    expect(empty).toEqual({
      hasCodeRef: false,
      hasEdgeCase: false,
      hasTradeoffMetric: false,
    });

    const rich = analyzeAnswerSignals(
      '在 [L42] 的 getCache 中做了并发超时重试，并用 LRU 控制内存开销与命中率',
      'CacheService.getCache',
    );
    expect(rich).toEqual({
      hasCodeRef: true,
      hasEdgeCase: true,
      hasTradeoffMetric: true,
    });

    expect(analyzeAnswerSignals('There is a clear trade-off here.', 'foo').hasTradeoffMetric).toBe(
      true,
    );
  });

  it('composes structured 3-part answers and optional code patches without silent truncation', () => {
    const composed = composeStructuredAnswer(
      {
        core: '使用 Map 存储请求 Promise',
        edge: '超时后触发 AbortController',
        tradeoff: '以少量内存换取 P95 降低',
      },
      'if (expired) return null;',
    );
    expect(composed).toContain('【核心实现】使用 Map 存储请求 Promise');
    expect(composed).toContain('【边界与并发】超时后触发 AbortController');
    expect(composed).toContain('【取舍与量化】以少量内存换取 P95 降低');
    expect(composed).toContain('【改写代码】');
    expect(composed).toContain('if (expired) return null;');

    expect(appendCodePatch('思路说明', 'return true;')).toContain('【改写代码】');
    expect(appendCodePatch('纯文字回答', '   ')).toBe('纯文字回答');

    const longRaw = appendRawCodePatch('a'.repeat(4_050), 'return 1;');
    expect(longRaw.length).toBeGreaterThan(4_050);
    const longStructured = composeRawStructuredAnswer({
      core: 'b'.repeat(2_000),
      edge: 'c'.repeat(2_100),
      tradeoff: '',
    });
    expect(longStructured.length).toBeGreaterThan(4_000);
  });
});
