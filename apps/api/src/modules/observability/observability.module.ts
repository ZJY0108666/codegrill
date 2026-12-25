import { Global, Module } from '@nestjs/common';
import { RequestLoggingInterceptor } from './request-logging.interceptor';
import { TelemetryService } from './telemetry.service';

@Global()
@Module({
  providers: [TelemetryService, RequestLoggingInterceptor],
  exports: [TelemetryService, RequestLoggingInterceptor],
})
export class ObservabilityModule {}
