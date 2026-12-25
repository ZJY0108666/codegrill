import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { validateEnv } from './config/env';

async function bootstrap(): Promise<void> {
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
