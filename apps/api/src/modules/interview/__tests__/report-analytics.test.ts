import { describe, expect, it } from 'vitest';
import type { HotspotItem, InterviewSessionState } from '@codegrill/shared';
import {
  buildGroundedHotspotCoverage,
  buildGroundedSeniorityBenchmark,
} from '../report-analytics';

const CJK_REGEX = /[\u4e00-\u9fa5]/;

const SAMPLE_HOTSPOTS: HotspotItem[] = [
  {
    id: 'redis-stampede-lock',
    stack: 'redis',
    seniority: 'senior',
    companyTags: ['bytedance', 'ali_meituan'],
    title: '缓存击穿与分布式锁续期',
    probeAngle: '结合 getCache 追问锁超时与误删风险。',
    commonPitfalls: ['未做 Lua 原子释放锁', '锁粒度过大导致吞吐骤降'],
    bonusPoints: ['引入 singleflight 合并同 key 回源', '量化 P95 抖动'],
  },
  {
    id: 'ts-timeout-abort',
    stack: 'ts_node_nestjs',
    seniority: 'junior',
    companyTags: ['general', 'faang_en'],
    title: '异步超时取消与 AbortSignal 透传',
    probeAngle: '检查请求链路上是否透传 AbortController 取消信号。',
    commonPitfalls: ['超时后底层请求仍在后台跑', '忘记 clearTimeout 造成泄漏'],
    bonusPoints: ['封装统一 fetchWithTimeout 适配器', '补充离线单测'],
  },
  {
    id: 'sec-ssrf-guard',
    stack: 'http_sse_security',
    seniority: 'senior',
    companyTags: ['tencent', 'faang_en'],
    title: 'SSRF 白名单与重定向拦截',
    probeAngle: '检查外链请求是否禁用 302 跳转内网。',
    commonPitfalls: ['仅正则匹配域名字符串', '忽略 IPv6 回环地址'],
    bonusPoints: ['解析后校验 IP 网段', '禁用自动重定向'],
  },
];

function makeBaseSession(overrides?: Partial<InterviewSessionState>): InterviewSessionState {
  return {
    id: 'sess-ra',
    owner: 'acme',
    repo: 'cache-svc',
    commitSha: '1234567890abcdef',
    targetRole: 'backend',
    strictness: 'standard',
    companyStyle: 'bytedance',
    seniority: 'senior',
    focusNote: '',
    jdText: 'Senior backend engineer focused on Redis, caching, and resilience.',
    status: 'COMPLETED',
    currentTurn: 3,
    maxTurns: 3,
    repoAnalysis: {
      owner: 'acme',
      repo: 'cache-svc',
      normalizedUrl: 'https://github.com/acme/cache-svc',
      defaultBranch: 'main',
      commitSha: '1234567890abcdef',
      totalFiles: 10,
      filteredFiles: 4,
      sizeKb: 100,
      languageSummary: { typescript: 4 },
      manifests: [],
      readmeExcerpt: '',
      indexedFiles: [
        {
          path: 'src/cache.ts',
          language: 'typescript',
          sizeBytes: 1_200,
          lineCount: 60,
          score: 15,
          scoreReasons: ['role:cache'],
          symbols: [],
          previewSnippet: '',
        },
      ],
      importHubs: [],
      repoMap: '# Repo Map',
      estimatedRepoMapTokens: 10,
      cached: false,
      analyzedAt: new Date().toISOString(),
    },
    matchedHotspots: SAMPLE_HOTSPOTS,
    blueprint: [
      {
        turnIndex: 1,
        dimension: 'core_flow',
        label: '核心流程',
        focusPrompt: '核心',
        hotspotId: 'redis-stampede-lock',
        targetFilePath: 'src/cache.ts',
      },
      {
        turnIndex: 2,
        dimension: 'edge_and_fault',
        label: '边界容错',
        focusPrompt: '边界',
        hotspotId: 'ts-timeout-abort',
        targetFilePath: 'src/http.ts',
      },
      {
        turnIndex: 3,
        dimension: 'architecture',
        label: '安全与架构',
        focusPrompt: '安全',
        hotspotId: 'sec-ssrf-guard',
        targetFilePath: 'src/guard.ts',
      },
    ],
    turns: [
      {
        turnIndex: 1,
        question: 'Q1',
        intent: 'I1',
        evidence: { filePath: 'src/cache.ts', symbolName: 'getCache', startLine: 1, endLine: 20 },
        codeSnippet: '',
        isFollowUp: false,
        durationSec: 120,
        userAnswer: '我们用了 Lua 脚本校验 token 解锁并加上 singleflight。',
        evaluation: {
          depthScore: 5,
          coveredPoints: ['Lua 原子解锁'],
          gapSummary: '可补 P95 指标。',
          action: 'next_topic',
          referenceAnswerHint: 'hint',
          rubric: {
            accuracy: 23,
            edgeCases: 22,
            depthAndTradeoff: 21,
            clarity: 22,
            totalScore: 88,
            missingPoints: [],
          },
        },
      },
      {
        turnIndex: 2,
        question: 'Q2',
        intent: 'I2',
        evidence: { filePath: 'src/http.ts', symbolName: 'fetchData', startLine: 1, endLine: 20 },
        codeSnippet: '',
        isFollowUp: false,
        durationSec: 210,
        userAnswer: '我加了 AbortController 但是忘记 clearTimeout。',
        evaluation: {
          depthScore: 3,
          coveredPoints: ['AbortController'],
          gapSummary: '缺少 clearTimeout 与重试上限。',
          action: 'follow_up',
          referenceAnswerHint: 'hint',
          rubric: {
            accuracy: 18,
            edgeCases: 14,
            depthAndTradeoff: 16,
            clarity: 18,
            totalScore: 66,
            missingPoints: ['clearTimeout'],
          },
        },
      },
      {
        turnIndex: 3,
        question: 'Q3',
        intent: 'I3',
        evidence: { filePath: 'src/guard.ts', symbolName: 'checkUrl', startLine: 1, endLine: 20 },
        codeSnippet: '',
        isFollowUp: false,
        durationSec: 90,
        userAnswer: '[跳过本题] 暂不熟悉 SSRF 防护。',
        evaluation: {
          depthScore: 1,
          coveredPoints: [],
          gapSummary: '跳过',
          action: 'next_topic',
          referenceAnswerHint: 'hint',
          rubric: {
            accuracy: 0,
            edgeCases: 0,
            depthAndTradeoff: 0,
            clarity: 5,
            totalScore: 5,
            missingPoints: ['SSRF'],
          },
        },
      },
    ],
    tokenUsed: 0,
    llmMode: 'mock',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('report-analytics', () => {
  it('grounds hotspotCoverage strictly to matchedHotspots and filters hallucinated IDs', () => {
    const session = makeBaseSession();
    const coverage = buildGroundedHotspotCoverage(session, [
      {
        hotspotId: 'fake-llm-hotspot',
        title: '编造的考点',
        status: 'mastered',
        gapAndTip: '不应出现',
      },
      {
        hotspotId: 'redis-stampede-lock',
        title: '缓存击穿与分布式锁续期',
        status: 'missed',
        gapAndTip: 'LLM 给出的针对性补充建议',
      },
    ]);

    expect(coverage.map((c) => c.hotspotId)).toEqual([
      'redis-stampede-lock',
      'ts-timeout-abort',
      'sec-ssrf-guard',
    ]);
    // Status is deterministically grounded from turn evaluation, not hallucinated LLM overrides.
    expect(coverage[0]?.status).toBe('mastered');
    expect(coverage[0]?.evidenceFilePath).toBe('src/cache.ts');
    expect(coverage[0]?.gapAndTip).toBe('LLM 给出的针对性补充建议');
    expect(coverage[1]?.status).toBe('partial');
    expect(coverage[2]?.status).toBe('missed');

    expect(buildGroundedHotspotCoverage(makeBaseSession({ matchedHotspots: [] }))).toEqual([]);
  });

  it('computes exact pacing metrics and calibrates verdict by seniority', () => {
    const session = makeBaseSession();
    const seniorBm = buildGroundedSeniorityBenchmark(session, 83);
    expect(seniorBm.avgTurnDurationSec).toBe(140);
    expect(seniorBm.overSoftLimitTurns).toEqual([2]);
    expect(seniorBm.depthTrend).toContain('5 → 3 → 1');
    expect(seniorBm.verdict).toBe('hire');

    const internBm = buildGroundedSeniorityBenchmark(makeBaseSession({ seniority: 'intern' }), 83);
    expect(internBm.verdict).toBe('strong_hire');

    const untimedSession = makeBaseSession({
      turns: session.turns.map((t) => ({ ...t, durationSec: undefined })),
    });
    const untimedBm = buildGroundedSeniorityBenchmark(untimedSession, 75);
    expect(untimedBm.avgTurnDurationSec).toBeUndefined();
    expect(untimedBm.overSoftLimitTurns).toBeUndefined();
  });

  it('emits zero Chinese characters in faang_en hotspotCoverage and seniorityBenchmark', () => {
    const enSession = makeBaseSession({
      companyStyle: 'faang_en',
      seniority: 'senior',
    });
    const coverage = buildGroundedHotspotCoverage(enSession);
    expect(coverage.length).toBe(3);
    for (const item of coverage) {
      expect(CJK_REGEX.test(item.title)).toBe(false);
      expect(CJK_REGEX.test(item.gapAndTip)).toBe(false);
    }

    const bm = buildGroundedSeniorityBenchmark(enSession, 79);
    expect(CJK_REGEX.test(bm.paceComment)).toBe(false);
    expect(CJK_REGEX.test(bm.nextActionSummary)).toBe(false);
    expect(CJK_REGEX.test(bm.depthTrend ?? '')).toBe(false);
  });
});
