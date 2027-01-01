import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type {
  InterviewJobSnapshot,
  InterviewSessionState,
  SseJobEvent,
} from '@codegrill/shared';
import type { RepoCacheService } from '../../repo-analyzer/repo-cache.service';
import { InterviewJobService, jobCacheKey } from '../interview-job.service';
import type { InterviewService } from '../interview.service';
import {
  SessionStoreService,
  extractPrismaErrorInfo,
  hashClientId,
} from '../session-store.service';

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
  it('does not open circuit on non-transient Prisma business errors', async () => {
    const logs: Array<{ level: string; payload: Record<string, unknown> }> = [];
    const prismaMock = {
      interviewSession: {
        create: vi.fn().mockRejectedValue({ code: 'P2025', message: 'Record not found' }),
      },
    } as unknown as PrismaClient;

    const store = SessionStoreService.createForTesting({
      prisma: prismaMock,
      failureThreshold: 3,
      cooldownMs: 30_000,
      logger: (level, payload) => logs.push({ level, payload }),
    });

    await store.create(makeSession('biz-1', 'r1'), 'hash-1');
    await store.create(makeSession('biz-2', 'r2'), 'hash-1');
    await store.create(makeSession('biz-3', 'r3'), 'hash-1');

    const status = store.getStorageStatus();
    expect(status.mode).toBe('postgres');
    expect(status.healthy).toBe(true);
    expect(status.consecutiveFailures).toBe(0);
    expect(logs.every((entry) => entry.payload.event === 'prisma_business_error')).toBe(true);
  });

  it('opens circuit after 3 transient errors and auto-recovers via upsert after cooldown', async () => {
    let clock = 1_700_000_000_000;
    const logs: Array<{ level: string; payload: Record<string, unknown> }> = [];
    const createMock = vi.fn().mockRejectedValue(new Error('Connection refused'));
    const upsertMock = vi.fn().mockResolvedValue({});
    const prismaMock = {
      interviewSession: {
        create: createMock,
        upsert: upsertMock,
      },
    } as unknown as PrismaClient;

    const store = SessionStoreService.createForTesting({
      prisma: prismaMock,
      now: () => clock,
      failureThreshold: 3,
      cooldownMs: 30_000,
      logger: (level, payload) => logs.push({ level, payload }),
    });

    await store.create(makeSession('s-1', 'r1'), 'hash-1');
    await store.create(makeSession('s-2', 'r2'), 'hash-1');
    await store.create(makeSession('s-3', 'r3'), 'hash-1');

    expect(createMock).toHaveBeenCalledTimes(3);
    const openStatus = store.getStorageStatus();
    expect(openStatus.mode).toBe('memory_fallback');
    expect(openStatus.healthy).toBe(false);
    expect(openStatus.persistent).toBe(false);
    expect(openStatus.consecutiveFailures).toBe(3);
    expect(openStatus.retryAt).not.toBeNull();
    expect(logs.some((entry) => entry.payload.event === 'prisma_circuit_open')).toBe(true);

    // During cooldown window, writes stay in memory without hitting Prisma.
    clock += 10_000;
    await store.create(makeSession('s-4', 'r4'), 'hash-1');
    expect(createMock).toHaveBeenCalledTimes(3);
    expect(await store.get('s-4')).not.toBeNull();

    // After 30s cooldown expires, update probes Prisma with upsert and resets circuit.
    clock += 20_000;
    const session4 = await store.get('s-4');
    await store.update({ ...session4!, currentTurn: 2 });

    expect(upsertMock).toHaveBeenCalledTimes(1);
    const recoveredStatus = store.getStorageStatus();
    expect(recoveredStatus.mode).toBe('postgres');
    expect(recoveredStatus.healthy).toBe(true);
    expect(recoveredStatus.consecutiveFailures).toBe(0);
    expect(recoveredStatus.retryAt).toBeNull();
    expect(logs.some((entry) => entry.payload.event === 'prisma_recovered')).toBe(true);
  });

  it('deletes only sessions owned by the matching clientIdHash', async () => {
    const deleteManyMock = vi.fn().mockResolvedValue({ count: 0 });
    const prismaMock = {
      interviewSession: {
        create: vi.fn().mockResolvedValue({}),
        deleteMany: deleteManyMock,
      },
    } as unknown as PrismaClient;

    const store = SessionStoreService.createForTesting({ prisma: prismaMock });
    const c1 = hashClientId('owner-client-12345')!;
    const c2 = hashClientId('other-client-67890')!;

    await store.create(makeSession('del-1', 'demo'), c1);
    expect(await store.deleteByClient('del-1', c2)).toBe(false);
    expect(await store.get('del-1')).not.toBeNull();

    expect(await store.deleteByClient('del-1', c1)).toBe(true);
    expect(await store.get('del-1')).toBeNull();
    expect(deleteManyMock).toHaveBeenCalledWith({ where: { id: 'del-1', clientIdHash: c1 } });
  });

  it('extracts root-cause line from verbose Prisma errors and redacts connection URLs', () => {
    const verbose = new Error(
      [
        'Invalid `prisma.interviewSession.findMany()` invocation in',
        'C:\\app\\session-store.service.ts:382:48',
        '',
        '  379',
        '  380 if (this.canAttemptPrisma()) {',
        '→ 381   const rows = await this.prisma.interviewSession.findMany(',
        "Can't reach database server at postgres://user:pass@localhost:5432/codegrill",
      ].join('\n'),
    );
    const info = extractPrismaErrorInfo(verbose);
    expect(info.message).toContain("Can't reach database server at postgresql://[REDACTED]");
    expect(info.message).not.toContain('pass');
  });

  it('returns owner hash from getWithOwner and backs off exponentially on repeated circuit opens', async () => {
    let clock = 1_700_000_000_000;
    const findUnique = vi.fn().mockResolvedValue(null);
    const createMock = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const prismaMock = {
      interviewSession: {
        create: createMock,
        findUnique,
      },
      $queryRawUnsafe: vi.fn().mockRejectedValue(new Error('connect ECONNREFUSED')),
    } as unknown as PrismaClient;

    const store = SessionStoreService.createForTesting({
      prisma: prismaMock,
      now: () => clock,
      failureThreshold: 1,
      cooldownMs: 30_000,
    });

    const ownerHash = hashClientId('owner-abc-123456')!;
    await store.create(makeSession('own-1', 'repo-a'), ownerHash);
    const found = await store.getWithOwner('own-1');
    expect(found?.clientIdHash).toBe(ownerHash);
    expect(store.getStorageStatus().mode).toBe('memory_fallback');

    // First cooldown is 30s; second open doubles to 60s.
    clock += 30_000;
    await store.create(makeSession('own-2', 'repo-b'), ownerHash);
    const secondRetryAt = Date.parse(store.getStorageStatus().retryAt!);
    expect(secondRetryAt - clock).toBe(60_000);

    // Startup probe immediately marks storage unhealthy when DB is down.
    const probeStore = SessionStoreService.createForTesting({
      prisma: prismaMock,
      now: () => clock,
      failureThreshold: 3,
      cooldownMs: 30_000,
    });
    probeStore.onModuleInit();
    await new Promise((r) => setTimeout(r, 20));
    expect(probeStore.getStorageStatus().mode).toBe('memory_fallback');
    expect(probeStore.getStorageStatus().healthy).toBe(false);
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

  it('dual-writes job snapshots to cache and falls back on getJobSnapshot', async () => {
    const fakeSession = makeSession('job-sess-cache', 'demo');
    const cachedMap = new Map<string, InterviewJobSnapshot>();
    const cacheMock = {
      set: vi.fn(async (key: string, value: InterviewJobSnapshot) => {
        cachedMap.set(key, value);
      }),
      get: vi.fn(async (key: string) => cachedMap.get(key) ?? null),
    } as unknown as RepoCacheService;

    const interviewService = {
      createSession: vi.fn(
        async (
          _raw: unknown,
          _hash: string | null,
          onProgress?: (evt: { stage: 'fetching_tree'; message: string; elapsedMs: number }) => void,
        ) => {
          onProgress?.({ stage: 'fetching_tree', message: 'scan tree', elapsedMs: 40 });
          return fakeSession;
        },
      ),
    } as unknown as InterviewService;

    const jobService = new InterviewJobService(interviewService, cacheMock);
    const { jobId } = jobService.startJob({}, null);
    await new Promise<void>((resolve) => setTimeout(resolve, 25));

    expect(cacheMock.set).toHaveBeenCalled();
    const persisted = cachedMap.get(jobCacheKey(jobId));
    expect(persisted?.status).toBe('completed');
    expect(persisted?.sessionId).toBe('job-sess-cache');
    expect(persisted?.stages).toHaveLength(1);

    // Simulate a fresh service instance with empty local memory falling back to cache
    const freshJobService = new InterviewJobService(interviewService, cacheMock);
    const restored = await freshJobService.getJobSnapshot(jobId);
    expect(restored?.status).toBe('completed');
    expect(restored?.sessionId).toBe('job-sess-cache');
  });

  it('persists failed job snapshots cleanly', async () => {
    const cachedMap = new Map<string, InterviewJobSnapshot>();
    const cacheMock = {
      set: vi.fn(async (key: string, value: InterviewJobSnapshot) => {
        cachedMap.set(key, value);
      }),
      get: vi.fn(async (key: string) => cachedMap.get(key) ?? null),
    } as unknown as RepoCacheService;

    const interviewService = {
      createSession: vi.fn().mockRejectedValue(new Error('boom')),
    } as unknown as InterviewService;

    const jobService = new InterviewJobService(interviewService, cacheMock);
    const { jobId } = jobService.startJob({}, null);
    await new Promise<void>((resolve) => setTimeout(resolve, 25));

    const snap = await jobService.getJobSnapshot(jobId);
    expect(snap?.status).toBe('failed');
    expect(snap?.error?.message).toBe('boom');
  });

  it('never stores user PAT in job snapshots and redacts PATs in job_error messages', async () => {
    const syntheticPat = ['github', 'pat', '11JOB22SNAP33REDACT44OK'].join('_');
    const cachedMap = new Map<string, InterviewJobSnapshot>();
    const cacheMock = {
      set: vi.fn(async (key: string, value: InterviewJobSnapshot) => {
        cachedMap.set(key, value);
      }),
      get: vi.fn(async (key: string) => cachedMap.get(key) ?? null),
    } as unknown as RepoCacheService;

    const interviewService = {
      createSession: vi.fn().mockRejectedValue(new Error(`Upstream error with ${syntheticPat}`)),
    } as unknown as InterviewService;

    const jobService = new InterviewJobService(interviewService, cacheMock);
    const { jobId } = jobService.startJob({}, null, syntheticPat);
    await new Promise<void>((resolve) => setTimeout(resolve, 25));

    const snap = await jobService.getJobSnapshot(jobId);
    expect(snap?.status).toBe('failed');
    expect(JSON.stringify(snap)).not.toContain(syntheticPat);
    expect(snap?.error?.message).toContain('[REDACTED]');
    expect(interviewService.createSession).toHaveBeenCalledWith(
      {},
      null,
      expect.any(Function),
      syntheticPat,
    );
  });
});
