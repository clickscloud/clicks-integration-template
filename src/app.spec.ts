import { randomBytes } from 'crypto';
import { createServer as createNetServer, type AddressInfo } from 'net';
import { runConformance, FakeClicks, fakeClicksSigningKeys } from '@clickscloud/integration-test-kit';
import { SAMPLE_INTEGRATION_KEY } from '@clickscloud/integration-sdk/testing';
import { createApp, type App } from './app';
import { loadConfig } from './config';
import { DemoProduct } from './product';
import { MemoryStore } from './store/memory-store';
import type { Store } from './store/store';
import { PgStore } from './store/pg-store';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createNetServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as AddressInfo;
      srv.close(() => resolve(port));
    });
  });
}

async function conformanceRun(makeStore: () => Promise<Store>) {
  const fake = new FakeClicks();
  await fake.start();
  const store = await makeStore();
  let app: App | null = null;
  try {
    const port = await freePort();
    const config = loadConfig({
      PORT: String(port),
      PUBLIC_URL: `http://127.0.0.1:${port}`,
      APP_URL: `http://127.0.0.1:${port}`,
      CLICKS_ENVIRONMENT: 'dev',
      CLICKS_API_URL: fake.baseUrl,
      APP_KEY_ID: SAMPLE_INTEGRATION_KEY.kid,
      APP_SIGNING_KEY: SAMPLE_INTEGRATION_KEY.privateKeyPem,
      DATA_KEY: randomBytes(32).toString('base64'),
      ALLOW_INSECURE: 'true',
      USAGE_PUSH_INTERVAL_MINUTES: '0',
    });
    app = createApp(config, store, new DemoProduct(config.appUrl));
    await new Promise<void>((r) => app!.server.listen(port, '127.0.0.1', r));
    return await runConformance({
      baseUrl: config.publicUrl,
      environment: 'dev',
      keys: fakeClicksSigningKeys(),
      issuer: fake.issuer,
      audience: config.slug,
      ownerEmail: 'owner@example.com',
      fakeClicks: fake,
      usageTrigger: '/clicks/usage/push',
    });
  } finally {
    app?.stop();
    app?.server.closeAllConnections();
    await new Promise<void>((r) => (app ? app.server.close(() => r()) : r()));
    await store.close();
    await fake.stop();
  }
}

describe('conformance against the fake Clicks', () => {
  it('passes with the memory store', async () => {
    const results = await conformanceRun(async () => new MemoryStore());
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.filter((r) => r.skipped)).toEqual([]);
  }, 60_000);

  const pg = process.env.TEST_DATABASE_URL;
  (pg ? it : it.skip)('passes with the Postgres store', async () => {
    const results = await conformanceRun(() => PgStore.connect(pg!));
    expect(results.filter((r) => !r.ok)).toEqual([]);
  }, 60_000);
});
