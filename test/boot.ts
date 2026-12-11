import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { testKeys } from '@clickscloud/integration-sdk/testing';
import { vi } from 'vitest';

/** A running integration for tests. */
export interface BootedIntegration {
  /** The Nest app. */
  app: INestApplication;
  /** Its origin, e.g. `http://127.0.0.1:41234`. */
  baseUrl: string;
}

/**
 * A free local port.
 * @returns The port.
 */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => {
        resolve(typeof address === 'object' && address ? address.port : 0);
      });
    });
  });
}

/**
 * Boots the whole AppModule against a Clicks API URL, with the public sample integration key.
 * @param clicksApiUrl - The fake Clicks origin.
 * @param databaseUrl - Postgres URL; memory when absent.
 * @returns The app and its origin.
 */
export async function bootIntegration(clicksApiUrl: string, databaseUrl?: string): Promise<BootedIntegration> {
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  Object.assign(process.env, {
    PORT: String(port),
    PUBLIC_URL: baseUrl,
    APP_URL: baseUrl,
    CLICKS_ENVIRONMENT: 'dev',
    CLICKS_API_URL: clicksApiUrl,
    APP_KEY_ID: testKeys.integration.keyId,
    APP_SIGNING_KEY: testKeys.integration.privateKeyPem,
    DATA_KEY: randomBytes(32).toString('base64'),
    ALLOW_INSECURE: 'true',
    USAGE_PUSH_INTERVAL_MINUTES: '0',
    LOG_LEVEL: 'silent',
  });
  if (databaseUrl) process.env.DATABASE_URL = databaseUrl;
  else delete process.env.DATABASE_URL;
  vi.resetModules();
  const appModule: typeof import('../src/app.module.js') = await import('../src/app.module.js');
  const moduleRef = await Test.createTestingModule({ imports: [appModule.AppModule] }).compile();
  const app = moduleRef.createNestApplication({ rawBody: true, logger: false });
  app.enableShutdownHooks();
  await app.listen(port, '127.0.0.1');
  return { app, baseUrl };
}
