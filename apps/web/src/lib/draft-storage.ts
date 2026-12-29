import type { StructuredAnswerFields } from './answer-signals';

export const DRAFT_KEY_PREFIX = 'codegrill_draft_v2_';
export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface TurnDraftPayload {
  answerMode: 'free' | 'structured';
  answer: string;
  structuredFields: StructuredAnswerFields;
  codePatch: string;
}

interface StoredDraftEnvelope extends TurnDraftPayload {
  updatedAt: number;
}

function resolveStorage(explicit?: Storage | null): Storage | null {
  if (explicit !== undefined) return explicit;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isValidEnvelope(value: unknown): value is StoredDraftEnvelope {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  if (record.answerMode !== 'free' && record.answerMode !== 'structured') return false;
  if (typeof record.answer !== 'string') return false;
  if (typeof record.codePatch !== 'string') return false;
  if (typeof record.updatedAt !== 'number' || !Number.isFinite(record.updatedAt)) return false;

  const fields = record.structuredFields;
  if (typeof fields !== 'object' || fields === null) return false;
  const f = fields as Record<string, unknown>;
  return typeof f.core === 'string' && typeof f.edge === 'string' && typeof f.tradeoff === 'string';
}

export function buildDraftKey(sessionId: string, turnIndex: number): string {
  return `${DRAFT_KEY_PREFIX}${sessionId}_${turnIndex}`;
}

export function isDraftEmpty(draft: TurnDraftPayload): boolean {
  return (
    draft.answer.trim().length === 0 &&
    draft.structuredFields.core.trim().length === 0 &&
    draft.structuredFields.edge.trim().length === 0 &&
    draft.structuredFields.tradeoff.trim().length === 0 &&
    draft.codePatch.trim().length === 0
  );
}

export function pruneExpiredDrafts(now: number = Date.now(), storage?: Storage | null): number {
  const store = resolveStorage(storage);
  if (!store) return 0;

  let removed = 0;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key && key.startsWith(DRAFT_KEY_PREFIX)) {
        keys.push(key);
      }
    }

    for (const key of keys) {
      let shouldRemove = false;
      try {
        const raw = store.getItem(key);
        if (!raw) {
          shouldRemove = true;
        } else {
          const parsed: unknown = JSON.parse(raw);
          if (!isValidEnvelope(parsed) || now - parsed.updatedAt > DRAFT_TTL_MS) {
            shouldRemove = true;
          }
        }
      } catch {
        shouldRemove = true;
      }

      if (shouldRemove) {
        try {
          store.removeItem(key);
          removed += 1;
        } catch {
          // Ignore single-key removal failures.
        }
      }
    }
  } catch {
    return removed;
  }

  return removed;
}

export function loadTurnDraft(
  sessionId: string,
  turnIndex: number,
  now: number = Date.now(),
  storage?: Storage | null,
): TurnDraftPayload | null {
  const store = resolveStorage(storage);
  if (!store) return null;

  const key = buildDraftKey(sessionId, turnIndex);
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidEnvelope(parsed) || now - parsed.updatedAt > DRAFT_TTL_MS) {
      store.removeItem(key);
      return null;
    }
    return {
      answerMode: parsed.answerMode,
      answer: parsed.answer,
      structuredFields: {
        core: parsed.structuredFields.core,
        edge: parsed.structuredFields.edge,
        tradeoff: parsed.structuredFields.tradeoff,
      },
      codePatch: parsed.codePatch,
    };
  } catch {
    try {
      store.removeItem(key);
    } catch {
      // Ignore cleanup failure in private mode or blocked storage.
    }
    return null;
  }
}

export function saveTurnDraft(
  sessionId: string,
  turnIndex: number,
  draft: TurnDraftPayload,
  now: number = Date.now(),
  storage?: Storage | null,
): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;

  const key = buildDraftKey(sessionId, turnIndex);
  if (isDraftEmpty(draft)) {
    try {
      store.removeItem(key);
    } catch {
      // Ignore storage restrictions.
    }
    return false;
  }

  const envelope: StoredDraftEnvelope = {
    answerMode: draft.answerMode,
    answer: draft.answer,
    structuredFields: {
      core: draft.structuredFields.core,
      edge: draft.structuredFields.edge,
      tradeoff: draft.structuredFields.tradeoff,
    },
    codePatch: draft.codePatch,
    updatedAt: now,
  };
  const serialized = JSON.stringify(envelope);

  try {
    store.setItem(key, serialized);
    return true;
  } catch {
    pruneExpiredDrafts(now, store);
    try {
      store.setItem(key, serialized);
      return true;
    } catch {
      return false;
    }
  }
}

export function clearTurnDraft(
  sessionId: string,
  turnIndex: number,
  storage?: Storage | null,
): void {
  const store = resolveStorage(storage);
  if (!store) return;

  try {
    store.removeItem(buildDraftKey(sessionId, turnIndex));
  } catch {
    // Ignore storage restrictions.
  }
}
