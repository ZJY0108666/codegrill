import crypto from 'node:crypto';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import type { InterviewSessionState, InterviewSessionSummary } from '@codegrill/shared';
import { validateEnv } from '../../config/env';

interface StoredEntry {
  session: InterviewSessionState;
  clientIdHash: string | null;
  expiresAt: number;
}

export interface SessionStoreStorageStatus {
  mode: 'postgres' | 'memory_fallback' | 'memory_only';
  healthy: boolean;
  persistent: boolean;
  consecutiveFailures: number;
  retryAt: string | null;
}

type LogLevel = 'info' | 'warn' | 'error';

export interface SessionStoreTestOptions {
  prisma?: PrismaClient | null;
  now?: () => number;
  failureThreshold?: number;
  cooldownMs?: number;
  logger?: (level: LogLevel, payload: Record<string, unknown>) => void;
}

const SESSION_TTL_MS = 86_400_000 * 7; // 7 days in memory fallback
const MAX_SESSIONS = 200;
const DEFAULT_FAILURE_THRESHOLD = 3;
const DEFAULT_COOLDOWN_MS = 30_000;
const MAX_COOLDOWN_MS = 300_000;
const STARTUP_PROBE_TIMEOUT_MS = 2_500;
const NON_TRANSIENT_BUSINESS_CODES = new Set(['P2025', 'P2002', 'P2003', 'P2023']);

function withShortConnectTimeout(dbUrl: string): string {
  try {
    const parsed = new URL(dbUrl);
    if (!parsed.searchParams.has('connect_timeout')) {
      parsed.searchParams.set('connect_timeout', '2');
    }
    return parsed.toString();
  } catch {
    return dbUrl;
  }
}

function defaultJsonLogger(level: LogLevel, payload: Record<string, unknown>): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    component: 'SessionStoreService',
    ...payload,
  });
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function extractPrismaErrorInfo(error: unknown): { code?: string; message: string } {
  const code =
    typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
      ? error.code
      : undefined;
  const rawMessage = error instanceof Error ? error.message : String(error);
  const meaningfulLines = rawMessage
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !/^at\s+/.test(line) &&
        !/^\d+\s*\|/.test(line) &&
        !/^→/.test(line) &&
        !/^Invalid `prisma\./i.test(line),
    );
  const chosen = meaningfulLines[meaningfulLines.length - 1] ?? rawMessage;
  const sanitized = chosen
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
  return {
    ...(code ? { code } : {}),
    message: sanitized || 'Unknown Prisma error',
  };
}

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
    ...(session.companyStyle ? { companyStyle: session.companyStyle } : {}),
    ...(session.seniority ? { seniority: session.seniority } : {}),
    ...(session.interviewMode ? { interviewMode: session.interviewMode } : {}),
    status: session.status,
    currentTurn: session.currentTurn,
    maxTurns: session.maxTurns,
    ...(session.report ? { overallScore: session.report.overallScore } : {}),
    llmMode: session.llmMode,
    isPrivateRepo: Boolean(session.isPrivateRepo),
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

@Injectable()
export class SessionStoreService implements OnModuleInit, OnModuleDestroy {
  private readonly store = new Map<string, StoredEntry>();
  private readonly prisma: PrismaClient | null = null;
  private consecutiveFailures = 0;
  private circuitOpenUntil = 0;
  private circuitOpenCount = 0;
  private failureThreshold = DEFAULT_FAILURE_THRESHOLD;
  private cooldownMs = DEFAULT_COOLDOWN_MS;
  private now: () => number = () => Date.now();
  private logger: (level: LogLevel, payload: Record<string, unknown>) => void = defaultJsonLogger;

  constructor() {
    const env = validateEnv(process.env);
    if (env.DATABASE_URL && env.NODE_ENV !== 'test') {
      this.prisma = new PrismaClient({
        datasources: {
          db: {
            url: withShortConnectTimeout(env.DATABASE_URL),
          },
        },
        log: [],
      });
    }
  }

  onModuleInit(): void {
    if (this.prisma && typeof this.prisma.$queryRawUnsafe === 'function') {
      void this.probeStartupConnection();
    }
  }

  private async probeStartupConnection(): Promise<void> {
    if (!this.prisma) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`PostgreSQL startup probe timed out after ${STARTUP_PROBE_TIMEOUT_MS}ms`)),
          STARTUP_PROBE_TIMEOUT_MS,
        );
        timer.unref?.();
      });
      await Promise.race([this.prisma.$queryRawUnsafe('SELECT 1'), timeoutPromise]);
      this.recordPrismaSuccess('startup_probe');
    } catch (error) {
      const { code, message } = extractPrismaErrorInfo(error);
      this.consecutiveFailures = this.failureThreshold;
      const effectiveCooldown = Math.min(
        MAX_COOLDOWN_MS,
        this.cooldownMs * 2 ** this.circuitOpenCount,
      );
      this.circuitOpenUntil = this.now() + effectiveCooldown;
      this.circuitOpenCount += 1;
      this.logger('warn', {
        event: 'prisma_startup_probe_failed',
        ...(code ? { code } : {}),
        message,
        cooldownMs: effectiveCooldown,
        retryAt: new Date(this.circuitOpenUntil).toISOString(),
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  static createForTesting(options: SessionStoreTestOptions): SessionStoreService {
    const instance = Object.create(SessionStoreService.prototype) as Record<string, unknown>;
    instance.store = new Map<string, StoredEntry>();
    instance.prisma = options.prisma ?? null;
    instance.consecutiveFailures = 0;
    instance.circuitOpenUntil = 0;
    instance.circuitOpenCount = 0;
    instance.failureThreshold = options.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD;
    instance.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    instance.now = options.now ?? (() => Date.now());
    instance.logger = options.logger ?? (() => undefined);
    return instance as unknown as SessionStoreService;
  }

  private canAttemptPrisma(): boolean {
    if (!this.prisma) return false;
    return this.circuitOpenUntil === 0 || this.now() >= this.circuitOpenUntil;
  }

  private recordPrismaSuccess(operation: string): void {
    if (this.consecutiveFailures > 0 || this.circuitOpenUntil > 0) {
      this.logger('info', {
        event: 'prisma_recovered',
        operation,
        previousFailures: this.consecutiveFailures,
      });
    }
    this.consecutiveFailures = 0;
    this.circuitOpenUntil = 0;
    this.circuitOpenCount = 0;
  }

  private handlePrismaError(operation: string, error: unknown): void {
    const { code, message } = extractPrismaErrorInfo(error);
    if (code && NON_TRANSIENT_BUSINESS_CODES.has(code)) {
      this.logger('warn', {
        event: 'prisma_business_error',
        operation,
        code,
        message,
      });
      return;
    }

    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.failureThreshold) {
      const effectiveCooldown = Math.min(
        MAX_COOLDOWN_MS,
        this.cooldownMs * 2 ** this.circuitOpenCount,
      );
      this.circuitOpenUntil = this.now() + effectiveCooldown;
      this.circuitOpenCount += 1;
      this.logger('error', {
        event: 'prisma_circuit_open',
        operation,
        ...(code ? { code } : {}),
        message,
        consecutiveFailures: this.consecutiveFailures,
        cooldownMs: effectiveCooldown,
        retryAt: new Date(this.circuitOpenUntil).toISOString(),
      });
    } else {
      this.logger('warn', {
        event: 'prisma_transient_error',
        operation,
        ...(code ? { code } : {}),
        message,
        consecutiveFailures: this.consecutiveFailures,
        failureThreshold: this.failureThreshold,
      });
    }
  }

  getStorageStatus(): SessionStoreStorageStatus {
    if (!this.prisma) {
      return {
        mode: 'memory_only',
        healthy: true,
        persistent: false,
        consecutiveFailures: 0,
        retryAt: null,
      };
    }

    if (this.circuitOpenUntil > this.now()) {
      return {
        mode: 'memory_fallback',
        healthy: false,
        persistent: false,
        consecutiveFailures: this.consecutiveFailures,
        retryAt: new Date(this.circuitOpenUntil).toISOString(),
      };
    }

    return {
      mode: 'postgres',
      healthy: true,
      persistent: true,
      consecutiveFailures: this.consecutiveFailures,
      retryAt: null,
    };
  }

  private prune(): void {
    const now = this.now();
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
      expiresAt: this.now() + SESSION_TTL_MS,
    });

    if (this.canAttemptPrisma() && this.prisma) {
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
        this.recordPrismaSuccess('create');
      } catch (error) {
        this.handlePrismaError('create', error);
      }
    }

    return session;
  }

  async getWithOwner(
    id: string,
  ): Promise<{ session: InterviewSessionState; clientIdHash: string | null } | null> {
    const entry = this.store.get(id);
    if (entry) {
      if (this.now() > entry.expiresAt) {
        this.store.delete(id);
      } else {
        return { session: entry.session, clientIdHash: entry.clientIdHash };
      }
    }

    if (this.canAttemptPrisma() && this.prisma) {
      try {
        const row = await this.prisma.interviewSession.findUnique({ where: { id } });
        this.recordPrismaSuccess('get');
        if (row?.stateJson) {
          const restored = row.stateJson as unknown as InterviewSessionState;
          this.store.set(restored.id, {
            session: restored,
            clientIdHash: row.clientIdHash,
            expiresAt: this.now() + SESSION_TTL_MS,
          });
          return { session: restored, clientIdHash: row.clientIdHash };
        }
      } catch (error) {
        this.handlePrismaError('get', error);
      }
    }

    return null;
  }

  async get(id: string): Promise<InterviewSessionState | null> {
    const entry = await this.getWithOwner(id);
    return entry ? entry.session : null;
  }

  async update(session: InterviewSessionState): Promise<InterviewSessionState> {
    const existing = this.store.get(session.id);
    const clientIdHash = existing?.clientIdHash ?? null;
    this.store.set(session.id, {
      session,
      clientIdHash,
      expiresAt: this.now() + SESSION_TTL_MS,
    });

    if (this.canAttemptPrisma() && this.prisma) {
      try {
        await this.prisma.interviewSession.upsert({
          where: { id: session.id },
          update: {
            status: session.status,
            currentTurn: session.currentTurn,
            overallScore: session.report?.overallScore ?? null,
            tokenUsed: session.tokenUsed,
            stateJson: session as unknown as Prisma.InputJsonValue,
          },
          create: {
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
        this.recordPrismaSuccess('update');
      } catch (error) {
        this.handlePrismaError('update', error);
      }
    }

    return session;
  }

  async deleteByClient(id: string, clientIdHash: string): Promise<boolean> {
    let deleted = false;
    const existing = this.store.get(id);
    if (existing && existing.clientIdHash === clientIdHash) {
      this.store.delete(id);
      deleted = true;
    }

    if (this.canAttemptPrisma() && this.prisma) {
      try {
        const result = await this.prisma.interviewSession.deleteMany({
          where: { id, clientIdHash },
        });
        this.recordPrismaSuccess('deleteByClient');
        if (result.count > 0) {
          deleted = true;
        }
      } catch (error) {
        this.handlePrismaError('deleteByClient', error);
      }
    }

    return deleted;
  }

  async listByClient(
    clientIdHash: string,
    repoFilter?: string,
  ): Promise<InterviewSessionSummary[]> {
    const normalizedFilter = repoFilter?.trim().toLowerCase() ?? '';

    if (this.canAttemptPrisma() && this.prisma) {
      try {
        const rows = await this.prisma.interviewSession.findMany({
          where: { clientIdHash },
          orderBy: { createdAt: 'desc' },
          take: 50,
        });
        this.recordPrismaSuccess('listByClient');
        const summaries = rows.map((row) =>
          toSummary(row.stateJson as unknown as InterviewSessionState),
        );
        return normalizedFilter
          ? summaries.filter((item) =>
              `${item.owner}/${item.repo}`.toLowerCase().includes(normalizedFilter),
            )
          : summaries;
      } catch (error) {
        this.handlePrismaError('listByClient', error);
      }
    }

    const now = this.now();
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
