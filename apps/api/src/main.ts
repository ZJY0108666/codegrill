import 'reflect-metadata';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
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
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableCors({
    origin: env.NODE_ENV === 'production' ? false : true,
  });
  await app.listen(env.API_PORT);
  console.log(`[codegrill-api] listening on http://localhost:${env.API_PORT}/api/health`);
}

void bootstrap();
