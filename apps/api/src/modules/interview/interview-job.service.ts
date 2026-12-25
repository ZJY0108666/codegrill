import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ErrorCode, type SseJobEvent } from '@codegrill/shared';
import { RepoAnalyzerError } from '../repo-analyzer/repo-analyzer.errors';
import { InterviewService } from './interview.service';

interface JobRecord {
  id: string;
  events: SseJobEvent[];
  subscribers: Set<(evt: SseJobEvent) => void>;
  done: boolean;
  expiresAt: number;
}

const JOB_TTL_MS = 10 * 60_000; // 10 minutes
const MAX_JOBS = 100;

@Injectable()
export class InterviewJobService {
  private readonly jobs = new Map<string, JobRecord>();

  constructor(private readonly interviewService: InterviewService) {}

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
    for (const listener of job.subscribers) {
      listener(event);
    }
    if (event.type === 'job_completed' || event.type === 'job_error') {
      job.done = true;
      job.subscribers.clear();
    }
  }

  startJob(rawInput: unknown, clientIdHash: string | null): { jobId: string } {
    this.prune();
    const jobId = crypto.randomUUID();
    const job: JobRecord = {
      id: jobId,
      events: [],
      subscribers: new Set(),
      done: false,
      expiresAt: Date.now() + JOB_TTL_MS,
    };
    this.jobs.set(jobId, job);

    // Run asynchronously so client immediately receives jobId and subscribes to SSE
    setImmediate(() => {
      void this.runJob(job, rawInput, clientIdHash);
    });

    return { jobId };
  }

  private async runJob(
    job: JobRecord,
    rawInput: unknown,
    clientIdHash: string | null,
  ): Promise<void> {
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
          message: error.message,
        });
      } else {
        this.emit(job, {
          type: 'job_error',
          code: ErrorCode.INTERNAL_ERROR,
          message: error instanceof Error ? error.message : '创建模拟面试任务失败。',
        });
      }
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
