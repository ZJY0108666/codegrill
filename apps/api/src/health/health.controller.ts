import { Controller, Get, Optional } from '@nestjs/common';
import { validateEnv } from '../config/env';
import {
  SessionStoreService,
  type SessionStoreStorageStatus,
} from '../modules/interview/session-store.service';
import {
  TelemetryService,
  type TelemetrySnapshot,
} from '../modules/observability/telemetry.service';

export interface HealthCheckResponse {
  status: 'ok';
  service: 'codegrill-api';
  version: '1.0.0';
  llmMode: 'live' | 'mock';
  uptimeSeconds: number;
  timestamp: string;
  storage: SessionStoreStorageStatus;
  telemetry: TelemetrySnapshot;
}

export interface ReadinessResponse {
  ready: true;
  service: 'codegrill-api';
  timestamp: string;
}

@Controller('health')
export class HealthController {
  constructor(
    private readonly telemetry: TelemetryService,
    @Optional() private readonly sessionStore?: SessionStoreService,
  ) {}

  @Get()
  check(): HealthCheckResponse {
    const env = validateEnv(process.env);
    const snapshot = this.telemetry.getSnapshot();
    const storage: SessionStoreStorageStatus = this.sessionStore?.getStorageStatus() ?? {
      mode: 'memory_only',
      healthy: true,
      persistent: false,
      consecutiveFailures: 0,
      retryAt: null,
    };
    return {
      status: 'ok',
      service: 'codegrill-api',
      version: '1.0.0',
      llmMode: env.LLM_API_KEY?.trim() ? 'live' : 'mock',
      uptimeSeconds: snapshot.uptimeSeconds,
      timestamp: new Date().toISOString(),
      storage,
      telemetry: snapshot,
    };
  }

  @Get('ready')
  ready(): ReadinessResponse {
    return {
      ready: true,
      service: 'codegrill-api',
      timestamp: new Date().toISOString(),
    };
  }
}
