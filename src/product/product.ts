import type { ClicksContext } from '@clickscloud/integration-sdk';

/** Throw from {@link Product.changePlan} to refuse a plan change; Clicks gets a 422 and nothing is applied. */
export class RefusedChangeError extends Error {
  override readonly name = 'RefusedChangeError';
}

/** Throw from {@link Product.createTenant} to refuse a request; the merchant sees the message (400). */
export class RefusedRequestError extends Error {
  override readonly name = 'RefusedRequestError';
}

/** What a new tenant is created from. */
export interface TenantInput {
  /** The Clicks instance id. */
  instanceId: string;
  /** Plan name from the catalogue. */
  plan: string;
  /** Validated provision parameters. */
  parameters: Record<string, unknown>;
  /** The merchant's organization, market and branding. */
  context: ClicksContext;
  /** Link this existing tenant instead of creating one (migrations). */
  adoptExternalId?: string | undefined;
}

/** The member a launch is for. */
export interface LaunchMember {
  /** Clicks user id. */
  sub: string;
  /** Email address. */
  email: string;
  /** Whether the member may manage the integration's settings. */
  admin: boolean;
  /** Deep link inside your app, when Clicks sent one. */
  path?: string | null | undefined;
}

/**
 * Your product. Everything else in the template is the Clicks contract; implement this class
 * against your own tenants and API and provide it in {@link ProductModule}. Every method must be safe to repeat.
 */
export abstract class Product {
  /**
   * Creates a tenant, or links `adoptExternalId` when given.
   * @param input - Instance, plan, parameters and context.
   * @returns Your id for the tenant.
   * @throws {@link RefusedRequestError} to refuse the request.
   */
  abstract createTenant(input: TenantInput): Promise<{ externalId: string }>;

  /**
   * Moves a tenant to another plan.
   * @param externalId - Your tenant id.
   * @param plan - Plan name from the catalogue.
   * @throws {@link RefusedChangeError} to refuse the change.
   */
  abstract changePlan(externalId: string, plan: string): Promise<void>;

  /**
   * Blocks or allows access while a trial ended or the organization is unpaid. Never delete data.
   * @param externalId - Your tenant id.
   * @param suspended - Whether to block access.
   * @param reason - Why Clicks suspended it.
   */
  abstract setSuspended(externalId: string, suspended: boolean, reason?: string): Promise<void>;

  /**
   * Deletes a tenant. Deleting a missing tenant is not an error.
   * @param externalId - Your tenant id.
   */
  abstract deleteTenant(externalId: string): Promise<void>;

  /**
   * Issues credentials for an app.
   * @param externalId - Your tenant id.
   * @param app - The app the credentials are for.
   * @param bindingId - The Clicks binding id.
   * @returns The credentials Clicks hands to the app.
   */
  abstract issueCredentials(externalId: string, app: string, bindingId: string): Promise<Record<string, unknown>>;

  /**
   * Revokes credentials.
   * @param externalId - Your tenant id.
   * @param bindingId - The Clicks binding id.
   */
  abstract revokeCredentials(externalId: string, bindingId: string): Promise<void>;

  /**
   * Running totals for the current UTC month.
   * @param externalId - Your tenant id.
   * @returns One decimal string per meter key.
   */
  abstract usage(externalId: string): Promise<Record<string, string>>;

  /**
   * Where to send a signed-in member: your app's own sign-in handoff.
   * @param externalId - Your tenant id.
   * @param member - Who is signing in.
   * @returns An absolute https URL.
   */
  abstract launchUrl(externalId: string, member: LaunchMember): Promise<string>;
}
