import { describe, expect, it } from 'vitest';
import type { InterviewSessionState, RepoAnalysisResult } from '@codegrill/shared';
import { buildInterviewBlueprint, computeDifficultyDirective } from '../blueprint-planner';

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
});
