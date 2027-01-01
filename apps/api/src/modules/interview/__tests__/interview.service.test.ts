import { describe, expect, it, vi } from 'vitest';
import type { RepoAnalysisResult, SseInterviewEvent } from '@codegrill/shared';
import type { RepoAnalyzerService } from '../../repo-analyzer/repo-analyzer.service';
import { InterviewService } from '../interview.service';
import { LlmClientService } from '../llm-client.service';
import { SessionStoreService } from '../session-store.service';
import { QUESTION_META_DELIMITER } from '../stream-question-parser';

const MOCK_ANALYSIS: RepoAnalysisResult = {
  owner: 'vercel',
  repo: 'swr',
  normalizedUrl: 'https://github.com/vercel/swr',
  defaultBranch: 'main',
  commitSha: 'abcdef1234567890',
  totalFiles: 50,
  filteredFiles: 20,
  sizeKb: 2_048,
  languageSummary: { typescript: 20 },
  manifests: [{ path: 'package.json', summary: 'name=swr' }],
  readmeExcerpt: 'React Hooks for Data Fetching',
  indexedFiles: [
    {
      path: 'src/cache.ts',
      language: 'typescript',
      sizeBytes: 3_200,
      lineCount: 90,
      score: 18,
      scoreReasons: ['role:cache'],
      symbols: [
        {
          name: 'getCache',
          kind: 'function',
          signature: 'export function getCache(key: string)',
          startLine: 10,
          endLine: 45,
          exported: true,
        },
        {
          name: 'setCache',
          kind: 'function',
          signature: 'export function setCache(key: string, val: unknown)',
          startLine: 50,
          endLine: 85,
          exported: true,
        },
      ],
      previewSnippet: 'export function getCache(key: string) {\n  return key;\n}',
    },
  ],
  importHubs: [],
  repoMap: '# Repo Map: vercel/swr@abcdef1',
  estimatedRepoMapTokens: 120,
  cached: false,
  analyzedAt: new Date().toISOString(),
};

function createAnalyzerMock(): RepoAnalyzerService {
  return {
    analyze: vi.fn().mockResolvedValue(MOCK_ANALYSIS),
  } as unknown as RepoAnalyzerService;
}

describe('InterviewService', () => {
  it('completes a full 6-turn mock interview lifecycle and generates report', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const store = new SessionStoreService();
    const service = new InterviewService(analyzer, llm, store);

    let session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
    });

    expect(session.status).toBe('INTERVIEWING');
    expect(session.currentTurn).toBe(1);
    expect(session.llmMode).toBe('mock');
    expect(session.turns[0]?.evidence.filePath).toBe('src/cache.ts');

    for (let i = 1; i <= 6; i += 1) {
      session = await service.submitAnswer(session.id, {
        answer: `第 ${i} 轮回答：我通过 Map 缓存、请求去重和显式错误边界来保证稳定性。`,
      });
    }

    expect(session.status).toBe('COMPLETED');
    expect(session.turns).toHaveLength(6);
    expect(session.report?.overallScore).toBeGreaterThanOrEqual(50);
    expect(session.report?.starRewrites.length).toBeGreaterThanOrEqual(2);
    expect(session.reportMarkdown).toContain('# CodeGrill 面试诊断报告 — vercel/swr');
  });

  it('retries once when live LLM hallucinates a non-existent file and succeeds on verified retry', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    vi.spyOn(llm, 'getMode').mockReturnValue('live');
    const genSpy = vi
      .spyOn(llm, 'generateJson')
      .mockResolvedValueOnce({
        rawJson: JSON.stringify({
          turnIndex: 1,
          question: '你在 src/fake.ts 里的 magicFn 是如何处理并发的？',
          intent: '并发考察',
          evidence: { filePath: 'src/fake.ts', symbolName: 'magicFn', startLine: 1, endLine: 20 },
        }),
        tokensUsed: 150,
      })
      .mockResolvedValueOnce({
        rawJson: JSON.stringify({
          turnIndex: 1,
          question: '你在 src/cache.ts 的 getCache 函数里如何防止缓存击穿和并发竞态？',
          intent: '并发考察',
          evidence: { filePath: 'src/cache.ts', symbolName: 'getCache', startLine: 10, endLine: 45 },
        }),
        tokensUsed: 180,
      });

    const service = new InterviewService(analyzer, llm, new SessionStoreService());
    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
    });

    expect(genSpy).toHaveBeenCalledTimes(2);
    expect(session.tokenUsed).toBe(330);
    expect(session.turns[0]?.evidence.filePath).toBe('src/cache.ts');
    expect(session.turns[0]?.evidence.symbolName).toBe('getCache');
  });

  it('falls back to verified indexed evidence when live LLM hallucinates twice', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    vi.spyOn(llm, 'getMode').mockReturnValue('live');
    const genSpy = vi.spyOn(llm, 'generateJson').mockResolvedValue({
      rawJson: JSON.stringify({
        turnIndex: 1,
        question: '请解释 src/ghost.ts 里的 ghostFn。',
        intent: '不存在的文件',
        evidence: { filePath: 'src/ghost.ts', symbolName: 'ghostFn', startLine: 1, endLine: 10 },
      }),
      tokensUsed: 100,
    });

    const service = new InterviewService(analyzer, llm, new SessionStoreService());
    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
    });

    expect(genSpy).toHaveBeenCalledTimes(2);
    expect(session.turns[0]?.evidence.filePath).toBe('src/cache.ts');
    expect(session.turns[0]?.evidence.symbolName).not.toBe('ghostFn');
  });

  it('triggers adaptive follow-up on shallow answers, caps at 2 consecutive turns, and emits SSE stages', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    let session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      strictness: 'pressure',
      maxTurns: 4,
      focusNote: '重点关注缓存模块',
    });

    expect(session.strictness).toBe('pressure');
    expect(session.maxTurns).toBe(4);
    expect(session.turns[0]?.codeSlice?.githubUrl).toContain('#L');

    const events: SseInterviewEvent[] = [];
    session = await service.submitAnswerWithProgress(
      session.id,
      { answer: '大概就是直接存起来' },
      (evt) => events.push(evt),
    );

    expect(events.some((e) => e.type === 'stage' && e.stage === 'evaluating_answer')).toBe(true);
    expect(events.some((e) => e.type === 'turn_evaluated')).toBe(true);
    expect(session.turns[1]?.isFollowUp).toBe(true);
    expect(session.turns[1]?.evidence.filePath).toBe(session.turns[0]?.evidence.filePath);

    // Second shallow answer must respect consecutive cap (< 2) and switch to next_topic
    session = await service.submitAnswerWithProgress(session.id, { answer: '应该没啥问题吧' });
    expect(session.turns[2]?.isFollowUp).toBe(false);
  });

  it('sanitizes read-only shared report payload and blocks incomplete sessions', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    let session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '这是包含敏感内部信息的 JD 文本，不应出现在公开分享页中。',
      targetRole: 'frontend',
      maxTurns: 4,
    });

    await expect(service.getSharedReport(session.id)).rejects.toMatchObject({ httpStatus: 409 });

    for (let i = 0; i < 4; i += 1) {
      session = await service.submitAnswer(session.id, {
        answer: '通过缓存和并发去重保障稳定性与边界容错能力。',
      });
    }

    const shared = await service.getSharedReport(session.id);
    expect(shared.report.dimensions).toBeDefined();
    expect(shared.report.englishStarRewrites?.length).toBeGreaterThanOrEqual(2);
    expect('jdText' in shared).toBe(false);
  });

  it('rejects overlapping concurrent submissions on the same session with 409 SESSION_BUSY', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });

    vi.spyOn(llm, 'getMode').mockReturnValue('live');
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    vi.spyOn(llm, 'generateJson').mockImplementation(async () => {
      await gate;
      return {
        rawJson: JSON.stringify({
          turnIndex: 2,
          question: '请继续展开 src/cache.ts 的 getCache 边界处理。',
          intent: '边界考察',
          evidence: { filePath: 'src/cache.ts', symbolName: 'getCache', startLine: 10, endLine: 45 },
        }),
        tokensUsed: 100,
      };
    });

    const firstPromise = service.submitAnswer(session.id, {
      answer: '第一次提交：通过 Map 存储并定期过期清理。',
    });

    await expect(
      service.submitAnswer(session.id, {
        answer: '并发重复提交：应当被会话锁拦截并返回 409。',
      }),
    ).rejects.toMatchObject({
      httpStatus: 409,
    });

    releaseFirst();
    await firstPromise;
  });

  it('falls back from strong model to fast model on retry and strips markdown JSON fences', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    vi.spyOn(llm, 'getMode').mockReturnValue('live');
    const genSpy = vi
      .spyOn(llm, 'generateJson')
      .mockRejectedValueOnce(new Error('strong model timeout'))
      .mockResolvedValueOnce({
        rawJson: [
          '```json',
          JSON.stringify({
            turnIndex: 1,
            question: '请说明 src/cache.ts 中 getCache 的并发去重策略。',
            intent: '并发去重',
            evidence: { filePath: 'src/cache.ts', symbolName: 'getCache', startLine: 10, endLine: 45 },
          }),
          '```',
        ].join('\n'),
        tokensUsed: 220,
      });

    const service = new InterviewService(analyzer, llm, new SessionStoreService());
    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      strictness: 'pressure',
    });

    expect(genSpy).toHaveBeenCalledTimes(2);
    expect(genSpy.mock.calls[0]?.[1]).toBe('strong');
    expect(genSpy.mock.calls[1]?.[1]).toBe('fast');
    expect(session.tokenUsed).toBe(220);
    expect(session.turns[0]?.evidence.symbolName).toBe('getCache');
  });

  it('routes standard turns to fast tier when LLM_QUESTION_TIER=auto and surfaces fallbackReason on challenge failure', async () => {
    const prevTier = process.env.LLM_QUESTION_TIER;
    process.env.LLM_QUESTION_TIER = 'auto';
    try {
      const analyzer = createAnalyzerMock();
      const llm = new LlmClientService();
      vi.spyOn(llm, 'getMode').mockReturnValue('live');
      const genSpy = vi.spyOn(llm, 'generateJson').mockResolvedValueOnce({
        rawJson: JSON.stringify({
          turnIndex: 1,
          question: '请说明 src/cache.ts 中 getCache 的并发去重策略。',
          intent: '并发去重',
          evidence: { filePath: 'src/cache.ts', symbolName: 'getCache', startLine: 10, endLine: 45 },
        }),
        tokensUsed: 120,
      });

      const service = new InterviewService(analyzer, llm, new SessionStoreService());
      const session = await service.createSession({
        repoUrl: 'https://github.com/vercel/swr',
        jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
        targetRole: 'frontend',
        strictness: 'standard',
        companyStyle: 'faang_en',
      });

      expect(genSpy.mock.calls[0]?.[1]).toBe('fast');

      genSpy.mockRejectedValueOnce(new Error('upstream timeout'));
      const challenge = await service.generateTurnChallenge(session.id, 1, { preferBank: false });
      expect(challenge.source).toBe('bank');
      expect(challenge.fallbackReason).toContain('upstream timeout');
    } finally {
      if (prevTier === undefined) delete process.env.LLM_QUESTION_TIER;
      else process.env.LLM_QUESTION_TIER = prevTier;
    }
  });

  it('supports early report generation only after at least one answer and populates granular rubric details', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 6,
    });

    await expect(service.finishSessionEarly(session.id)).rejects.toMatchObject({
      httpStatus: 409,
    });

    const afterOne = await service.submitAnswer(session.id, {
      answer: '我们在 getCache 里做了缓存去重与超时降级，并发冲突时按请求 key 合并。',
    });
    expect(afterOne.turns[0]?.evaluation?.rubric?.totalScore).toBeGreaterThan(0);

    const finished = await service.finishSessionEarly(session.id);
    expect(finished.status).toBe('COMPLETED');
    expect(finished.report?.dimensionDetails?.codeDepth.grade).toMatch(/^[SABCD]$/);
    expect(finished.reportMarkdown).toContain('评分依据');
  });

  it('evaluates weak-turn practice retries, computes rubric deltas, and caps stored attempts at 5', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });

    await service.submitAnswer(session.id, { answer: '大概就是存起来' });

    const retry = await service.retryTurnPractice(session.id, 1, {
      answer:
        '我们在 getCache 中通过请求 key 做并发去重，设置超时和重试降级阈值，并监控缓存命中率与 P95 延迟。',
    });

    expect(retry.turnIndex).toBe(1);
    expect(retry.deltaTotalScore).toBeGreaterThan(0);
    expect(retry.deltaDepthScore).toBeGreaterThan(0);
    expect(retry.session.turns[0]?.practiceAttempts).toHaveLength(1);

    await expect(
      service.retryTurnPractice(session.id, 99, { answer: '不存在的轮次编号' }),
    ).rejects.toMatchObject({ httpStatus: 404 });

    for (let i = 0; i < 6; i += 1) {
      await service.retryTurnPractice(session.id, 1, {
        answer: `第 ${i + 1} 次强化练习：补充并发锁、超时重试与降级指标说明。`,
      });
    }
    const latest = await service.getSession(session.id);
    expect(latest.turns[0]?.practiceAttempts).toHaveLength(5);
  });

  it('evaluates skipped turns cleanly with depthScore 1 and switches to next_topic without follow-up', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });

    const next = await service.submitAnswer(session.id, {
      answer: '[跳过本题] 当前对 getCache 暂不熟悉，请给出参考思路并进入下一题。',
    });

    expect(next.turns[0]?.evaluation?.depthScore).toBe(1);
    expect(next.turns[0]?.evaluation?.action).toBe('next_topic');
    expect(next.turns[0]?.evaluation?.rubric?.totalScore).toBe(5);
    expect(next.turns[1]?.isFollowUp).toBe(false);
  });

  it('generates and caches turn coding challenges with bank fallback and live LLM validation', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });

    // Mock mode returns bank challenge instantly and caches it on the turn.
    const bankChallenge = await service.generateTurnChallenge(session.id, 1, { preferBank: true });
    expect(bankChallenge.source).toBe('bank');
    expect(bankChallenge.tests.length).toBeGreaterThanOrEqual(3);

    const cached = await service.generateTurnChallenge(session.id, 1, { preferBank: false });
    expect(cached.title).toBe(bankChallenge.title);

    // Invalid turn index returns 404.
    await expect(service.generateTurnChallenge(session.id, 99)).rejects.toMatchObject({
      httpStatus: 404,
    });

    const session2 = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });

    // Live LLM challenge overrides when valid JSON matches CodeChallengeSchema.
    vi.spyOn(llm, 'getMode').mockReturnValue('live');
    vi.spyOn(llm, 'generateJson').mockResolvedValueOnce({
      rawJson: JSON.stringify({
        title: '缓存键值规范化',
        description: '实现 normalizeKey(raw)，去除首尾空格并转为小写。',
        functionName: 'normalizeKey',
        starterCode: 'function normalizeKey(raw) {\n  return raw;\n}',
        referenceSolution: 'function normalizeKey(raw) {\n  return raw.trim().toLowerCase();\n}',
        tests: [
          { name: 'basic', args: ['  Foo '], expected: 'foo' },
          { name: 'empty', args: ['   '], expected: '' },
          { name: 'lower', args: ['bar'], expected: 'bar' },
        ],
        hint: '使用 trim 和 toLowerCase。',
      }),
      tokensUsed: 180,
    });

    const liveChallenge = await service.generateTurnChallenge(session2.id, 1);
    expect(liveChallenge.source).toBe('llm');
    expect(liveChallenge.functionName).toBe('normalizeKey');
  });

  it('merges parallel split core and star report calls in live mode', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });
    await service.submitAnswer(session.id, { answer: '在 getCache 中通过请求去重和超时降级保证稳定性。' });

    vi.spyOn(llm, 'getMode').mockReturnValue('live');
    const genSpy = vi.spyOn(llm, 'generateJson').mockImplementation(async (msgs) => {
      const sys = msgs[0]?.content ?? '';
      if (sys.includes('不要输出 starRewrites')) {
        return {
          rawJson: JSON.stringify({
            overallScore: 84,
            dimensions: {
              codeDepth: 86,
              edgeAndFault: 80,
              concurrencyPerf: 82,
              architecture: 85,
              jdAlignment: 87,
            },
            summary: '核心思路扎实，代码理解准确，建议进一步补齐量化指标。',
            strengths: ['准确引用 getCache 职责与并发去重策略'],
            blindSpots: [
              {
                title: '缺乏容量上限分析',
                severity: 'medium',
                analysis: '未说明长时间运行后 Map 键数量增长与回收策略。',
                suggestion: '对比 LRU 与 TTL 淘汰方案并补充监控。',
                evidence: {
                  filePath: 'src/cache.ts',
                  symbolName: 'getCache',
                  startLine: 10,
                  endLine: 45,
                },
              },
            ],
          }),
          tokensUsed: 300,
        };
      }
      return {
        rawJson: JSON.stringify({
          starRewrites: [
            {
              title: '并发去重优化',
              situation: '多组件同时发起相同请求造成重复开销。',
              task: '统一收敛去重与超时降级。',
              action: '围绕 getCache 增加请求合并与错误边界。',
              result: '减少冗余请求（[填入实际指标]）。',
              markdown: '- **并发去重优化**：围绕 `getCache` 增加请求合并（`[填入实际指标]`）。',
            },
            {
              title: '边界容错加固',
              situation: '异常路径缺少显式降级。',
              task: '提升关键路径稳定性。',
              action: '补齐超时阈值与错误分类。',
              result: '降低故障扩散风险（[填入实际指标]）。',
              markdown: '- **边界容错加固**：补齐超时阈值与错误分类（`[填入实际指标]`）。',
            },
          ],
        }),
        tokensUsed: 200,
      };
    });

    const finished = await service.finishSessionEarly(session.id);
    expect(genSpy).toHaveBeenCalledTimes(2);
    expect(finished.report?.overallScore).toBe(84);
    expect(finished.report?.starRewrites).toHaveLength(2);
    expect(finished.report?.blindSpots[0]?.title).toBe('缺乏容量上限分析');
  });

  it('streams two-stage live questions without leaking split delimiters', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });

    vi.spyOn(llm, 'getMode').mockReturnValue('live');
    vi.spyOn(llm, 'generateJson').mockResolvedValueOnce({
      rawJson: JSON.stringify({
        depthScore: 4,
        coveredPoints: ['缓存设计'],
        gapSummary: '可以继续补充边界细节',
        action: 'next_topic',
        referenceAnswerHint: '补充并发锁和超时控制',
      }),
      tokensUsed: 80,
    });

    const splitIdx = Math.floor(QUESTION_META_DELIMITER.length / 2);
    vi.spyOn(llm, 'generateTextStream').mockImplementationOnce(async (_msgs, _tier, opts) => {
      const pieces = [
        '在 src/cache.ts 的 getCache 函数里，',
        `当多个请求同时穿透时怎么防并发击穿？\n${QUESTION_META_DELIMITER.slice(0, splitIdx)}`,
        `${QUESTION_META_DELIMITER.slice(splitIdx)}\n${JSON.stringify({
          intent: '并发防击穿',
          evidence: { filePath: 'src/cache.ts', symbolName: 'getCache', startLine: 10, endLine: 45 },
        })}`,
      ];
      for (const piece of pieces) {
        opts.onDelta(piece);
      }
      return { fullText: pieces.join(''), tokensUsed: 140 };
    });

    const events: SseInterviewEvent[] = [];
    const next = await service.submitAnswerWithProgress(
      session.id,
      { answer: '我通过请求合并和超时兜底避免了重复请求和死锁。' },
      (evt) => events.push(evt),
    );

    const streamedText = events
      .filter((e): e is Extract<SseInterviewEvent, { type: 'turn_chunk' }> => e.type === 'turn_chunk')
      .map((e) => e.delta)
      .join('');
    expect(streamedText).toBe('在 src/cache.ts 的 getCache 函数里，当多个请求同时穿透时怎么防并发击穿？');
    expect(streamedText).not.toContain('<<<');
    expect(streamedText).not.toContain('META');
    expect(next.turns[1]?.evidence.symbolName).toBe('getCache');
  });

  it('falls back cleanly when live streaming model returns raw JSON without delimiter', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });

    vi.spyOn(llm, 'getMode').mockReturnValue('live');
    vi.spyOn(llm, 'generateJson').mockResolvedValueOnce({
      rawJson: JSON.stringify({
        depthScore: 4,
        coveredPoints: ['缓存'],
        gapSummary: '可补充淘汰策略',
        action: 'next_topic',
        referenceAnswerHint: '对比 LRU 与 TTL',
      }),
      tokensUsed: 60,
    });

    const rawJson = JSON.stringify({
      question: '请说明 src/cache.ts 的 getCache 如何防止缓存键冲突？',
      intent: '键冲突考察',
      evidence: { filePath: 'src/cache.ts', symbolName: 'getCache', startLine: 10, endLine: 45 },
    });
    vi.spyOn(llm, 'generateTextStream').mockImplementationOnce(async (_msgs, _tier, opts) => {
      opts.onDelta(rawJson.slice(0, 10));
      opts.onDelta(rawJson.slice(10));
      return { fullText: rawJson, tokensUsed: 110 };
    });

    const events: SseInterviewEvent[] = [];
    const next = await service.submitAnswerWithProgress(
      session.id,
      { answer: '通过规范化序列化 key 并控制缓存上限防止碰撞。' },
      (evt) => events.push(evt),
    );

    const streamedText = events
      .filter((e): e is Extract<SseInterviewEvent, { type: 'turn_chunk' }> => e.type === 'turn_chunk')
      .map((e) => e.delta)
      .join('');
    expect(streamedText).toBe('请说明 src/cache.ts 的 getCache 如何防止缓存键冲突？');
    expect(next.turns[1]?.question).toBe(streamedText);
  });

  it('emits turn_chunk_reset before retrying when first streamed question fails evidence verification', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });

    vi.spyOn(llm, 'getMode').mockReturnValue('live');
    vi.spyOn(llm, 'generateJson').mockResolvedValueOnce({
      rawJson: JSON.stringify({
        depthScore: 4,
        coveredPoints: ['缓存'],
        gapSummary: '可继续细化',
        action: 'next_topic',
        referenceAnswerHint: '补充监控指标',
      }),
      tokensUsed: 60,
    });

    vi.spyOn(llm, 'generateTextStream')
      .mockImplementationOnce(async (_msgs, _tier, opts) => {
        const bad = `请解释 src/ghost.ts 的 fakeFn 怎么工作？\n${QUESTION_META_DELIMITER}\n${JSON.stringify({
          intent: '幻觉测试',
          evidence: { filePath: 'src/ghost.ts', symbolName: 'fakeFn', startLine: 1, endLine: 10 },
        })}`;
        opts.onDelta(bad);
        return { fullText: bad, tokensUsed: 90 };
      })
      .mockImplementationOnce(async (_msgs, _tier, opts) => {
        const good = `请解释 src/cache.ts 的 getCache 在高并发下如何保证一致性？\n${QUESTION_META_DELIMITER}\n${JSON.stringify({
          intent: '并发一致性',
          evidence: { filePath: 'src/cache.ts', symbolName: 'getCache', startLine: 10, endLine: 45 },
        })}`;
        opts.onDelta(good);
        return { fullText: good, tokensUsed: 120 };
      });

    const events: SseInterviewEvent[] = [];
    const next = await service.submitAnswerWithProgress(
      session.id,
      { answer: '通过并发去重和超时策略保证核心路径稳定运行。' },
      (evt) => events.push(evt),
    );

    const resetIdx = events.findIndex((e) => e.type === 'turn_chunk_reset');
    expect(resetIdx).toBeGreaterThan(-1);
    const afterReset = events
      .slice(resetIdx + 1)
      .filter((e): e is Extract<SseInterviewEvent, { type: 'turn_chunk' }> => e.type === 'turn_chunk')
      .map((e) => e.delta)
      .join('');
    expect(afterReset).toBe('请解释 src/cache.ts 的 getCache 在高并发下如何保证一致性？');
    expect(next.turns[1]?.evidence.filePath).toBe('src/cache.ts');
  });

  it('streams mock mode questions smoothly in multiple turn_chunk events', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });

    const events: SseInterviewEvent[] = [];
    const next = await service.submitAnswerWithProgress(
      session.id,
      { answer: '在 getCache 中通过请求合并和异常边界处理保证一致性。' },
      (evt) => events.push(evt),
    );

    const chunks = events.filter(
      (e): e is Extract<SseInterviewEvent, { type: 'turn_chunk' }> => e.type === 'turn_chunk',
    );
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((c) => c.delta).join('')).toBe(next.turns[1]?.question);
  });

  it('generates and caches 3-level progressive hints in mock mode', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });

    const first = await service.getTurnHints(session.id, 1);
    expect(first.cached).toBe(false);
    expect(first.turnIndex).toBe(1);
    expect(first.hints.level1).toContain('getCache');
    expect(first.hints.level2).toContain('src/cache.ts');
    expect(first.hints.level3.length).toBeGreaterThan(20);

    const second = await service.getTurnHints(session.id, 1);
    expect(second.cached).toBe(true);
    expect(second.hints).toEqual(first.hints);
  });

  it('caches valid LLM hints and falls back safely on malformed JSON', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    vi.spyOn(llm, 'getMode').mockReturnValue('live');
    const generateJsonMock = vi.spyOn(llm, 'generateJson').mockResolvedValueOnce({
      rawJson: JSON.stringify({
        question: '请说明 src/cache.ts 中 getCache 的缓存键设计？',
        intent: '考察缓存键设计与冲突防护',
        evidence: {
          filePath: 'src/cache.ts',
          symbolName: 'getCache',
          startLine: 10,
          endLine: 45,
        },
      }),
      tokensUsed: 100,
    });

    const service = new InterviewService(analyzer, llm, new SessionStoreService());
    const session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });

    // Valid live JSON hint response -> cached and tokenUsed updated
    generateJsonMock.mockResolvedValueOnce({
      rawJson: JSON.stringify({
        level1: '从缓存键唯一性与序列化边界切入思考。',
        level2: '关注 src/cache.ts [L10-L45] 处的 key 参数归一化逻辑。',
        level3: '按 1) 职责 2) 冲突场景 3) 容错兜底 4) 内存开销展开说明。',
      }),
      tokensUsed: 55,
    });

    const hint1 = await service.getTurnHints(session.id, 1);
    expect(hint1.cached).toBe(false);
    expect(hint1.hints.level1).toContain('缓存键唯一性');
    const updated = await service.getSession(session.id);
    expect(updated.tokenUsed).toBe(155);

    const callsBeforeCacheHit = generateJsonMock.mock.calls.length;
    const hint2 = await service.getTurnHints(session.id, 1);
    expect(hint2.cached).toBe(true);
    expect(generateJsonMock.mock.calls.length).toBe(callsBeforeCacheHit);

    // Malformed JSON fallback on a fresh session
    generateJsonMock.mockResolvedValueOnce({
      rawJson: JSON.stringify({
        question: '请说明 src/cache.ts 中 getCache 的异常边界？',
        intent: '考察异常边界处理',
        evidence: {
          filePath: 'src/cache.ts',
          symbolName: 'getCache',
          startLine: 10,
          endLine: 45,
        },
      }),
      tokensUsed: 80,
    });
    const session2 = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });
    generateJsonMock.mockResolvedValueOnce({
      rawJson: '{not valid json',
      tokensUsed: 20,
    });

    const fallbackHint = await service.getTurnHints(session2.id, 1);
    expect(fallbackHint.cached).toBe(false);
    expect(fallbackHint.hints.level1).toContain('getCache');
    expect(fallbackHint.hints.level2).toContain('src/cache.ts');
  });

  it('routes non-JS repos strictly to review mode and never falls back to JS bank', async () => {
    const goAnalysis: RepoAnalysisResult = {
      ...MOCK_ANALYSIS,
      owner: 'gin-gonic',
      repo: 'gin',
      normalizedUrl: 'https://github.com/gin-gonic/gin',
      languageSummary: { go: 10 },
      indexedFiles: [
        {
          path: 'gin.go',
          language: 'go',
          sizeBytes: 2_000,
          lineCount: 80,
          score: 20,
          scoreReasons: ['core:router'],
          symbols: [
            {
              name: 'ServeHTTP',
              kind: 'function',
              signature: 'func (engine *Engine) ServeHTTP(w http.ResponseWriter, r *http.Request)',
              startLine: 10,
              endLine: 40,
              exported: true,
            },
          ],
          previewSnippet: 'func (engine *Engine) ServeHTTP(w http.ResponseWriter, r *http.Request) {}',
        },
      ],
    };

    const analyzer = {
      analyze: vi.fn().mockResolvedValue(goAnalysis),
    } as unknown as RepoAnalyzerService;
    const llm = new LlmClientService();
    const service = new InterviewService(analyzer, llm, new SessionStoreService());

    const session = await service.createSession({
      repoUrl: 'https://github.com/gin-gonic/gin',
      jdText: '负责高并发 Go API 服务开发，熟悉路由调度与中间件链路。',
      targetRole: 'backend',
      maxTurns: 4,
    });

    const mockChallenge = await service.generateTurnChallenge(session.id, 1, { preferBank: false });
    expect(mockChallenge.mode).toBe('review');
    expect(mockChallenge.language).toBe('go');
    if (mockChallenge.mode === 'review') {
      expect(mockChallenge.filePath).toBe('gin.go');
      expect(mockChallenge.checklist.length).toBeGreaterThanOrEqual(3);
    }

    const reviewMock = await service.reviewTurnChallenge(session.id, 1, {
      code: [
        'func (engine *Engine) ServeHTTP(ctx context.Context, r *http.Request) error {',
        '  if r == nil { return errors.New("nil req") }',
        '  if err := ctx.Err(); err != nil { return fmt.Errorf("canceled: %w", err) }',
        '  defer release()',
        '  return nil',
        '}',
      ].join('\n'),
    });
    expect(reviewMock.verdict).toBe('pass');
    expect(reviewMock.checks).toHaveLength(3);
    expect(reviewMock.source).toBe('heuristic');

    // Live mode failure during uncached generation must fall back to native Go review, NEVER JS bank.
    vi.spyOn(llm, 'getMode').mockReturnValue('live');
    const generateJsonSpy = vi.spyOn(llm, 'generateJson').mockRejectedValueOnce(new Error('LLM down'));
    const fallbackChallenge = await service.generateTurnChallenge(session.id, 1, {
      preferBank: false,
    });
    // Cached Go review challenge from above is returned cleanly (mode='review', language='go').
    expect(fallbackChallenge.mode).toBe('review');
    expect(fallbackChallenge.language).toBe('go');
    // Reset the unconsumed mock before the Python live session test below.
    generateJsonSpy.mockReset();

    // Fresh Python session testing live LLM fallback + structured review parsing + token tracking
    const pyAnalysis: RepoAnalysisResult = {
      ...MOCK_ANALYSIS,
      owner: 'pallets',
      repo: 'flask',
      normalizedUrl: 'https://github.com/pallets/flask',
      languageSummary: { python: 10 },
      indexedFiles: [
        {
          path: 'src/flask/app.py',
          language: 'python',
          sizeBytes: 2_000,
          lineCount: 80,
          score: 20,
          scoreReasons: ['core:app'],
          symbols: [
            {
              name: 'full_dispatch_request',
              kind: 'function',
              signature: 'def full_dispatch_request(self):',
              startLine: 10,
              endLine: 40,
              exported: true,
            },
          ],
          previewSnippet: 'def full_dispatch_request(self):\n    return self.dispatch_request()',
        },
      ],
    };
    const pyAnalyzer = { analyze: vi.fn().mockResolvedValue(pyAnalysis) } as unknown as RepoAnalyzerService;
    generateJsonSpy.mockResolvedValueOnce({
      rawJson: JSON.stringify({
        question: '请说明 src/flask/app.py 中 full_dispatch_request 的异常边界？',
        intent: '考察异常边界与上下文清理',
        evidence: {
          filePath: 'src/flask/app.py',
          symbolName: 'full_dispatch_request',
          startLine: 10,
          endLine: 40,
        },
      }),
      tokensUsed: 90,
    });
    const pyService = new InterviewService(pyAnalyzer, llm, new SessionStoreService());
    const pySession = await pyService.createSession({
      repoUrl: 'https://github.com/pallets/flask',
      jdText: '负责 Python Web 服务开发与上下文管理、异常处理边界设计。',
      targetRole: 'backend',
      maxTurns: 4,
    });

    // Simulate live challenge generation returning invalid JSON -> must stay Python review
    generateJsonSpy.mockResolvedValueOnce({ rawJson: '{broken', tokensUsed: 15 });
    const pyChallenge = await pyService.generateTurnChallenge(pySession.id, 1, { preferBank: false });
    expect(pyChallenge.mode).toBe('review');
    expect(pyChallenge.language).toBe('python');

    // Simulate valid live LLM structured review -> source='llm' and tokens counted
    generateJsonSpy.mockResolvedValueOnce({
      rawJson: JSON.stringify({
        verdict: 'partial',
        score: 74,
        summary: '已补充 None 校验，建议细化异常类型。',
        checks: [
          { dimension: 'correctness', label: '正确性', passed: true, detail: '主流程正确' },
          { dimension: 'edge_cases', label: '边界处理', passed: true, detail: '已处理空值' },
          { dimension: 'idiomatic_perf', label: '惯用法与性能', passed: false, detail: '异常范围过宽' },
        ],
        lineNotes: [{ line: 3, severity: 'suggestion', comment: '捕获具体异常类型' }],
        improvements: ['把 except Exception 收窄为预期异常'],
      }),
      tokensUsed: 60,
    });
    const liveReview = await pyService.reviewTurnChallenge(pySession.id, 1, {
      code: 'def full_dispatch_request(self):\n    if self is None: raise ValueError("none")\n    return self.dispatch_request()',
    });
    expect(liveReview.source).toBe('llm');
    expect(liveReview.verdict).toBe('partial');
    expect(liveReview.score).toBe(74);
    expect((await pyService.getSession(pySession.id)).tokenUsed).toBe(165);

    // JS sandbox turn must reject /challenge/review with 400
    const jsService = new InterviewService(createAnalyzerMock(), new LlmClientService(), new SessionStoreService());
    const jsSession = await jsService.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });
    await expect(
      jsService.reviewTurnChallenge(jsSession.id, 1, { code: 'function getCache(k) { return k; }' }),
    ).rejects.toMatchObject({ httpStatus: 400 });
  });

  it('blocks public share for private repo sessions and never persists user PAT', async () => {
    const syntheticPat = ['github', 'pat', '11SESSION22ISOLATION33OK'].join('_');
    const privateAnalysis: RepoAnalysisResult = {
      ...MOCK_ANALYSIS,
      owner: 'acme',
      repo: 'private-app',
      isPrivateRepo: true,
    };
    const analyzer = {
      analyze: vi.fn().mockResolvedValue(privateAnalysis),
    } as unknown as RepoAnalyzerService;
    const store = new SessionStoreService();
    const service = new InterviewService(analyzer, new LlmClientService(), store);

    const session = await service.createSession(
      {
        repoUrl: 'https://github.com/acme/private-app',
        jdText: '负责私有业务后端开发与缓存一致性设计，熟悉 TypeScript。',
        targetRole: 'backend',
        maxTurns: 4,
      },
      'hash-owner-1',
      undefined,
      syntheticPat,
    );

    expect(analyzer.analyze).toHaveBeenCalledWith(
      expect.any(Object),
      undefined,
      syntheticPat,
    );
    expect(session.isPrivateRepo).toBe(true);
    expect(JSON.stringify(session)).not.toContain(syntheticPat);

    const persisted = await store.get(session.id);
    expect(JSON.stringify(persisted)).not.toContain(syntheticPat);
    const summaries = await store.listByClient('hash-owner-1');
    expect(summaries[0]?.isPrivateRepo).toBe(true);

    await expect(service.getSharedReport(session.id)).rejects.toMatchObject({
      httpStatus: 403,
    });
  });

  it('persists style/seniority/hotspots and runs a pure English faang_en mock interview', async () => {
    const cjkRegex = /[\u4e00-\u9fa5]/;
    const analysisWithFp: RepoAnalysisResult = {
      ...MOCK_ANALYSIS,
      techStackFingerprints: [
        {
          id: 'typescript',
          label: 'TypeScript',
          category: 'language',
          confidence: 0.95,
          evidence: ['package.json'],
        },
        {
          id: 'redis',
          label: 'Redis',
          category: 'cache',
          confidence: 0.9,
          evidence: ['package.json'],
        },
      ],
    };
    const analyzer = {
      analyze: vi.fn().mockResolvedValue(analysisWithFp),
    } as unknown as RepoAnalyzerService;
    const store = new SessionStoreService();
    const service = new InterviewService(analyzer, new LlmClientService(), store);

    let session = await service.createSession(
      {
        repoUrl: 'https://github.com/vercel/swr',
        jdText: 'Senior backend engineer focused on cache consistency, concurrency, and testability.',
        targetRole: 'backend',
        companyStyle: 'faang_en',
        seniority: 'senior',
        interviewMode: 'realistic',
        maxTurns: 4,
      },
      'hash-faang-en',
    );

    expect(session.companyStyle).toBe('faang_en');
    expect(session.seniority).toBe('senior');
    expect(session.interviewMode).toBe('realistic');
    expect(session.matchedHotspots?.length).toBeGreaterThan(0);
    expect(session.blueprint?.[2]?.roundKind).toBe('stress_test');
    expect(session.blueprint?.[3]?.roundKind).toBe('retrospective');

    const summaries = await store.listByClient('hash-faang-en');
    expect(summaries[0]?.companyStyle).toBe('faang_en');
    expect(summaries[0]?.seniority).toBe('senior');
    expect(summaries[0]?.interviewMode).toBe('realistic');

    const hints = await service.getTurnHints(session.id, 1, 'hash-faang-en');
    expect(cjkRegex.test(hints.hints.level1)).toBe(false);
    expect(cjkRegex.test(hints.hints.level2)).toBe(false);
    expect(cjkRegex.test(hints.hints.level3)).toBe(false);

    for (let i = 1; i <= 4; i += 1) {
      session = await service.submitAnswer(
        session.id,
        {
          answer:
            'First I clarify the latency SLO and invariants, then I handle timeout retry backoff, locking trade-offs, and deterministic unit tests.',
        },
        'hash-faang-en',
      );
    }

    expect(session.status).toBe('COMPLETED');
    for (const turn of session.turns) {
      expect(cjkRegex.test(turn.question)).toBe(false);
      expect(cjkRegex.test(turn.intent)).toBe(false);
      if (turn.evaluation) {
        expect(cjkRegex.test(turn.evaluation.gapSummary)).toBe(false);
        expect(cjkRegex.test(turn.evaluation.referenceAnswerHint)).toBe(false);
        for (const p of turn.evaluation.coveredPoints) {
          expect(cjkRegex.test(p)).toBe(false);
        }
        expect(cjkRegex.test(turn.evaluation.rubric?.scoreRationale ?? '')).toBe(false);
      }
    }

    expect(session.report).toBeDefined();
    expect(cjkRegex.test(session.report?.summary ?? '')).toBe(false);
    for (const s of session.report?.strengths ?? []) {
      expect(cjkRegex.test(s)).toBe(false);
    }
    for (const spot of session.report?.blindSpots ?? []) {
      expect(cjkRegex.test(spot.title)).toBe(false);
      expect(cjkRegex.test(spot.analysis)).toBe(false);
      expect(cjkRegex.test(spot.suggestion)).toBe(false);
    }
    for (const star of session.report?.starRewrites ?? []) {
      expect(cjkRegex.test(star.title)).toBe(false);
      expect(cjkRegex.test(star.markdown)).toBe(false);
    }
    expect(cjkRegex.test(session.reportMarkdown ?? '')).toBe(false);
  });

  it('supports optional Round-0 introPitch submit and skip flows', async () => {
    const multiFileAnalysis: RepoAnalysisResult = {
      ...MOCK_ANALYSIS,
      indexedFiles: [
        ...MOCK_ANALYSIS.indexedFiles,
        {
          path: 'src/worker.ts',
          language: 'typescript',
          sizeBytes: 2_400,
          lineCount: 80,
          score: 12,
          scoreReasons: ['role:worker'],
          symbols: [
            {
              name: 'dispatchJobs',
              kind: 'function',
              signature: 'export function dispatchJobs(batchSize: number)',
              startLine: 5,
              endLine: 45,
              exported: true,
            },
          ],
          previewSnippet: 'export function dispatchJobs(batchSize: number) { return batchSize; }',
        },
      ],
    };
    const analyzer = {
      analyze: vi.fn().mockResolvedValue(multiFileAnalysis),
    } as unknown as RepoAnalyzerService;
    const service = new InterviewService(analyzer, new LlmClientService(), new SessionStoreService());

    // Submit intro pitch flow
    const pending = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责后端高并发任务队列设计与稳定性治理，熟悉 TypeScript。',
      targetRole: 'backend',
      enableIntroRound: true,
      maxTurns: 4,
    });
    expect(pending.introStatus).toBe('pending');
    expect(pending.turns).toHaveLength(0);

    await expect(
      service.submitAnswer(pending.id, { answer: '尝试提前回答应该被拒绝。' }),
    ).rejects.toMatchObject({ httpStatus: 409 });

    const introEvents: SseInterviewEvent[] = [];
    const started = await service.submitIntroPitchWithProgress(
      pending.id,
      { introPitch: '这个项目解决了异步任务积压问题，我主要负责 src/worker.ts 的 dispatchJobs 调度。' },
      (evt) => introEvents.push(evt),
    );
    expect(started.introStatus).toBe('submitted');
    expect(started.introPitch).toContain('dispatchJobs');
    expect(started.turns).toHaveLength(1);
    expect(started.turns[0]?.evidence.filePath).toBe('src/worker.ts');
    expect(started.turns[0]?.interviewerReaction).toBeTruthy();
    expect(introEvents.some((e) => e.type === 'turn_chunk')).toBe(true);

    // Skip Round-0 flow
    const skippedPending = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责后端高并发任务队列设计与稳定性治理，熟悉 TypeScript。',
      targetRole: 'backend',
      enableIntroRound: true,
      maxTurns: 4,
    });
    const skipped = await service.submitIntroPitch(skippedPending.id, { skip: true });
    expect(skipped.introStatus).toBe('skipped');
    expect(skipped.turns).toHaveLength(1);
    expect(skipped.turns[0]?.interviewerReaction).toBeUndefined();
  });

  it('masks mid-interview scores in realistic mode and preserves two-stage streaming with natural reaction', async () => {
    const cjkRegex = /[\u4e00-\u9fa5]/;
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const store = new SessionStoreService();
    const service = new InterviewService(analyzer, llm, store);

    // 1. Mock realistic Chinese flow
    let zhSession = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责后端缓存架构设计与高并发治理，深入理解 TypeScript。',
      targetRole: 'backend',
      interviewMode: 'realistic',
      enableIntroRound: true,
      maxTurns: 4,
    });
    zhSession = await service.submitIntroPitch(zhSession.id, {
      introPitch: '我负责缓存模块 src/cache.ts 的设计与高并发稳定性保障。',
    });

    const zhEvents: SseInterviewEvent[] = [];
    zhSession = await service.submitAnswerWithProgress(
      zhSession.id,
      { answer: '目前主要用一个 Map 存起来，还没来得及加并发锁和超时控制。' },
      (evt) => zhEvents.push(evt),
    );
    expect(zhEvents.some((e) => e.type === 'turn_evaluated')).toBe(false);
    for (const evt of zhEvents) {
      if (evt.type === 'stage') {
        expect(evt.message).not.toMatch(/\d\/5/);
      }
    }
    expect(zhSession.turns[0]?.evaluation).toBeDefined();
    expect(zhSession.turns[1]?.interviewerReaction).toBeTruthy();

    // 2. Live two-stage streaming realistic faang_en flow
    const enService = new InterviewService(analyzer, llm, new SessionStoreService());
    let enSession = await enService.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: 'Senior backend engineer building resilient low-latency caches.',
      targetRole: 'backend',
      companyStyle: 'faang_en',
      interviewMode: 'realistic',
      enableIntroRound: true,
      maxTurns: 4,
    });
    enSession = await enService.submitIntroPitch(enSession.id, {
      introPitch: 'I built the caching layer around src/cache.ts and owned getCache.',
    });
    expect(cjkRegex.test(enSession.turns[0]?.question ?? '')).toBe(false);

    vi.spyOn(llm, 'getMode').mockReturnValue('live');
    vi.spyOn(llm, 'generateJson').mockResolvedValueOnce({
      rawJson: JSON.stringify({
        depthScore: 3,
        coveredPoints: ['Outlined basic cache map'],
        gapSummary: 'Missing concurrent miss deduplication and timeout fallback',
        action: 'follow_up',
        referenceAnswerHint: 'Clarify invariants and deduplicate concurrent misses.',
        rubric: {
          accuracy: 16,
          edgeCases: 12,
          depthAndTradeoff: 13,
          clarity: 15,
          totalScore: 56,
          missingPoints: ['No timeout cap'],
          scoreRationale: 'Covered happy path only.',
        },
      }),
      tokensUsed: 90,
    });
    vi.spyOn(llm, 'generateTextStream').mockImplementationOnce(async (_messages, _tier, options) => {
      const payload = [
        'You nailed the happy path, though concurrent cache misses still leave a gap.',
        '',
        'In `src/cache.ts`, how would `getCache` prevent duplicate upstream calls under a spike?',
        QUESTION_META_DELIMITER,
        '{"intent":"Probe concurrent miss deduplication","evidence":{"filePath":"src/cache.ts","symbolName":"getCache","startLine":10,"endLine":45}}',
      ].join('\n');
      for (let i = 0; i < payload.length; i += 11) {
        options.onDelta(payload.slice(i, i + 11));
      }
      return { fullText: payload, tokensUsed: 140 };
    });

    const enEvents: SseInterviewEvent[] = [];
    enSession = await enService.submitAnswerWithProgress(
      enSession.id,
      { answer: 'I store entries in a local map and return them directly when present.' },
      (evt) => enEvents.push(evt),
    );
    expect(enEvents.some((e) => e.type === 'turn_evaluated')).toBe(false);
    const streamed = enEvents
      .filter((e): e is Extract<SseInterviewEvent, { type: 'turn_chunk' }> => e.type === 'turn_chunk')
      .map((e) => e.delta)
      .join('');
    expect(streamed).toContain('You nailed the happy path');
    expect(streamed).not.toContain(QUESTION_META_DELIMITER);
    expect(enSession.turns[1]?.interviewerReaction).toBe(
      'You nailed the happy path, though concurrent cache misses still leave a gap.',
    );
    expect(cjkRegex.test(enSession.turns[1]?.question ?? '')).toBe(false);
    for (const evt of enEvents) {
      if (evt.type === 'stage') {
        expect(cjkRegex.test(evt.message)).toBe(false);
        expect(evt.message).not.toMatch(/\d\/5/);
      }
    }
  });

  it('validates and persists per-turn durationSec on answers', async () => {
    const analyzer = createAnalyzerMock();
    const store = new SessionStoreService();
    const service = new InterviewService(analyzer, new LlmClientService(), store);

    let session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
      targetRole: 'frontend',
      maxTurns: 4,
    });

    session = await service.submitAnswer(session.id, {
      answer: '第一轮我先通过 Map 缓存热数据并做了基本的并发去重。',
      durationSec: 127,
    });
    expect(session.turns[0]?.durationSec).toBe(127);

    session = await service.submitAnswerWithProgress(session.id, {
      answer: '第二轮没带 durationSec，应该保持 undefined 以兼容旧客户端。',
    });
    expect(session.turns[1]?.durationSec).toBeUndefined();

    await expect(
      service.submitAnswer(session.id, {
        answer: '测试负数耗时应该被拦截。',
        durationSec: -3,
      }),
    ).rejects.toMatchObject({ httpStatus: 400 });

    await expect(
      service.submitAnswer(session.id, {
        answer: '测试超过一小时耗时应该被拦截。',
        durationSec: 3_601,
      }),
    ).rejects.toMatchObject({ httpStatus: 400 });
  });

  it('enriches completed reports with grounded hotspotCoverage, seniorityBenchmark, and shared pacing data', async () => {
    const analyzer = createAnalyzerMock();
    const store = new SessionStoreService();
    const service = new InterviewService(analyzer, new LlmClientService(), store);

    let session = await service.createSession({
      repoUrl: 'https://github.com/vercel/swr',
      jdText: '负责后端缓存架构设计与高并发稳定性治理，熟悉 TypeScript 与 Redis。',
      targetRole: 'backend',
      companyStyle: 'bytedance',
      seniority: 'senior',
      maxTurns: 4,
    });

    const durations = [140, 195, 160, 125];
    for (let i = 0; i < 4; i += 1) {
      session = await service.submitAnswer(session.id, {
        answer: `第 ${i + 1} 轮回答：通过缓存去重、超时重试、熔断降级与幂等键保护稳定性。`,
        durationSec: durations[i],
      });
    }

    expect(session.status).toBe('COMPLETED');
    expect(session.report?.hotspotCoverage?.length).toBeGreaterThan(0);
    expect(session.report?.seniorityBenchmark?.avgTurnDurationSec).toBe(155);
    expect(session.report?.seniorityBenchmark?.overSoftLimitTurns).toEqual([2]);
    expect(session.reportMarkdown).toContain('## 高频考点命中图谱');
    expect(session.reportMarkdown).toContain('## 职级对标与表达节奏点评');

    const shared = await service.getSharedReport(session.id);
    expect(shared.companyStyle).toBe('bytedance');
    expect(shared.seniority).toBe('senior');
    expect(shared.turns[1]?.durationSec).toBe(195);
  });

  it('enforces session ownership, returns SESSION_INVALID_STATE on 409 transitions, and merges pending turn patches', async () => {
    const analyzer = createAnalyzerMock();
    const llm = new LlmClientService();
    const store = new SessionStoreService();
    const service = new InterviewService(analyzer, llm, store);

    const ownerHash = 'owner-hash-1111111111111111111111';
    const otherHash = 'other-hash-2222222222222222222222';
    const session = await service.createSession(
      {
        repoUrl: 'https://github.com/vercel/swr',
        jdText: '负责前端缓存架构设计与性能优化，深入理解 React Hooks 与 TypeScript。',
        targetRole: 'frontend',
        maxTurns: 4,
      },
      ownerHash,
    );

    // Ownership isolation: missing or mismatched hash returns 404 NOT_FOUND
    await expect(service.getSession(session.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      httpStatus: 404,
    });
    await expect(service.getSession(session.id, otherHash)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      httpStatus: 404,
    });
    expect((await service.getSession(session.id, ownerHash)).id).toBe(session.id);

    // Incomplete share returns 409 SESSION_INVALID_STATE
    await expect(service.getSharedReport(session.id)).rejects.toMatchObject({
      code: 'SESSION_INVALID_STATE',
      httpStatus: 409,
    });

    // Pending turn patches generated while session is locked merge cleanly on update
    const locks = (service as unknown as { activeSessionLocks: Set<string> }).activeSessionLocks;
    locks.add(session.id);
    const challenge = await service.generateTurnChallenge(session.id, 1, { preferBank: true }, ownerHash);
    const hints = await service.getTurnHints(session.id, 1, ownerHash);
    locks.delete(session.id);

    const updated = await service.submitAnswer(
      session.id,
      { answer: '通过请求 key 去重与 AbortController 取消过期请求。' },
      ownerHash,
    );
    expect(updated.turns[0]?.challenge?.title).toBe(challenge.title);
    expect(updated.turns[0]?.progressiveHints?.level1).toBe(hints.hints.level1);

    // Finish early & verify public shared report works without owner hash
    const completed = await service.finishSessionEarly(session.id, ownerHash);
    expect(completed.status).toBe('COMPLETED');
    const shared = await service.getSharedReport(session.id);
    expect(shared.id).toBe(session.id);

    // Answering a completed session throws 409 SESSION_INVALID_STATE
    await expect(
      service.submitAnswer(session.id, { answer: '完成后不能再答。' }, ownerHash),
    ).rejects.toMatchObject({
      code: 'SESSION_INVALID_STATE',
      httpStatus: 409,
    });
  });
});
