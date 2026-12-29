import 'reflect-metadata';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common/global-exception.filter';
import { validateEnv } from './config/env';

function loadLocalEnv(): void {
  const candidates = [
    path.resolve(__dirname, '../../../.env'),
    path.resolve(process.cwd(), '.env'),
  ];
  for (const envPath of candidates) {
    try {
      process.loadEnvFile(envPath);
      return;
    } catch {
      // Ignore missing .env file
    }
  }
}

async function bootstrap(): Promise<void> {
  loadLocalEnv();
  const env = validateEnv(process.env);
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.enableShutdownHooks();

  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
    next();
  });
  app.useBodyParser('json', { limit: '64kb' });

  app.useGlobalFilters(new GlobalExceptionFilter());
  app.setGlobalPrefix('api');

  const allowedOrigins = env.CORS_ORIGINS
    ? env.CORS_ORIGINS.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  app.enableCors({
    origin: env.NODE_ENV === 'production' ? (allowedOrigins ?? false) : true,
    allowedHeaders: [
      'Content-Type',
      'x-codegrill-client-id',
      'x-github-token',
      'x-request-id',
      'Authorization',
    ],
  });

  await app.listen(env.API_PORT);
  console.log(`[codegrill-api] listening on http://localhost:${env.API_PORT}/api/health`);
}

void bootstrap();
