import { describe, expect, it } from 'vitest';
import {
  CodeEvidenceSchema,
  CreateInterviewRequestSchema,
  DiagnosticReportSchema,
  InterviewQuestionSchema,
} from '../schemas/interview';
import { SubmitAnswerRequestSchema } from '../schemas/session';

describe('interview schemas', () => {
  it('validates CreateInterviewRequestSchema', () => {
    const res = CreateInterviewRequestSchema.safeParse({
      repoUrl: 'https://github.com/vercel/swr/',
      jdText: '负责前端架构设计与性能优化，熟悉 React、TypeScript 与缓存状态管理。',
      targetRole: 'frontend',
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.repoUrl).toBe('https://github.com/vercel/swr');
    }
  });

  it('rejects short JD and invalid line range in CodeEvidenceSchema', () => {
    const badReq = CreateInterviewRequestSchema.safeParse({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '太短了',
      targetRole: 'frontend',
    });
    expect(badReq.success).toBe(false);

    const badEvidence = CodeEvidenceSchema.safeParse({
      filePath: 'src/index.ts',
      symbolName: 'useSWR',
      startLine: 50,
      endLine: 10,
    });
    expect(badEvidence.success).toBe(false);
  });

  it('validates structured question and diagnostic report schemas', () => {
    const question = InterviewQuestionSchema.safeParse({
      turnIndex: 1,
      question: '你在 src/cache.ts 的 getCache 函数里如何处理并发请求竞态问题？',
      intent: '考察前端并发请求去重与缓存一致性设计',
      evidence: {
        filePath: 'src/cache.ts',
        symbolName: 'getCache',
        startLine: 12,
        endLine: 48,
      },
    });
    expect(question.success).toBe(true);

    const report = DiagnosticReportSchema.safeParse({
      overallScore: 76,
      summary: '核心数据结构实现清晰，但缺少异常边界与竞态处理说明。',
      strengths: ['类型定义严谨，模块职责边界清晰'],
      blindSpots: [
        {
          title: '缓存并发竞态缺少防重机制',
          severity: 'high',
          analysis: '同时发起多个相同 Key 请求时可能造成旧响应覆盖新响应。',
          suggestion: '补充请求版本时间戳或 AbortController 取消逻辑。',
          evidence: {
            filePath: 'src/cache.ts',
            symbolName: 'getCache',
            startLine: 12,
            endLine: 48,
          },
        },
      ],
      starRewrites: [
        {
          title: '缓存请求去重与一致性优化',
          situation: '多组件并发订阅同一接口易触发重复请求',
          task: '设计轻量缓存层降低冗余网络开销',
          action: '实现基于 Key 的请求合并与失效重验机制',
          result: '重复请求显著下降并避免陈旧数据覆盖',
          markdown:
            '- **缓存请求去重优化**：针对多组件并发订阅导致的重复请求问题，设计基于 Key 的请求合并机制。',
        },
        {
          title: '静态类型契约收敛',
          situation: '跨模块数据传递易出现运行时字段错误',
          task: '建立统一的编译期与运行时校验链路',
          action: '抽出共享 Schema 并统一边界解析逻辑',
          result: '提升接口重构安全性并降低联调成本',
          markdown: '- **类型契约收敛**：抽出共享校验 Schema，统一前后端接口边界解析。',
        },
      ],
    });
    expect(report.success).toBe(true);
  });

  it('validates SubmitAnswerRequestSchema bounds', () => {
    expect(SubmitAnswerRequestSchema.safeParse({ answer: '太短' }).success).toBe(false);
    expect(
      SubmitAnswerRequestSchema.safeParse({
        answer: '我们通过 AbortController 取消过期请求避免竞态覆盖。',
      }).success,
    ).toBe(true);
    expect(
      SubmitAnswerRequestSchema.safeParse({
        answer: '我们通过 AbortController 取消过期请求避免竞态覆盖。',
        durationSec: 0,
      }).success,
    ).toBe(true);
    expect(
      SubmitAnswerRequestSchema.safeParse({
        answer: '我们通过 AbortController 取消过期请求避免竞态覆盖。',
        durationSec: 185,
      }).success,
    ).toBe(true);
    expect(
      SubmitAnswerRequestSchema.safeParse({
        answer: '我们通过 AbortController 取消过期请求避免竞态覆盖。',
        durationSec: 3600,
      }).success,
    ).toBe(true);
    expect(
      SubmitAnswerRequestSchema.safeParse({
        answer: '我们通过 AbortController 取消过期请求避免竞态覆盖。',
        durationSec: -1,
      }).success,
    ).toBe(false);
    expect(
      SubmitAnswerRequestSchema.safeParse({
        answer: '我们通过 AbortController 取消过期请求避免竞态覆盖。',
        durationSec: 3601,
      }).success,
    ).toBe(false);
    expect(
      SubmitAnswerRequestSchema.safeParse({
        answer: '我们通过 AbortController 取消过期请求避免竞态覆盖。',
        durationSec: 12.5,
      }).success,
    ).toBe(false);
  });

  it('applies Sprint 1 defaults for strictness, maxTurns, and focusNote', () => {
    const parsed = CreateInterviewRequestSchema.parse({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端核心架构与性能优化，熟悉 React、TypeScript 与缓存机制。',
      targetRole: 'frontend',
    });
    expect(parsed.strictness).toBe('standard');
    expect(parsed.maxTurns).toBe(6);
    expect(parsed.focusNote).toBe('');
  });

  it('validates optional 5-dimension scores and English STAR rewrites on DiagnosticReportSchema', () => {
    const res = DiagnosticReportSchema.safeParse({
      overallScore: 84,
      dimensions: {
        codeDepth: 86,
        edgeAndFault: 78,
        concurrencyPerf: 80,
        architecture: 85,
        jdAlignment: 90,
      },
      summary: '整体实现清晰，建议补充并发压测数据。',
      strengths: ['模块化清晰且边界严谨'],
      blindSpots: [
        {
          title: '缺乏超时熔断指标',
          severity: 'medium',
          analysis: '未量化重试退避策略。',
          suggestion: '补充指数退避与 P95 监控。',
          evidence: { filePath: 'src/index.ts', symbolName: 'run', startLine: 1, endLine: 20 },
        },
      ],
      starRewrites: [
        {
          title: '优化 1',
          situation: 'S11111',
          task: 'T11111',
          action: 'A11111',
          result: 'R11111',
          markdown: '- **优化 1**：量化效果。',
        },
        {
          title: '优化 2',
          situation: 'S22222',
          task: 'T22222',
          action: 'A22222',
          result: 'R22222',
          markdown: '- **优化 2**：稳定性加固。',
        },
      ],
      englishStarRewrites: [
        {
          title: 'Cache Deduplication',
          situation: 'Concurrent reads triggered duplicate requests.',
          task: 'Reduce redundant upstream calls.',
          action: 'Implemented keyed in-flight request deduplication.',
          result: 'Lowered redundant load under burst traffic.',
          markdown: '- **Cache Deduplication**: Built keyed request deduplication.',
        },
      ],
    });
    expect(res.success).toBe(true);
  });
});
