import type { ClicksContext, NonceStore } from '@clickscloud/integration-sdk';

export type InstanceStatus = 'provisioning' | 'active' | 'failed' | 'deprovisioned';
export type ClicksState = 'active' | 'suspended';

export interface InstanceRecord {
  instanceId: string;
  serviceId: string;
  planId: string;
  parameters: Record<string, unknown>;
  context: ClicksContext;
  maintenanceVersion: string | null;
  /** Your product's id for the tenant. */
  externalId: string | null;
  /** Linked through `context.adopt_external_id`: nothing was created here. */
  adopted: boolean;
  status: InstanceStatus;
  clicksState: ClicksState;
  suspendReason: string | null;
  /** Fingerprint of the provision request; an identical repeat answers 200. */
  provisionHash: string;
  createdAt: Date;
  updatedAt: Date;
  deprovisionedAt: Date | null;
}

export interface BindingRecord {
  instanceId: string;
  bindingId: string;
  /** Fingerprint of the bind request; a repeat with another body is a 409. */
  requestHash: string;
  /** Credentials, sealed with DATA_KEY. */
  sealedCredentials: string;
  predecessorBindingId: string | null;
  createdAt: Date;
  deletedAt: Date | null;
}

/**
 * The integration's state. Postgres in production, memory for local runs and tests.
 * Nonces and launch `jti`s share {@link NonceStore}.
 */
export interface Store extends NonceStore {
  ping(): Promise<void>;
  getInstance(instanceId: string): Promise<InstanceRecord | null>;
  /** False when the instance id already exists (nothing written). */
  insertInstance(record: InstanceRecord): Promise<boolean>;
  saveInstance(record: InstanceRecord): Promise<void>;
  /** Live instances, and those deprovisioned at or after `since` (usage is still accepted). */
  listUsageInstances(since: Date): Promise<InstanceRecord[]>;
  getBinding(instanceId: string, bindingId: string): Promise<BindingRecord | null>;
  saveBinding(binding: BindingRecord): Promise<void>;
  /** Marks every live binding of the instance deleted. */
  deleteBindings(instanceId: string, at: Date): Promise<void>;
  close(): Promise<void>;
}
