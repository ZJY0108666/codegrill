import { Controller, Get } from '@nestjs/common';

export interface HealthCheckResponse {
  status: 'ok';
  service: 'codegrill-api';
  phase: 'phase-0';
  timestamp: string;
}

@Controller('health')
export class HealthController {
  @Get()
  check(): HealthCheckResponse {
    return {
      status: 'ok',
      service: 'codegrill-api',
      phase: 'phase-0',
      timestamp: new Date().toISOString(),
    };
  }
}
