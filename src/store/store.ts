import type { ClicksContext, NonceStore } from '@clickscloud/integration-sdk';

/** Lifecycle of an instance. */
type InstanceStatus = 'provisioning' | 'active' | 'failed' | 'deprovisioned';
/** Whether Clicks has suspended the instance. */
type ClicksState = 'active' | 'suspended';

/** One Clicks instance and your tenant. */
export interface InstanceRecord {
  /** Clicks instance id. */
  instanceId: string;
  /** Catalogue service id. */
  serviceId: string;
  /** Current catalogue plan id. */
  planId: string;
  /** Current parameters. */
  parameters: Record<string, unknown>;
  /** Organization context from the provision request. */
  context: ClicksContext;
  /** `maintenance_info.version` the instance runs. */
  maintenanceVersion: string | null;
  /** Your product's id for the tenant. */
  externalId: string | null;
  /** Linked through `context.adopt_external_id`: nothing was created here. */
  adopted: boolean;
  /** Lifecycle status. */
  status: InstanceStatus;
  /** Suspended or active, as Clicks last set it. */
  clicksState: ClicksState;
  /** Why Clicks suspended it. */
  suspendReason: string | null;
  /** Fingerprint of the provision request; an identical repeat answers 200. */
  provisionHash: string;
  /** When it was created. */
  createdAt: Date;
  /** When it last changed. */
  updatedAt: Date;
  /** When it was deprovisioned. */
  deprovisionedAt: Date | null;
}

/** One credentials binding. */
export interface BindingRecord {
  /** Clicks instance id. */
  instanceId: string;
  /** Clicks binding id. */
  bindingId: string;
  /** Fingerprint of the bind request; a repeat with another body is a 409. */
  requestHash: string;
  /** Credentials, sealed with DATA_KEY. */
  sealedCredentials: string;
  /** The binding this one rotates, if any. */
  predecessorBindingId: string | null;
  /** When it was created. */
  createdAt: Date;
  /** When it was unbound. */
  deletedAt: Date | null;
}

/**
 * The integration's state: Postgres in production, memory for local runs and tests. It also
 * remembers request nonces and launch-token ids ({@link NonceStore}). Inject it by this class.
 */
export abstract class Store implements NonceStore {
  /**
   * Checks the store is reachable.
   * @throws When it is not.
   */
  abstract ping(): Promise<void>;

  /**
   * Claims a nonce once.
   * @param namespace - Keeps senders apart.
   * @param value - The nonce or token id.
   * @param ttlSeconds - How long to remember it.
   * @returns `true` when new, `false` when seen before.
   */
  abstract claim(namespace: string, value: string, ttlSeconds: number): Promise<boolean>;

  /**
   * Reads an instance.
   * @param instanceId - Clicks instance id.
   * @returns The record, or `null`.
   */
  abstract getInstance(instanceId: string): Promise<InstanceRecord | null>;

  /**
   * Inserts a new instance.
   * @param record - The record.
   * @returns `false` when the id already exists (nothing written).
   */
  abstract insertInstance(record: InstanceRecord): Promise<boolean>;

  /**
   * Writes an instance.
   * @param record - The record.
   */
  abstract saveInstance(record: InstanceRecord): Promise<void>;

  /**
   * Live instances, and those deprovisioned at or after `since` (usage is still accepted for them).
   * @param since - Oldest deprovision time to include.
   * @returns The records.
   */
  abstract listUsageInstances(since: Date): Promise<InstanceRecord[]>;

  /**
   * Reads a binding.
   * @param instanceId - Clicks instance id.
   * @param bindingId - Clicks binding id.
   * @returns The record, or `null`.
   */
  abstract getBinding(instanceId: string, bindingId: string): Promise<BindingRecord | null>;

  /**
   * Writes a binding.
   * @param binding - The record.
   */
  abstract saveBinding(binding: BindingRecord): Promise<void>;

  /**
   * Marks every live binding of an instance deleted.
   * @param instanceId - Clicks instance id.
   * @param at - Deletion time.
   */
  abstract deleteBindings(instanceId: string, at: Date): Promise<void>;
}
