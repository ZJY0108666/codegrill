import { Injectable } from '@nestjs/common';
import { validateEnv } from '../../config/env';

export interface TelemetrySnapshot {
  startedAt: string;
  uptimeSeconds: number;
  sessionsCreated: number;
  sessionsCompleted: number;
  totalTokensUsed: number;
  dailyDateKey: string;
  dailyTokensUsed: number;
  dailyTokenBudgetAlert: number;
  costAlertTriggered: boolean;
  evidenceRetries: number;
  evidenceFallbacks: number;
  rateLimitBlocked: number;
}

function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

@Injectable()
export class TelemetryService {
  private readonly startedAtMs = Date.now();
  private readonly startedAt = new Date(this.startedAtMs).toISOString();
  private readonly dailyTokenBudgetAlert: number;
  private dailyDateKey = getUtcDateKey();
  private sessionsCreated = 0;
  private sessionsCompleted = 0;
  private totalTokensUsed = 0;
  private dailyTokensUsed = 0;
  private costAlertTriggered = false;
  private evidenceRetries = 0;
  private evidenceFallbacks = 0;
  private rateLimitBlocked = 0;

  constructor() {
    const env = validateEnv(process.env);
    this.dailyTokenBudgetAlert = env.DAILY_TOKEN_BUDGET_ALERT;
  }

  static createForTesting(dailyTokenBudgetAlert: number): TelemetryService {
    const instance = Object.create(TelemetryService.prototype) as Record<string, unknown>;
    const now = Date.now();
    instance.startedAtMs = now;
    instance.startedAt = new Date(now).toISOString();
    instance.dailyTokenBudgetAlert = dailyTokenBudgetAlert;
    instance.dailyDateKey = getUtcDateKey();
    instance.sessionsCreated = 0;
    instance.sessionsCompleted = 0;
    instance.totalTokensUsed = 0;
    instance.dailyTokensUsed = 0;
    instance.costAlertTriggered = false;
    instance.evidenceRetries = 0;
    instance.evidenceFallbacks = 0;
    instance.rateLimitBlocked = 0;
    return instance as unknown as TelemetryService;
  }

  private rollDateIfNeeded(): void {
    const today = getUtcDateKey();
    if (today !== this.dailyDateKey) {
      this.dailyDateKey = today;
      this.dailyTokensUsed = 0;
      this.costAlertTriggered = false;
    }
  }

  recordSessionCreated(): void {
    this.sessionsCreated += 1;
  }

  recordSessionCompleted(): void {
    this.sessionsCompleted += 1;
  }

  addTokens(tokens: number): boolean {
    if (tokens <= 0) return false;
    this.rollDateIfNeeded();
    this.totalTokensUsed += tokens;
    this.dailyTokensUsed += tokens;

    if (!this.costAlertTriggered && this.dailyTokensUsed >= this.dailyTokenBudgetAlert) {
      this.costAlertTriggered = true;
      console.warn(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'warn',
          event: 'COST_ALERT',
          date: this.dailyDateKey,
          dailyTokensUsed: this.dailyTokensUsed,
          threshold: this.dailyTokenBudgetAlert,
        }),
      );
      return true;
    }
    return false;
  }

  recordEvidenceRetry(): void {
    this.evidenceRetries += 1;
  }

  recordEvidenceFallback(): void {
    this.evidenceFallbacks += 1;
  }

  recordRateLimitBlocked(): void {
    this.rateLimitBlocked += 1;
  }

  getSnapshot(): TelemetrySnapshot {
    this.rollDateIfNeeded();
    return {
      startedAt: this.startedAt,
      uptimeSeconds: Math.max(0, Math.floor((Date.now() - this.startedAtMs) / 1000)),
      sessionsCreated: this.sessionsCreated,
      sessionsCompleted: this.sessionsCompleted,
      totalTokensUsed: this.totalTokensUsed,
      dailyDateKey: this.dailyDateKey,
      dailyTokensUsed: this.dailyTokensUsed,
      dailyTokenBudgetAlert: this.dailyTokenBudgetAlert,
      costAlertTriggered: this.costAlertTriggered,
      evidenceRetries: this.evidenceRetries,
      evidenceFallbacks: this.evidenceFallbacks,
      rateLimitBlocked: this.rateLimitBlocked,
    };
  }
}
