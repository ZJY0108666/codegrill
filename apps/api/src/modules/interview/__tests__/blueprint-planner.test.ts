import { describe, expect, it } from 'vitest';
import type { HotspotItem, InterviewSessionState, RepoAnalysisResult } from '@codegrill/shared';
import { buildInterviewBlueprint, computeDifficultyDirective } from '../blueprint-planner';

const CJK_REGEX = /[\u4e00-\u9fa5]/;

const SAMPLE_HOTSPOTS: HotspotItem[] = [
  {
    id: 'ts-event-loop-blocking',
    stack: 'ts_node_nestjs',
    seniority: 'junior',
    companyTags: ['bytedance', 'ali_meituan'],
    title: 'Node 事件循环阻塞与同步重计算',
    probeAngle: '结合当前函数追问是否会阻塞事件循环导致健康检查超时。',
    commonPitfalls: ['误以为 async 函数会自动开启多线程', '未设置超时保护'],
    bonusPoints: ['区分 I/O 与 CPU 密集任务', '给出 Worker Threads 拆分策略'],
  },
  {
    id: 'redis-stampede',
    stack: 'redis',
    seniority: 'senior',
    companyTags: ['ali_meituan', 'bytedance'],
    title: '缓存击穿与分布式锁续期',
    probeAngle: '针对热点 key 失效瞬间追问并发回源与锁续期机制。',
    commonPitfalls: ['未做锁超时导致死锁', '直接删锁误删他人锁'],
    bonusPoints: ['Lua 原子校验 token 解锁', 'singleflight 合并请求'],
  },
  {
    id: 'sec-ssrf-guard',
    stack: 'http_sse_security',
    seniority: 'senior',
    companyTags: ['tencent', 'faang_en'],
    title: 'SSRF 白名单与重定向绕过',
    probeAngle: '针对外链拉取逻辑追问 DNS rebinding 与内网 IP 拦截。',
    commonPitfalls: ['仅用正则校验 URL 字符串', '放任 HTTP 302 跳转'],
    bonusPoints: ['解析后校验 IP 网段', '禁用自动重定向'],
  },
];

const MOCK_ANALYSIS: RepoAnalysisResult = {
  owner: 'acme',
  repo: 'engine',
  normalizedUrl: 'https://github.com/acme/engine',
  defaultBranch: 'main',
  commitSha: '1234567890abcdef',
  totalFiles: 10,
  filteredFiles: 6,
  sizeKb: 100,
  languageSummary: { typescript: 6 },
  manifests: [],
  readmeExcerpt: '',
  indexedFiles: [
    {
      path: 'src/core.ts',
      language: 'typescript',
      sizeBytes: 2_000,
      lineCount: 90,
      score: 15,
      scoreReasons: ['core-dir'],
      symbols: [
        {
          name: 'runPipeline',
          kind: 'function',
          signature: 'export async function runPipeline()',
          startLine: 1,
          endLine: 40,
          exported: true,
          riskScore: 5,
          riskTags: ['error-handling'],
        },
      ],
      previewSnippet: '',
    },
    {
      path: 'src/worker.ts',
      language: 'typescript',
      sizeBytes: 2_500,
      lineCount: 110,
      score: 14,
      scoreReasons: ['role:worker'],
      symbols: [
        {
          name: 'dispatchJobs',
          kind: 'function',
          signature: 'export async function dispatchJobs()',
          startLine: 1,
          endLine: 60,
          exported: true,
          riskScore: 9,
          riskTags: ['async/concurrency', 'locking'],
        },
      ],
      previewSnippet: '',
    },
  ],
  importHubs: [],
  repoMap: '# Repo Map',
  estimatedRepoMapTokens: 20,
  cached: false,
  analyzedAt: new Date().toISOString(),
};

describe('blueprint-planner', () => {
  it('generates a distinct multi-dimension 6-turn blueprint', () => {
    const bp = buildInterviewBlueprint(MOCK_ANALYSIS, 6, 'backend', '负责高并发队列与容错设计');
    expect(bp).toHaveLength(6);
    expect(new Set(bp.map((i) => i.dimension)).size).toBe(6);
    expect(bp[2]?.dimension).toBe('concurrency_perf');
    expect(bp[2]?.targetFilePath).toBe('src/worker.ts');
  });

  it('adapts difficulty directive based on recent Rubric and depth scores', () => {
    const baseSession: InterviewSessionState = {
      id: 'bp-1',
      owner: 'acme',
      repo: 'engine',
      commitSha: '1234567890abcdef',
      targetRole: 'backend',
      strictness: 'standard',
      focusNote: '',
      jdText: '高并发队列与容错',
      status: 'INTERVIEWING',
      currentTurn: 2,
      maxTurns: 6,
      repoAnalysis: MOCK_ANALYSIS,
      turns: [],
      tokenUsed: 0,
      llmMode: 'mock',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    expect(computeDifficultyDirective(baseSession)).toContain('开场校准');

    const highSession: InterviewSessionState = {
      ...baseSession,
      turns: [
        {
          turnIndex: 1,
          question: 'q',
          intent: 'i',
          evidence: { filePath: 'src/core.ts', symbolName: 'runPipeline', startLine: 1, endLine: 10 },
          codeSnippet: '',
          isFollowUp: false,
          evaluation: {
            depthScore: 5,
            coveredPoints: ['a'],
            gapSummary: 'none',
            action: 'next_topic',
            referenceAnswerHint: 'keep going',
            rubric: { accuracy: 22, edgeCases: 22, depthAndTradeoff: 20, clarity: 22, totalScore: 86, missingPoints: [] },
          },
        },
      ],
    };
    expect(computeDifficultyDirective(highSession)).toContain('升档');

    const lowSession: InterviewSessionState = {
      ...baseSession,
      turns: [
        {
          ...highSession.turns[0]!,
          evaluation: {
            depthScore: 2,
            coveredPoints: [],
            gapSummary: 'too vague',
            action: 'follow_up',
            referenceAnswerHint: 'explain lines',
            rubric: { accuracy: 10, edgeCases: 8, depthAndTradeoff: 9, clarity: 10, totalScore: 37, missingPoints: ['missing'] },
          },
        },
      ],
    };
    expect(computeDifficultyDirective(lowSession)).toContain('稳健引导');
  });

  it('enforces endgame stress_test and retrospective across 4, 6, and 8 turn blueprints and binds distinct hotspots', () => {
    for (const rounds of [4, 6, 8] as const) {
      const bp = buildInterviewBlueprint(MOCK_ANALYSIS, rounds, 'backend', '高并发队列与稳定性', {
        matchedHotspots: SAMPLE_HOTSPOTS,
        companyStyle: 'ali_meituan',
        seniority: 'senior',
      });

      expect(bp).toHaveLength(rounds);
      expect(bp[rounds - 2]?.roundKind).toBe('stress_test');
      expect(bp[rounds - 1]?.roundKind).toBe('retrospective');
      for (let i = 0; i < rounds - 2; i += 1) {
        expect(bp[i]?.roundKind).toBe('standard');
      }

      const boundIds = bp.map((item) => item.hotspotId).filter((id): id is string => Boolean(id));
      expect(boundIds).toHaveLength(SAMPLE_HOTSPOTS.length);
      expect(new Set(boundIds).size).toBe(boundIds.length);
      expect(bp[rounds - 2]?.label).toContain('10 倍流量');
      expect(bp[rounds - 1]?.label).toContain('踩坑复盘');
    }
  });

  it('produces pure English blueprint labels, prompts, and difficulty directives for faang_en', () => {
    const bp = buildInterviewBlueprint(MOCK_ANALYSIS, 6, 'backend', 'distributed systems and resilience', {
      matchedHotspots: SAMPLE_HOTSPOTS,
      companyStyle: 'faang_en',
      seniority: 'senior',
    });

    for (const item of bp) {
      expect(CJK_REGEX.test(item.label)).toBe(false);
      expect(CJK_REGEX.test(item.focusPrompt)).toBe(false);
    }
    expect(bp[4]?.roundKind).toBe('stress_test');
    expect(bp[5]?.roundKind).toBe('retrospective');

    const enSession: InterviewSessionState = {
      id: 'bp-en',
      owner: 'acme',
      repo: 'engine',
      commitSha: '1234567890abcdef',
      targetRole: 'backend',
      strictness: 'standard',
      companyStyle: 'faang_en',
      seniority: 'senior',
      focusNote: '',
      jdText: 'distributed systems',
      status: 'INTERVIEWING',
      currentTurn: 1,
      maxTurns: 6,
      repoAnalysis: MOCK_ANALYSIS,
      turns: [],
      tokenUsed: 0,
      llmMode: 'mock',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const directive = computeDifficultyDirective(enSession);
    expect(CJK_REGEX.test(directive)).toBe(false);
    expect(directive).toContain('opening calibration');
  });
});
