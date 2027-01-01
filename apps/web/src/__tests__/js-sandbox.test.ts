import { describe, expect, it } from 'vitest';
import { buildWorkerSource, deepEqual, formatSandboxValue } from '../lib/js-sandbox';

describe('js-sandbox helpers', () => {
  it('compares primitives, NaN, arrays, and key-order-independent objects accurately', () => {
    expect(deepEqual(1, 1)).toBe(true);
    expect(deepEqual(Number.NaN, Number.NaN)).toBe(true);
    expect(deepEqual(null, {})).toBe(false);
    expect(deepEqual([1, { b: 2, a: 3 }], [1, { a: 3, b: 2 }])).toBe(true);
    expect(deepEqual([1, 2], [2, 1])).toBe(false);
    expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  });

  it('formats sandbox outputs and generates isolated worker source', () => {
    expect(formatSandboxValue(undefined)).toBe('undefined');
    expect(formatSandboxValue('ok')).toBe('"ok"');
    expect(formatSandboxValue([1, 2])).toBe('[1,2]');

    const src = buildWorkerSource();
    expect(src).toContain('self.onmessage');
    expect(src).toContain('new Function');
    expect(src).toContain('__CG_UNDEFINED__');
    expect(src).not.toContain('\\n;return typeof ');
  });
});
