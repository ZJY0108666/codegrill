import { describe, expect, it } from 'vitest';
import {
  QUESTION_META_DELIMITER,
  TwoStageQuestionStreamParser,
} from '../stream-question-parser';

describe('TwoStageQuestionStreamParser', () => {
  it('never leaks delimiters split across arbitrary chunks', () => {
    const emitted: string[] = [];
    const parser = new TwoStageQuestionStreamParser((delta) => emitted.push(delta), '---META---');

    const chunks = [
      '请说明 getCache ',
      '如何防止并发击穿？\n---ME',
      'TA---\n{"intent":"并发保护","evidence":{"filePath":"src/cache.ts","symbolName":"getCache","startLine":10,"endLine":45}}',
    ];
    for (const chunk of chunks) {
      parser.push(chunk);
    }

    const joined = emitted.join('');
    expect(joined).toBe('请说明 getCache 如何防止并发击穿？');
    expect(joined).not.toContain('---');
    expect(joined).not.toContain('META');

    const result = parser.finish();
    expect(result.protocol).toBe('two_stage');
    expect(result.question).toBe('请说明 getCache 如何防止并发击穿？');
    expect(result.intent).toBe('并发保护');
    expect(result.evidence).toEqual({
      filePath: 'src/cache.ts',
      symbolName: 'getCache',
      startLine: 10,
      endLine: 45,
    });
  });

  it('handles character-by-character streaming with the default delimiter without leaking a single fragment', () => {
    const full = [
      '你在 src/cache.ts 的 getCache 里怎么处理超时回退？',
      QUESTION_META_DELIMITER,
      '{"intent":"边界与超时","evidence":{"filePath":"src/cache.ts","symbolName":"getCache","startLine":10,"endLine":45}}',
    ].join('\n');

    const emitted: string[] = [];
    const parser = new TwoStageQuestionStreamParser((delta) => emitted.push(delta));
    for (const ch of full) {
      parser.push(ch);
    }

    const joined = emitted.join('');
    expect(joined).toBe('你在 src/cache.ts 的 getCache 里怎么处理超时回退？');
    expect(joined).not.toContain('<<<');
    expect(joined).not.toContain('CODEGRILL_META');

    const result = parser.finish();
    expect(result.protocol).toBe('two_stage');
    expect(result.intent).toBe('边界与超时');
    expect(result.evidence).toMatchObject({ filePath: 'src/cache.ts', symbolName: 'getCache' });
  });

  it('falls back cleanly when model ignores protocol and returns pure JSON or fenced JSON', () => {
    const rawJson = JSON.stringify({
      question: '请解释 src/cache.ts 的 getCache 如何实现缓存去重？',
      intent: '并发去重',
      evidence: { filePath: 'src/cache.ts', symbolName: 'getCache', startLine: 10, endLine: 45 },
    });

    for (const payload of [rawJson, `\`\`\`json\n${rawJson}\n\`\`\``]) {
      const emitted: string[] = [];
      const parser = new TwoStageQuestionStreamParser((delta) => emitted.push(delta));
      parser.push(payload.slice(0, 2));
      parser.push(payload.slice(2, 18));
      parser.push(payload.slice(18));

      expect(emitted.join('')).toBe('');
      const result = parser.finish();
      expect(result.protocol).toBe('json_fallback');
      expect(result.question).toBe('请解释 src/cache.ts 的 getCache 如何实现缓存去重？');
      expect(result.intent).toBe('并发去重');
      expect(result.evidence).toEqual({
        filePath: 'src/cache.ts',
        symbolName: 'getCache',
        startLine: 10,
        endLine: 45,
      });
    }
  });

  it('falls back cleanly when model omits delimiter and appends metadata JSON at the end', () => {
    const emitted: string[] = [];
    const parser = new TwoStageQuestionStreamParser((delta) => emitted.push(delta));
    const text =
      '请说明 src/cache.ts 的 getCache 在并发场景下有哪些竞态隐患？\n' +
      '{"intent":"并发竞态","evidence":{"filePath":"src/cache.ts","symbolName":"getCache","startLine":10,"endLine":45}}';

    parser.push(text);
    const result = parser.finish();
    expect(result.protocol).toBe('trailing_json_fallback');
    expect(result.question).toBe('请说明 src/cache.ts 的 getCache 在并发场景下有哪些竞态隐患？');
    expect(result.intent).toBe('并发竞态');
    expect(result.evidence).toEqual({
      filePath: 'src/cache.ts',
      symbolName: 'getCache',
      startLine: 10,
      endLine: 45,
    });
  });

  it('returns unparsed without throwing when metadata is completely missing', () => {
    const emitted: string[] = [];
    const parser = new TwoStageQuestionStreamParser((delta) => emitted.push(delta));
    parser.push('这是一段没有分隔符也没有元数据的普通问题。');

    const result = parser.finish();
    expect(result.protocol).toBe('unparsed');
    expect(result.question).toBe('这是一段没有分隔符也没有元数据的普通问题。');
  });

  it('streams a 1-sentence natural reaction plus blank line and question intact before delimiter', () => {
    const emitted: string[] = [];
    const parser = new TwoStageQuestionStreamParser((delta) => emitted.push(delta));
    const full = [
      '明白，你刚刚把主流程讲得很清楚，但在并发回源这块还有点虚。',
      '',
      '回到 `src/cache.ts` 的 `getCache`，如果 50 个请求同时 miss，哪一行会先出现重复计算？',
      QUESTION_META_DELIMITER,
      '{"intent":"并发去重","evidence":{"filePath":"src/cache.ts","symbolName":"getCache","startLine":10,"endLine":45}}',
    ].join('\n');

    for (let i = 0; i < full.length; i += 7) {
      parser.push(full.slice(i, i + 7));
    }

    const joined = emitted.join('');
    expect(joined).toBe(
      '明白，你刚刚把主流程讲得很清楚，但在并发回源这块还有点虚。\n\n回到 `src/cache.ts` 的 `getCache`，如果 50 个请求同时 miss，哪一行会先出现重复计算？',
    );
    expect(joined).not.toContain(QUESTION_META_DELIMITER);

    const result = parser.finish();
    expect(result.protocol).toBe('two_stage');
    expect(result.question).toBe(joined);
    expect(result.intent).toBe('并发去重');
    expect(result.evidence).toMatchObject({ filePath: 'src/cache.ts', symbolName: 'getCache' });
  });

  it('trims trailing whitespace and blank lines immediately before the metadata delimiter', () => {
    const emitted: string[] = [];
    const parser = new TwoStageQuestionStreamParser((delta) => emitted.push(delta));
    const full = `请解释 src/cache.ts 的 getCache 过期清理逻辑？   \n\n\t\n${QUESTION_META_DELIMITER}\n{"intent":"过期清理","evidence":{"filePath":"src/cache.ts","symbolName":"getCache","startLine":1,"endLine":20}}`;
    for (const ch of full) {
      parser.push(ch);
    }
    expect(emitted.join('')).toBe('请解释 src/cache.ts 的 getCache 过期清理逻辑？');
    const result = parser.finish();
    expect(result.protocol).toBe('two_stage');
    expect(result.question).toBe('请解释 src/cache.ts 的 getCache 过期清理逻辑？');
  });
});
