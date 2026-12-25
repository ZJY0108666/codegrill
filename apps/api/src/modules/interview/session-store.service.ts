import crypto from 'node:crypto';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import type { InterviewSessionState, InterviewSessionSummary } from '@codegrill/shared';
import { validateEnv } from '../../config/env';

interface StoredEntry {
  session: InterviewSessionState;
  clientIdHash: string | null;
  expiresAt: number;
}

const SESSION_TTL_MS = 86_400_000 * 7; // 7 days in memory fallback
const MAX_SESSIONS = 200;

export function hashClientId(rawClientId?: string | null): string | null {
  const trimmed = rawClientId?.trim();
  if (!trimmed || trimmed.length < 6) return null;
  return crypto.createHash('sha256').update(trimmed).digest('hex').slice(0, 32);
}

function toSummary(session: InterviewSessionState): InterviewSessionSummary {
  return {
    id: session.id,
    owner: session.owner,
    repo: session.repo,
    commitSha: session.commitSha,
    targetRole: session.targetRole,
    strictness: session.strictness,
    status: session.status,
    currentTurn: session.currentTurn,
    maxTurns: session.maxTurns,
    ...(session.report ? { overallScore: session.report.overallScore } : {}),
    llmMode: session.llmMode,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

@Injectable()
export class SessionStoreService implements OnModuleDestroy {
  private readonly store = new Map<string, StoredEntry>();
  private readonly prisma: PrismaClient | null = null;
  private prismaAvailable = true;

  constructor() {
    const env = validateEnv(process.env);
    if (env.DATABASE_URL && env.NODE_ENV !== 'test') {
      this.prisma = new PrismaClient({
        log: ['error'],
      });
    } else {
      this.prismaAvailable = false;
    }
  }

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

  async create(
    session: InterviewSessionState,
    clientIdHash: string | null = null,
  ): Promise<InterviewSessionState> {
    this.prune();
    this.store.set(session.id, {
      session,
      clientIdHash,
      expiresAt: Date.now() + SESSION_TTL_MS,
    });

    if (this.prisma && this.prismaAvailable) {
      try {
        await this.prisma.interviewSession.create({
          data: {
            id: session.id,
            clientIdHash,
            owner: session.owner,
            repo: session.repo,
            commitSha: session.commitSha,
            targetRole: session.targetRole,
            strictness: session.strictness,
            focusNote: session.focusNote,
            jdText: session.jdText,
            status: session.status,
            currentTurn: session.currentTurn,
            maxTurns: session.maxTurns,
            overallScore: session.report?.overallScore ?? null,
            llmMode: session.llmMode,
            stateJson: session as unknown as Prisma.InputJsonValue,
            tokenUsed: session.tokenUsed,
          },
        });
      } catch {
        this.prismaAvailable = false;
      }
    }

    return session;
  }

  async get(id: string): Promise<InterviewSessionState | null> {
    const entry = this.store.get(id);
    if (entry) {
      if (Date.now() > entry.expiresAt) {
        this.store.delete(id);
      } else {
        return entry.session;
      }
    }

    if (this.prisma && this.prismaAvailable) {
      try {
        const row = await this.prisma.interviewSession.findUnique({ where: { id } });
        if (row?.stateJson) {
          const restored = row.stateJson as unknown as InterviewSessionState;
          this.store.set(restored.id, {
            session: restored,
            clientIdHash: row.clientIdHash,
            expiresAt: Date.now() + SESSION_TTL_MS,
          });
          return restored;
        }
      } catch {
        this.prismaAvailable = false;
      }
    }

    return null;
  }

  async update(session: InterviewSessionState): Promise<InterviewSessionState> {
    const existing = this.store.get(session.id);
    this.store.set(session.id, {
      session,
      clientIdHash: existing?.clientIdHash ?? null,
      expiresAt: Date.now() + SESSION_TTL_MS,
    });

    if (this.prisma && this.prismaAvailable) {
      try {
        await this.prisma.interviewSession.update({
          where: { id: session.id },
          data: {
            status: session.status,
            currentTurn: session.currentTurn,
            overallScore: session.report?.overallScore ?? null,
            tokenUsed: session.tokenUsed,
            stateJson: session as unknown as Prisma.InputJsonValue,
          },
        });
      } catch {
        this.prismaAvailable = false;
      }
    }

    return session;
  }

  async listByClient(
    clientIdHash: string,
    repoFilter?: string,
  ): Promise<InterviewSessionSummary[]> {
    const normalizedFilter = repoFilter?.trim().toLowerCase() ?? '';

    if (this.prisma && this.prismaAvailable) {
      try {
        const rows = await this.prisma.interviewSession.findMany({
          where: { clientIdHash },
          orderBy: { createdAt: 'desc' },
          take: 50,
        });
        const summaries = rows.map((row) =>
          toSummary(row.stateJson as unknown as InterviewSessionState),
        );
        return normalizedFilter
          ? summaries.filter((item) =>
              `${item.owner}/${item.repo}`.toLowerCase().includes(normalizedFilter),
            )
          : summaries;
      } catch {
        this.prismaAvailable = false;
      }
    }

    const now = Date.now();
    const list: InterviewSessionSummary[] = [];
    for (const entry of this.store.values()) {
      if (now > entry.expiresAt) continue;
      if (entry.clientIdHash !== clientIdHash) continue;
      const summary = toSummary(entry.session);
      if (
        normalizedFilter &&
        !`${summary.owner}/${summary.repo}`.toLowerCase().includes(normalizedFilter)
      ) {
        continue;
      }
      list.push(summary);
    }

    list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.prisma) {
      await this.prisma.$disconnect().catch(() => undefined);
    }
  }
}
