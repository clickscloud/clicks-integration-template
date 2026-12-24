import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { AppConfig } from './config';

/**
 * Starts the integration. `rawBody` keeps the exact bytes Clicks signed; shutdown hooks close
 * the server, the schedule and the database pool on SIGTERM.
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { rawBody: true, bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  await app.listen(app.get(AppConfig).port);
}

bootstrap().catch((error: unknown) => {
  process.stderr.write(
    `${JSON.stringify({ level: 'fatal', msg: error instanceof Error ? error.message : 'boot failed' })}\n`,
  );
  // eslint-disable-next-line n/no-process-exit -- boot failed; open handles must not keep the process up
  process.exit(1);
});
