import { randomBytes, randomUUID } from 'crypto';
import type { ClicksContext } from '@clickscloud/integration-sdk';

/** Throw from `changePlan` to refuse a change; Clicks gets a 422 and nothing is applied. */
export class RefusedChange extends Error {}

/** Throw from `createTenant` to refuse a request; the merchant sees the message (400). */
export class RefusedRequest extends Error {}

export interface TenantInput {
  instanceId: string;
  plan: string;
  parameters: Record<string, unknown>;
  context: ClicksContext;
}

/**
 * Your product. The rest of the template is the Clicks contract and does not
 * change; implement this interface against your own tenants and API.
 * Every method must be safe to repeat.
 */
export interface Product {
  /** Creates a tenant. With `adoptExternalId`, link the existing tenant instead. */
  createTenant(input: TenantInput & { adoptExternalId?: string }): Promise<{ externalId: string }>;
  changePlan(externalId: string, plan: string): Promise<void>;
  /** Block or allow access while a trial ended or the organization is unpaid. Never delete data. */
  setSuspended(externalId: string, suspended: boolean, reason?: string): Promise<void>;
  /** Idempotent: deleting a missing tenant is not an error. */
  deleteTenant(externalId: string): Promise<void>;
  issueCredentials(externalId: string, app: string, bindingId: string): Promise<Record<string, unknown>>;
  revokeCredentials(externalId: string, bindingId: string): Promise<void>;
  /** Running totals for the current UTC month, one value per meter key. */
  usage(externalId: string): Promise<Record<string, string>>;
  /** Where to send a signed-in member: your integration's own sign-in handoff URL. */
  launchUrl(externalId: string, member: { sub: string; email: string; admin: boolean; path?: string | null }): Promise<string>;
}

interface DemoTenant {
  plan: string;
  suspended: boolean;
  reviews: number;
  credentials: Set<string>;
}

/** A stand-in that keeps tenants in memory so the template runs and passes conformance. Replace it. */
export class DemoProduct implements Product {
  private readonly tenants = new Map<string, DemoTenant>();

  constructor(private readonly appUrl: string) {}

  createTenant(input: TenantInput & { adoptExternalId?: string }): Promise<{ externalId: string }> {
    const externalId = input.adoptExternalId ?? `tenant_${randomUUID().slice(0, 8)}`;
    if (!this.tenants.has(externalId))
      this.tenants.set(externalId, { plan: input.plan, suspended: false, reviews: 0, credentials: new Set() });
    return Promise.resolve({ externalId });
  }

  changePlan(externalId: string, plan: string): Promise<void> {
    this.tenant(externalId).plan = plan;
    return Promise.resolve();
  }

  setSuspended(externalId: string, suspended: boolean): Promise<void> {
    this.tenant(externalId).suspended = suspended;
    return Promise.resolve();
  }

  deleteTenant(externalId: string): Promise<void> {
    this.tenants.delete(externalId);
    return Promise.resolve();
  }

  issueCredentials(externalId: string, app: string, bindingId: string): Promise<Record<string, unknown>> {
    this.tenant(externalId).credentials.add(bindingId);
    return Promise.resolve({ app, tenant_id: externalId, api_key: randomBytes(24).toString('base64url') });
  }

  revokeCredentials(externalId: string, bindingId: string): Promise<void> {
    this.tenants.get(externalId)?.credentials.delete(bindingId);
    return Promise.resolve();
  }

  usage(externalId: string): Promise<Record<string, string>> {
    return Promise.resolve({ reviews: String(this.tenants.get(externalId)?.reviews ?? 0) });
  }

  launchUrl(externalId: string, member: { sub: string; path?: string | null }): Promise<string> {
    const url = new URL(`${this.appUrl}/welcome`);
    url.searchParams.set('tenant', externalId);
    if (member.path?.startsWith('/') && !member.path.startsWith('//')) url.searchParams.set('next', member.path);
    return Promise.resolve(url.toString());
  }

  private tenant(externalId: string): DemoTenant {
    const t = this.tenants.get(externalId);
    if (!t) throw new Error('unknown tenant');
    return t;
  }
}
