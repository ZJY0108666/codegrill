import { describe, expect, it, vi } from 'vitest';
import type { InterviewSessionState, SseJobEvent } from '@codegrill/shared';
import { InterviewJobService } from '../interview-job.service';
import type { InterviewService } from '../interview.service';
import { SessionStoreService, hashClientId } from '../session-store.service';

function makeSession(id: string, repo: string, score?: number): InterviewSessionState {
  const now = new Date().toISOString();
  return {
    id,
    owner: 'acme',
    repo,
    commitSha: '1234567890abcdef',
    targetRole: 'backend',
    strictness: 'standard',
    focusNote: '',
    jdText: 'test jd text long enough for schema validation',
    status: score !== undefined ? 'COMPLETED' : 'INTERVIEWING',
    currentTurn: 1,
    maxTurns: 6,
    repoAnalysis: {
      owner: 'acme',
      repo,
      normalizedUrl: `https://github.com/acme/${repo}`,
      defaultBranch: 'main',
      commitSha: '1234567890abcdef',
      totalFiles: 1,
      filteredFiles: 1,
      sizeKb: 10,
      languageSummary: { typescript: 1 },
      manifests: [],
      readmeExcerpt: '',
      indexedFiles: [],
      importHubs: [],
      repoMap: '# map',
      estimatedRepoMapTokens: 5,
      cached: false,
      analyzedAt: now,
    },
    turns: [],
    ...(score !== undefined
      ? {
          report: {
            overallScore: score,
            summary: 'good summary text',
            strengths: ['clear architecture'],
            blindSpots: [
              {
                title: 'edge case',
                severity: 'low',
                analysis: 'some analysis text',
                suggestion: 'add test',
                evidence: { filePath: 'a.ts', symbolName: 'fn', startLine: 1, endLine: 2 },
              },
            ],
            starRewrites: [
              {
                title: 't1',
                situation: 's1111',
                task: 't1111',
                action: 'a1111',
                result: 'r1111',
                markdown: '- **t1**: done well',
              },
              {
                title: 't2',
                situation: 's2222',
                task: 't2222',
                action: 'a2222',
                result: 'r2222',
                markdown: '- **t2**: done well',
              },
            ],
          },
        }
      : {}),
    tokenUsed: 0,
    llmMode: 'mock',
    createdAt: now,
    updatedAt: now,
  };
}

describe('SessionStoreService', () => {
  it('filters history sessions by hashed clientId and repo query', async () => {
    const store = new SessionStoreService();
    const c1 = hashClientId('client-alpha-12345');
    const c2 = hashClientId('client-beta-67890');
    await store.create(makeSession('s1', 'alpha-api', 72), c1);
    await store.create(makeSession('s2', 'beta-web', 88), c1);
    await store.create(makeSession('s3', 'alpha-api', 90), c2);

    const allC1 = await store.listByClient(c1!);
    expect(allC1).toHaveLength(2);

    const filteredC1 = await store.listByClient(c1!, 'alpha');
    expect(filteredC1.map((s) => s.id)).toEqual(['s1']);
    expect(filteredC1[0]?.overallScore).toBe(72);
  });
});

describe('InterviewJobService', () => {
  it('replays buffered stage events and completes cleanly', async () => {
    const fakeSession = makeSession('job-sess-1', 'demo');
    const interviewService = {
      createSession: vi.fn(
        async (
          _raw: unknown,
          _hash: string | null,
          onProgress?: (evt: { stage: 'metadata_gate'; message: string; elapsedMs: number }) => void,
        ) => {
          onProgress?.({ stage: 'metadata_gate', message: 'checking meta', elapsedMs: 12 });
          return fakeSession;
        },
      ),
    } as unknown as InterviewService;

    const jobService = new InterviewJobService(interviewService);
    const { jobId } = jobService.startJob({}, null);

    await new Promise<void>((resolve) => setTimeout(resolve, 25));

    const received: SseJobEvent[] = [];
    let finished = false;
    const sub = jobService.subscribe(
      jobId,
      (evt) => received.push(evt),
      () => {
        finished = true;
      },
    );

    expect(sub.found).toBe(true);
    expect(typeof sub.unsubscribe).toBe('function');
    sub.unsubscribe();
    expect(finished).toBe(true);
    expect(received.some((e) => e.type === 'job_stage' && e.stage === 'metadata_gate')).toBe(true);
    expect(received.some((e) => e.type === 'job_completed' && e.sessionId === 'job-sess-1')).toBe(
      true,
    );
  });
});
