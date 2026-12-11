import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mintTestLaunchToken, signTestRequest } from '@clickscloud/integration-sdk/testing';
import { createFakeClicks, type FakeClicks } from '@clickscloud/integration-test-kit';
import { PLAN_IDS, SERVICE_ID } from '../src/catalog/catalog';
import { bootIntegration, type BootedIntegration } from './boot';

const context = {
  platform: 'clicks',
  organization_id: 'org-e2e',
  organization_crn: 'crn:clicks:console:np:org-e2e:org/org-e2e',
  organization_name: 'E2E',
  market: 'np',
  currency: 'NPR',
  locale: 'en',
  instance_name: 'Reviews',
  branding: { brand_name: 'Clicks', console_url: 'https://console.clickscloud.io' },
};

describe('launch and usage, end to end', () => {
  let fake: FakeClicks;
  let integration: BootedIntegration;
  const instanceId = randomUUID();

  const clicksKey = () => {
    const [key] = fake.signingKeys;
    if (!key) throw new Error('the fake Clicks has no signing key');
    return key;
  };
  const osb = (path: string, method: string, json?: unknown) =>
    fetch(signTestRequest({ url: `${integration.baseUrl}${path}`, method, json, key: clicksKey() }));
  const launch = (token: string) =>
    fetch(`${integration.baseUrl}/clicks/launch`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ launch_token: token }),
      redirect: 'manual',
    });
  const token = () =>
    mintTestLaunchToken({
      issuer: fake.issuer,
      key: clicksKey(),
      subject: {
        instance_id: instanceId,
        organization_id: 'org-e2e',
        aud: 'example-app',
        permissions: ['access', 'admin'],
      },
    }).token;

  beforeAll(async () => {
    fake = await createFakeClicks();
    integration = await bootIntegration(fake.baseUrl);
    const provision = await osb(`/v2/service_instances/${instanceId}`, 'PUT', {
      service_id: SERVICE_ID,
      plan_id: PLAN_IDS.starter,
      context,
      parameters: { workspace_name: 'E2E' },
    });
    expect(provision.status).toBe(201);
  });

  afterAll(async () => {
    await integration.app.close();
    await fake.close();
  });

  it('signs a member in once, then refuses the same token', async () => {
    const value = token();
    const first = await launch(value);
    expect(first.status).toBe(303);
    expect(first.headers.get('location')).toContain('/welcome?tenant=');
    expect(first.headers.get('x-frame-options')).toBe('DENY');
    expect((await launch(value)).status).toBe(401);
  });

  it('lands a launched member on the demo page', async () => {
    const value = token();
    const location = (await launch(value)).headers.get('location') ?? '';
    expect(location).not.toContain(value);
    const landed = await fetch(location);
    expect(landed.status).toBe(200);
    const html = await landed.text();
    expect(html).toContain('Launch successful');
    expect(html).toContain('src/product/demo-product.ts');
    expect(html).not.toContain(value);
  });

  it('escapes the tenant on the demo page', async () => {
    const response = await fetch(`${integration.baseUrl}/welcome?tenant=${encodeURIComponent('<script>x</script>')}`);
    const html = await response.text();
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('shows the paused page while suspended', async () => {
    expect(
      (await osb(`/v2/service_instances/${instanceId}/clicks_state`, 'PUT', { state: 'suspended', reason: 'unpaid' }))
        .status,
    ).toBe(200);
    const paused = await launch(token());
    expect(paused.status).toBe(403);
    expect(await paused.text()).toContain('paused');
    expect((await osb(`/v2/service_instances/${instanceId}/clicks_state`, 'PUT', { state: 'active' })).status).toBe(
      200,
    );
  });

  it('pushes usage on a signed trigger and refuses an unsigned one', async () => {
    const pushed = await osb('/clicks/usage/push', 'POST', {});
    expect(pushed.status).toBe(200);
    const summary = (await pushed.json()) as { sent: number; accepted: number; rejected: number; failed: number };
    expect(summary.sent).toBeGreaterThan(0);
    expect(summary).toMatchObject({ accepted: summary.sent, rejected: 0, failed: 0 });
    expect(fake.usageFor(instanceId)[0]?.report.meter).toBe('reviews');
    expect((await fetch(`${integration.baseUrl}/clicks/usage/push`, { method: 'POST' })).status).toBe(401);
  });
});
