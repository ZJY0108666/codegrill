import { describe, expect, it, vi } from 'vitest';
import type { RepoAnalysisResult, SseInterviewEvent } from '@codegrill/shared';
import type { RepoAnalyzerService } from '../../repo-analyzer/repo-analyzer.service';
import { InterviewService } from '../interview.service';
import { LlmClientService } from '../llm-client.service';
import { SessionStoreService } from '../session-store.service';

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
    });

    expect(genSpy).toHaveBeenCalledTimes(2);
    expect(genSpy.mock.calls[0]?.[1]).toBe('strong');
    expect(genSpy.mock.calls[1]?.[1]).toBe('fast');
    expect(session.tokenUsed).toBe(220);
    expect(session.turns[0]?.evidence.symbolName).toBe('getCache');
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
});
