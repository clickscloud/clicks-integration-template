import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFakeClicks, type FakeClicks, runConformance } from '@clickscloud/integration-test-kit';
import { bootIntegration, type BootedIntegration } from './boot';

async function conformance(databaseUrl?: string) {
  const fake: FakeClicks = await createFakeClicks();
  const integration: BootedIntegration = await bootIntegration(fake.baseUrl, databaseUrl);
  try {
    return await runConformance({
      baseUrl: integration.baseUrl,
      environment: 'dev',
      keys: fake.signingKeys,
      issuer: fake.issuer,
      audience: 'example-app',
      ownerEmail: 'owner@example.com',
      fakeClicks: fake,
      usageTrigger: '/clicks/usage/push',
    });
  } finally {
    await integration.app.close();
    await fake.close();
  }
}

describe('conformance against the fake Clicks', () => {
  it('passes with the memory store', async () => {
    const results = await conformance();
    expect(results.filter((result) => !result.ok)).toEqual([]);
    expect(results.filter((result) => result.skipped)).toEqual([]);
  });

  const databaseUrl = process.env.TEST_DATABASE_URL;
  it.skipIf(!databaseUrl)('passes with the Postgres store', async () => {
    const results = await conformance(databaseUrl);
    expect(results.filter((result) => !result.ok)).toEqual([]);
  });
});

describe('boot', () => {
  let integration: BootedIntegration;
  let fake: FakeClicks;

  beforeAll(async () => {
    fake = await createFakeClicks();
    integration = await bootIntegration(fake.baseUrl);
  });

  afterAll(async () => {
    await integration.app.close();
    await fake.close();
  });

  it('answers health', async () => {
    const response = await fetch(`${integration.baseUrl}/health`);
    expect([response.status, await response.json()]).toMatchObject([200, { status: 'ok' }]);
  });
});
