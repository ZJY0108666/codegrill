import crypto from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import {
  ErrorCode,
  type InterviewJobSnapshot,
  type SseJobEvent,
} from '@codegrill/shared';
import { redactSecrets } from '../../common/secret-redactor';
import { RepoAnalyzerError } from '../repo-analyzer/repo-analyzer.errors';
import { RepoCacheService } from '../repo-analyzer/repo-cache.service';
import { InterviewService } from './interview.service';

interface JobRecord {
  id: string;
  events: SseJobEvent[];
  subscribers: Set<(evt: SseJobEvent) => void>;
  snapshot: InterviewJobSnapshot;
  done: boolean;
  expiresAt: number;
}

const JOB_TTL_MS = 15 * 60_000; // 15 minutes
const JOB_CACHE_TTL_SECONDS = 15 * 60;
const MAX_JOBS = 100;

export function jobCacheKey(jobId: string): string {
  return `codegrill:job:${jobId}`;
}

@Injectable()
export class InterviewJobService {
  private readonly jobs = new Map<string, JobRecord>();

  constructor(
    private readonly interviewService: InterviewService,
    @Optional() private readonly cache?: RepoCacheService,
  ) {}

  private persistSnapshot(snapshot: InterviewJobSnapshot): void {
    if (!this.cache) return;
    void this.cache
      .set(jobCacheKey(snapshot.jobId), snapshot, JOB_CACHE_TTL_SECONDS)
      .catch(() => undefined);
  }

  private prune(): void {
    const now = Date.now();
    for (const [id, job] of this.jobs.entries()) {
      if (now > job.expiresAt) {
        this.jobs.delete(id);
      }
    }
    while (this.jobs.size >= MAX_JOBS) {
      const oldest = this.jobs.keys().next().value;
      if (!oldest) break;
      this.jobs.delete(oldest);
    }
  }

  private emit(job: JobRecord, event: SseJobEvent): void {
    job.events.push(event);
    const nowIso = new Date().toISOString();

    if (event.type === 'job_stage') {
      const entry = {
        stage: event.stage,
        message: event.message,
        elapsedMs: event.elapsedMs,
        ...(event.stats ? { stats: event.stats } : {}),
      };
      const existingIdx = job.snapshot.stages.findIndex((item) => item.stage === event.stage);
      if (existingIdx !== -1) {
        job.snapshot.stages[existingIdx] = entry;
      } else {
        job.snapshot.stages.push(entry);
      }
      job.snapshot.updatedAt = nowIso;
    } else if (event.type === 'job_completed') {
      job.snapshot.status = 'completed';
      job.snapshot.sessionId = event.sessionId;
      job.snapshot.updatedAt = nowIso;
    } else if (event.type === 'job_error') {
      job.snapshot.status = 'failed';
      job.snapshot.error = {
        code: event.code,
        message: event.message,
        ...(event.details ? { details: event.details } : {}),
      };
      job.snapshot.updatedAt = nowIso;
    }

    this.persistSnapshot({
      ...job.snapshot,
      stages: [...job.snapshot.stages],
    });

    for (const listener of job.subscribers) {
      listener(event);
    }
    if (event.type === 'job_completed' || event.type === 'job_error') {
      job.done = true;
      job.subscribers.clear();
    }
  }

  startJob(
    rawInput: unknown,
    clientIdHash: string | null,
    githubToken?: string,
  ): { jobId: string } {
    this.prune();
    const jobId = crypto.randomUUID();
    const snapshot: InterviewJobSnapshot = {
      jobId,
      status: 'running',
      stages: [],
      updatedAt: new Date().toISOString(),
    };
    const job: JobRecord = {
      id: jobId,
      events: [],
      subscribers: new Set(),
      snapshot,
      done: false,
      expiresAt: Date.now() + JOB_TTL_MS,
    };
    this.jobs.set(jobId, job);
    this.persistSnapshot(snapshot);

    // Run asynchronously so client immediately receives jobId and subscribes to SSE
    setImmediate(() => {
      void this.runJob(job, rawInput, clientIdHash, githubToken);
    });

    return { jobId };
  }

  async getJobSnapshot(jobId: string): Promise<InterviewJobSnapshot | null> {
    const job = this.jobs.get(jobId);
    if (job && Date.now() <= job.expiresAt) {
      return {
        ...job.snapshot,
        stages: [...job.snapshot.stages],
      };
    }

    if (this.cache) {
      return this.cache.get<InterviewJobSnapshot>(jobCacheKey(jobId));
    }

    return null;
  }

  private async runJob(
    job: JobRecord,
    rawInput: unknown,
    clientIdHash: string | null,
    githubToken?: string,
  ): Promise<void> {
    let ephemeralToken = githubToken;
    try {
      const session = await this.interviewService.createSession(
        rawInput,
        clientIdHash,
        (progress) => {
          this.emit(job, {
            type: 'job_stage',
            stage: progress.stage,
            message: progress.message,
            elapsedMs: progress.elapsedMs,
            ...(progress.stats ? { stats: progress.stats } : {}),
          });
        },
        ephemeralToken,
      );
      this.emit(job, {
        type: 'job_completed',
        sessionId: session.id,
        session,
      });
    } catch (error) {
      if (error instanceof RepoAnalyzerError) {
        this.emit(job, {
          type: 'job_error',
          code: error.code,
          message: redactSecrets(error.message),
          ...(error.details ? { details: error.details } : {}),
        });
      } else {
        this.emit(job, {
          type: 'job_error',
          code: ErrorCode.INTERNAL_ERROR,
          message: redactSecrets(
            error instanceof Error ? error.message : '创建模拟面试任务失败。',
          ),
        });
      }
    } finally {
      ephemeralToken = undefined;
    }
  }

  subscribe(
    jobId: string,
    listener: (evt: SseJobEvent) => void,
    onDone: () => void,
  ): { found: boolean; unsubscribe: () => void } {
    const noop = () => undefined;
    const job = this.jobs.get(jobId);
    if (!job || Date.now() > job.expiresAt) {
      return { found: false, unsubscribe: noop };
    }

    for (const pastEvent of job.events) {
      listener(pastEvent);
    }

    if (job.done) {
      onDone();
      return { found: true, unsubscribe: noop };
    }

    const wrapped = (evt: SseJobEvent) => {
      listener(evt);
      if (evt.type === 'job_completed' || evt.type === 'job_error') {
        onDone();
      }
    };
    job.subscribers.add(wrapped);
    return {
      found: true,
      unsubscribe: () => {
        job.subscribers.delete(wrapped);
      },
    };
  }
}
