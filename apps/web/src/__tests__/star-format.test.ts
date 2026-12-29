import { describe, expect, it } from 'vitest';
import {
  applyStarMetrics,
  joinAllStarsPlainText,
  splitStarSegments,
  toPlainResumeText,
} from '../lib/star-format';

describe('star-format helpers', () => {
  it('splits Chinese and English metric placeholders into indexed segments', () => {
    const zh = splitStarSegments('去重并发请求，重复率下降 [填入实际指标]，P95 延迟 [补充耗时]。');
    expect(zh.filter((s) => s.type === 'placeholder')).toEqual([
      { type: 'placeholder', index: 0, raw: '[填入实际指标]', label: '填入实际指标' },
      { type: 'placeholder', index: 1, raw: '[补充耗时]', label: '补充耗时' },
    ]);

    const en = splitStarSegments('Reduced duplicate calls ([insert real metric]).');
    expect(en.filter((s) => s.type === 'placeholder')).toEqual([
      { type: 'placeholder', index: 0, raw: '[insert real metric]', label: 'insert real metric' },
    ]);
  });

  it('applies metric replacements and strips markdown syntax for plain resume copy', () => {
    const md =
      '- **前端请求去重**：基于 `useSWRHandler` 实现窗口合并（重复请求减少 `[填入实际指标]`）。';
    expect(toPlainResumeText(md)).toBe(
      '前端请求去重：基于 useSWRHandler 实现窗口合并（重复请求减少 [填入实际指标]）。',
    );
    expect(toPlainResumeText(md, { 0: '62%' })).toBe(
      '前端请求去重：基于 useSWRHandler 实现窗口合并（重复请求减少 62%）。',
    );
    expect(applyStarMetrics(md, { 0: '   ' })).toBe(md);
  });

  it('joins multiple STAR sentences into clean bulleted plain text', () => {
    const joined = joinAllStarsPlainText(
      [
        { markdown: '- **缓存治理**：降低 `[填入实际指标]`。' },
        { markdown: '- **Middleware**：adopted `withMiddleware` (`[insert real metric]`).' },
      ],
      (idx) => (idx === 0 ? { 0: '40% 内存' } : { 0: '12 services' }),
    );
    expect(joined).toBe(
      '• 缓存治理：降低 40% 内存。\n• Middleware：adopted withMiddleware (12 services).',
    );
  });
});
