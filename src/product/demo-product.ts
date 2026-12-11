import { randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../config/app-config';
import { type LaunchMember, Product, type TenantInput } from './product';

interface DemoTenant {
  plan: string;
  suspended: boolean;
  reviews: number;
  credentials: Set<string>;
}

/** A stand-in that keeps tenants in memory so the template runs and passes conformance. Replace it. */
@Injectable()
export class DemoProduct extends Product {
  private readonly tenants = new Map<string, DemoTenant>();

  private readonly appUrl: string;

  /**
   * @param config - Reads `appUrl` for launch redirects.
   */
  constructor(config: AppConfig) {
    super();
    this.appUrl = config.appUrl;
  }

  /** @inheritDoc */
  createTenant(input: TenantInput): Promise<{ externalId: string }> {
    const externalId = input.adoptExternalId ?? `tenant_${randomUUID().slice(0, 8)}`;
    if (!this.tenants.has(externalId))
      this.tenants.set(externalId, { plan: input.plan, suspended: false, reviews: 0, credentials: new Set() });
    return Promise.resolve({ externalId });
  }

  /** @inheritDoc */
  changePlan(externalId: string, plan: string): Promise<void> {
    this.tenant(externalId).plan = plan;
    return Promise.resolve();
  }

  /** @inheritDoc */
  setSuspended(externalId: string, suspended: boolean): Promise<void> {
    this.tenant(externalId).suspended = suspended;
    return Promise.resolve();
  }

  /** @inheritDoc */
  deleteTenant(externalId: string): Promise<void> {
    this.tenants.delete(externalId);
    return Promise.resolve();
  }

  /** @inheritDoc */
  issueCredentials(externalId: string, app: string, bindingId: string): Promise<Record<string, unknown>> {
    this.tenant(externalId).credentials.add(bindingId);
    return Promise.resolve({ app, tenant_id: externalId, api_key: randomBytes(24).toString('base64url') });
  }

  /** @inheritDoc */
  revokeCredentials(externalId: string, bindingId: string): Promise<void> {
    this.tenants.get(externalId)?.credentials.delete(bindingId);
    return Promise.resolve();
  }

  /** @inheritDoc */
  usage(externalId: string): Promise<Record<string, string>> {
    return Promise.resolve({ reviews: String(this.tenants.get(externalId)?.reviews ?? 0) });
  }

  /** @inheritDoc */
  launchUrl(externalId: string, member: LaunchMember): Promise<string> {
    const url = new URL(`${this.appUrl}/welcome`);
    url.searchParams.set('tenant', externalId);
    if (member.path?.startsWith('/') && !member.path.startsWith('//')) url.searchParams.set('next', member.path);
    return Promise.resolve(url.toString());
  }

  private tenant(externalId: string): DemoTenant {
    const tenant = this.tenants.get(externalId);
    if (!tenant) throw new Error('unknown tenant');
    return tenant;
  }
}
