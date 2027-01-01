import { describe, expect, it } from 'vitest';
import {
  applyMetricsToReportMarkdown,
  applyStarMetrics,
  joinAllStarsPlainText,
  splitStarSegments,
  toPlainResumeText,
} from '../lib/star-format';

describe('star-format helpers', () => {
  it('splits Chinese, English, and metric placeholders into indexed segments', () => {
    const zh = splitStarSegments('去重并发请求，重复率下降 [填入实际指标]，P95 延迟 [补充耗时]。');
    expect(zh.filter((s) => s.type === 'placeholder')).toEqual([
      { type: 'placeholder', index: 0, raw: '[填入实际指标]', label: '填入实际指标' },
      { type: 'placeholder', index: 1, raw: '[补充耗时]', label: '补充耗时' },
    ]);

    const en = splitStarSegments('Reduced duplicate calls ([insert real metric] / [X%] / [N ms]).');
    expect(en.filter((s) => s.type === 'placeholder')).toEqual([
      { type: 'placeholder', index: 0, raw: '[insert real metric]', label: 'insert real metric' },
      { type: 'placeholder', index: 1, raw: '[X%]', label: 'X%' },
      { type: 'placeholder', index: 2, raw: '[N ms]', label: 'N ms' },
    ]);
  });

  it('applies metric replacements and strips markdown syntax for single and multi-line bullets', () => {
    const md =
      '- **前端请求去重**：基于 `useSWRHandler` 实现窗口合并（重复请求减少 `[填入实际指标]`）。';
    expect(toPlainResumeText(md)).toBe(
      '前端请求去重：基于 useSWRHandler 实现窗口合并（重复请求减少 [填入实际指标]）。',
    );
    expect(toPlainResumeText(md, { 0: '62%' })).toBe(
      '前端请求去重：基于 useSWRHandler 实现窗口合并（重复请求减少 62%）。',
    );
    expect(applyStarMetrics(md, { 0: '   ' })).toBe(md);

    const multi = '- **背景**：并发请求冲突。\n- **做法**：加锁去重。\n- **结果**：降低 [填入实际指标]';
    expect(toPlainResumeText(multi, { 0: '48%' })).toBe(
      '背景：并发请求冲突。 做法：加锁去重。 结果：降低 48%',
    );
  });

  it('joins multiple STAR sentences and merges metrics into exported report markdown', () => {
    const stars = [
      { markdown: '- **缓存治理**：降低 `[填入实际指标]`。', result: '减少 [填入实际指标]' },
      { markdown: '- **Middleware**：adopted `withMiddleware` ([insert real metric]).' },
    ];
    const joined = joinAllStarsPlainText(stars, (idx) =>
      idx === 0 ? { 0: '40% 内存' } : { 0: '12 services' },
    );
    expect(joined).toBe(
      '• 缓存治理：降低 40% 内存。\n• Middleware：adopted withMiddleware (12 services).',
    );

    const reportMd = `# Report\n${stars[0]!.markdown}\n- **R**: ${stars[0]!.result}\n${stars[1]!.markdown}`;
    const merged = applyMetricsToReportMarkdown(reportMd, stars, (idx) =>
      idx === 0 ? { 0: '40% 内存' } : { 0: '12 services' },
    );
    expect(merged).toContain('降低 `40% 内存`');
    expect(merged).toContain('减少 40% 内存');
    expect(merged).toContain('(12 services)');
  });
});
