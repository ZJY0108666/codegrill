import { describe, expect, it } from 'vitest';
import {
  ACTIVE_JOB_STORAGE_KEY,
  ACTIVE_JOB_TTL_MS,
  clearActiveJob,
  loadActiveJob,
  saveActiveJob,
  type ActiveInterviewJobRecord,
} from '../lib/job-storage';

function createMemoryStorage(options?: {
  alwaysThrow?: boolean;
  initial?: Record<string, string>;
}): Storage {
  const data = new Map<string, string>(Object.entries(options?.initial ?? {}));

  return {
    get length() {
      if (options?.alwaysThrow) throw new Error('Storage unavailable');
      return data.size;
    },
    clear() {
      if (options?.alwaysThrow) throw new Error('Storage unavailable');
      data.clear();
    },
    getItem(key: string) {
      if (options?.alwaysThrow) throw new Error('Storage unavailable');
      return data.get(key) ?? null;
    },
    key(index: number) {
      if (options?.alwaysThrow) throw new Error('Storage unavailable');
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      if (options?.alwaysThrow) throw new Error('Storage unavailable');
      data.delete(key);
    },
    setItem(key: string, value: string) {
      if (options?.alwaysThrow) throw new Error('Storage unavailable');
      data.set(key, value);
    },
  };
}

function makeRecord(overrides: Partial<ActiveInterviewJobRecord> = {}): ActiveInterviewJobRecord {
  return {
    jobId: 'job-1234',
    repoUrl: 'https://github.com/vercel/swr',
    targetRole: 'frontend',
    strictness: 'standard',
    maxTurns: 6,
    focusNote: 'cache',
    jdText: '负责前端核心架构设计与性能优化，深入理解 React Hooks 与缓存一致性。',
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('job-storage', () => {
  it('saves, loads, and clears active interview job record', () => {
    const storage = createMemoryStorage();
    const record = makeRecord();

    expect(saveActiveJob(record, storage)).toBe(true);
    expect(loadActiveJob(record.createdAt + 10_000, storage)).toEqual(record);

    clearActiveJob(storage);
    expect(loadActiveJob(record.createdAt + 10_000, storage)).toBeNull();
  });

  it('expires records older than 15 minutes and removes them', () => {
    const storage = createMemoryStorage();
    const record = makeRecord();

    saveActiveJob(record, storage);
    expect(loadActiveJob(record.createdAt + ACTIVE_JOB_TTL_MS + 1, storage)).toBeNull();
    expect(storage.getItem(ACTIVE_JOB_STORAGE_KEY)).toBeNull();
  });

  it('cleans up corrupted JSON or invalid shape safely', () => {
    const broken = createMemoryStorage({
      initial: { [ACTIVE_JOB_STORAGE_KEY]: '{invalid-json' },
    });
    expect(loadActiveJob(1_700_000_000_000, broken)).toBeNull();
    expect(broken.getItem(ACTIVE_JOB_STORAGE_KEY)).toBeNull();

    const badShape = createMemoryStorage({
      initial: { [ACTIVE_JOB_STORAGE_KEY]: JSON.stringify({ jobId: 'x', maxTurns: 99 }) },
    });
    expect(loadActiveJob(1_700_000_000_000, badShape)).toBeNull();
    expect(badShape.getItem(ACTIVE_JOB_STORAGE_KEY)).toBeNull();
  });

  it('never throws when sessionStorage is blocked or unavailable', () => {
    const broken = createMemoryStorage({ alwaysThrow: true });
    expect(saveActiveJob(makeRecord(), broken)).toBe(false);
    expect(loadActiveJob(1_700_000_000_000, broken)).toBeNull();
    expect(() => clearActiveJob(broken)).not.toThrow();

    expect(saveActiveJob(makeRecord(), null)).toBe(false);
    expect(loadActiveJob(1_700_000_000_000, null)).toBeNull();
  });
});
