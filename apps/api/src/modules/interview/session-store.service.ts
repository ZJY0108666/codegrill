import { Injectable } from '@nestjs/common';
import type { InterviewSessionState } from '@codegrill/shared';

interface StoredEntry {
  session: InterviewSessionState;
  expiresAt: number;
}

const SESSION_TTL_MS = 86_400_000; // 24h
const MAX_SESSIONS = 200;

@Injectable()
export class SessionStoreService {
  private readonly store = new Map<string, StoredEntry>();

  private prune(): void {
    const now = Date.now();
    for (const [id, entry] of this.store.entries()) {
      if (now > entry.expiresAt) {
        this.store.delete(id);
      }
    }
    while (this.store.size >= MAX_SESSIONS) {
      const oldestKey = this.store.keys().next().value;
      if (!oldestKey) break;
      this.store.delete(oldestKey);
    }
  }

  create(session: InterviewSessionState): InterviewSessionState {
    this.prune();
    this.store.set(session.id, {
      session,
      expiresAt: Date.now() + SESSION_TTL_MS,
    });
    return session;
  }

  get(id: string): InterviewSessionState | null {
    const entry = this.store.get(id);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(id);
      return null;
    }
    return entry.session;
  }

  update(session: InterviewSessionState): InterviewSessionState {
    this.store.set(session.id, {
      session,
      expiresAt: Date.now() + SESSION_TTL_MS,
    });
    return session;
  }
}
