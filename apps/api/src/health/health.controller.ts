import { Controller, Get } from '@nestjs/common';
import { validateEnv } from '../config/env';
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
  telemetry: TelemetrySnapshot;
}

export interface ReadinessResponse {
  ready: true;
  service: 'codegrill-api';
  timestamp: string;
}

@Controller('health')
export class HealthController {
  constructor(private readonly telemetry: TelemetryService) {}

  @Get()
  check(): HealthCheckResponse {
    const env = validateEnv(process.env);
    const snapshot = this.telemetry.getSnapshot();
    return {
      status: 'ok',
      service: 'codegrill-api',
      version: '1.0.0',
      llmMode: env.LLM_API_KEY?.trim() ? 'live' : 'mock',
      uptimeSeconds: snapshot.uptimeSeconds,
      timestamp: new Date().toISOString(),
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
