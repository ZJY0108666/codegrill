import { describe, expect, it } from 'vitest';
import {
  buildDraftKey,
  clearTurnDraft,
  DRAFT_KEY_PREFIX,
  DRAFT_TTL_MS,
  loadTurnDraft,
  pruneExpiredDrafts,
  saveTurnDraft,
  type TurnDraftPayload,
} from '../lib/draft-storage';

function createMemoryStorage(options?: {
  throwOnSet?: number;
  alwaysThrow?: boolean;
  initial?: Record<string, string>;
}): Storage {
  const data = new Map<string, string>(Object.entries(options?.initial ?? {}));
  let remainingSetErrors = options?.throwOnSet ?? 0;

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
      if (remainingSetErrors > 0) {
        remainingSetErrors -= 1;
        throw new Error('QuotaExceededError');
      }
      data.set(key, value);
    },
  };
}

function makeDraft(overrides: Partial<TurnDraftPayload> = {}): TurnDraftPayload {
  return {
    answerMode: 'free',
    answer: '核心思路是先校验输入再写入缓存。',
    structuredFields: { core: '', edge: '', tradeoff: '' },
    codePatch: '',
    ...overrides,
  };
}

describe('draft-storage', () => {
  it('isolates drafts by sessionId and turnIndex and clears only the target turn', () => {
    const storage = createMemoryStorage();
    const now = 1_700_000_000_000;

    const draftA1 = makeDraft({ answer: 'session A turn 1' });
    const draftA2 = makeDraft({
      answerMode: 'structured',
      answer: '',
      structuredFields: { core: '核心实现', edge: '超时兜底', tradeoff: '内存换延迟' },
      codePatch: 'return cache.get(key);',
    });
    const draftB1 = makeDraft({ answer: 'session B turn 1' });

    expect(saveTurnDraft('sess-a', 1, draftA1, now, storage)).toBe(true);
    expect(saveTurnDraft('sess-a', 2, draftA2, now, storage)).toBe(true);
    expect(saveTurnDraft('sess-b', 1, draftB1, now, storage)).toBe(true);

    expect(loadTurnDraft('sess-a', 1, now, storage)).toEqual(draftA1);
    expect(loadTurnDraft('sess-a', 2, now, storage)).toEqual(draftA2);
    expect(loadTurnDraft('sess-b', 1, now, storage)).toEqual(draftB1);
    expect(loadTurnDraft('sess-a', 3, now, storage)).toBeNull();

    clearTurnDraft('sess-a', 1, storage);
    expect(loadTurnDraft('sess-a', 1, now, storage)).toBeNull();
    expect(loadTurnDraft('sess-a', 2, now, storage)).toEqual(draftA2);
    expect(loadTurnDraft('sess-b', 1, now, storage)).toEqual(draftB1);
  });

  it('removes stored entry when saving an empty or whitespace-only draft', () => {
    const storage = createMemoryStorage();
    const now = 1_700_000_000_000;

    saveTurnDraft('sess-1', 1, makeDraft({ answer: 'some text' }), now, storage);
    expect(storage.getItem(buildDraftKey('sess-1', 1))).not.toBeNull();

    const saved = saveTurnDraft(
      'sess-1',
      1,
      {
        answerMode: 'structured',
        answer: '   ',
        structuredFields: { core: ' ', edge: '', tradeoff: '\n' },
        codePatch: '  ',
      },
      now,
      storage,
    );

    expect(saved).toBe(false);
    expect(storage.getItem(buildDraftKey('sess-1', 1))).toBeNull();
  });

  it('prunes expired and corrupted drafts while keeping valid and unrelated keys', () => {
    const storage = createMemoryStorage();
    const now = 1_700_000_000_000;

    storage.setItem('unrelated_key', 'keep-me');
    saveTurnDraft('sess-old', 1, makeDraft({ answer: 'expired' }), now - DRAFT_TTL_MS - 1000, storage);
    saveTurnDraft('sess-fresh', 2, makeDraft({ answer: 'fresh' }), now - 1000, storage);
    storage.setItem(`${DRAFT_KEY_PREFIX}broken_1`, '{not-valid-json');
    storage.setItem(`${DRAFT_KEY_PREFIX}bad_shape_1`, JSON.stringify({ answer: 123 }));

    const removed = pruneExpiredDrafts(now, storage);
    expect(removed).toBe(3);
    expect(storage.getItem('unrelated_key')).toBe('keep-me');
    expect(loadTurnDraft('sess-old', 1, now, storage)).toBeNull();
    expect(loadTurnDraft('sess-fresh', 2, now, storage)?.answer).toBe('fresh');
  });

  it('deletes corrupted or expired draft on loadTurnDraft', () => {
    const storage = createMemoryStorage();
    const now = 1_700_000_000_000;

    const expiredKey = buildDraftKey('sess-exp', 1);
    saveTurnDraft('sess-exp', 1, makeDraft(), now - DRAFT_TTL_MS - 1, storage);
    expect(storage.getItem(expiredKey)).not.toBeNull();
    expect(loadTurnDraft('sess-exp', 1, now, storage)).toBeNull();
    expect(storage.getItem(expiredKey)).toBeNull();

    const badKey = buildDraftKey('sess-bad', 1);
    storage.setItem(badKey, 'corrupted');
    expect(loadTurnDraft('sess-bad', 1, now, storage)).toBeNull();
    expect(storage.getItem(badKey)).toBeNull();
  });

  it('retries once after pruning expired drafts on quota error', () => {
    const storage = createMemoryStorage({
      throwOnSet: 1,
      initial: { [`${DRAFT_KEY_PREFIX}old_1`]: JSON.stringify({ bad: true }) },
    });
    const now = 1_700_000_000_000;

    const saved = saveTurnDraft('sess-new', 1, makeDraft({ answer: 'retry ok' }), now, storage);

    expect(saved).toBe(true);
    expect(storage.getItem(`${DRAFT_KEY_PREFIX}old_1`)).toBeNull();
    expect(loadTurnDraft('sess-new', 1, now, storage)?.answer).toBe('retry ok');
  });

  it('never throws when localStorage is blocked or completely full', () => {
    const broken = createMemoryStorage({ alwaysThrow: true });
    expect(() => pruneExpiredDrafts(Date.now(), broken)).not.toThrow();
    expect(pruneExpiredDrafts(Date.now(), broken)).toBe(0);
    expect(loadTurnDraft('sess-1', 1, Date.now(), broken)).toBeNull();
    expect(saveTurnDraft('sess-1', 1, makeDraft(), Date.now(), broken)).toBe(false);
    expect(() => clearTurnDraft('sess-1', 1, broken)).not.toThrow();

    const nullResult = loadTurnDraft('sess-1', 1, Date.now(), null);
    expect(nullResult).toBeNull();
    expect(saveTurnDraft('sess-1', 1, makeDraft(), Date.now(), null)).toBe(false);
  });
});
