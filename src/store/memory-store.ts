import { createMemoryNonceStore } from '@clickscloud/integration-sdk';
import { type BindingRecord, type InstanceRecord, Store } from './store';

const bindingKey = (instanceId: string, bindingId: string) => `${instanceId}/${bindingId}`;

/** State in process memory: local runs and tests, never production. */
export class MemoryStore extends Store {
  private readonly instances = new Map<string, InstanceRecord>();

  private readonly bindings = new Map<string, BindingRecord>();

  private readonly nonces = createMemoryNonceStore();

  /** @inheritDoc */
  ping(): Promise<void> {
    return Promise.resolve();
  }

  /** @inheritDoc */
  claim(namespace: string, value: string, ttlSeconds: number): Promise<boolean> {
    return this.nonces.claim(namespace, value, ttlSeconds);
  }

  /** @inheritDoc */
  getInstance(instanceId: string): Promise<InstanceRecord | null> {
    const record = this.instances.get(instanceId);
    return Promise.resolve(record ? structuredClone(record) : null);
  }

  /** @inheritDoc */
  insertInstance(record: InstanceRecord): Promise<boolean> {
    if (this.instances.has(record.instanceId)) return Promise.resolve(false);
    this.instances.set(record.instanceId, structuredClone(record));
    return Promise.resolve(true);
  }

  /** @inheritDoc */
  saveInstance(record: InstanceRecord): Promise<void> {
    this.instances.set(record.instanceId, structuredClone(record));
    return Promise.resolve();
  }

  /** @inheritDoc */
  listUsageInstances(since: Date): Promise<InstanceRecord[]> {
    const included = [...this.instances.values()].filter(
      (record) =>
        record.externalId &&
        (record.status === 'active' ||
          (record.status === 'deprovisioned' && record.deprovisionedAt !== null && record.deprovisionedAt >= since)),
    );
    return Promise.resolve(included.map((record) => structuredClone(record)));
  }

  /** @inheritDoc */
  getBinding(instanceId: string, bindingId: string): Promise<BindingRecord | null> {
    const binding = this.bindings.get(bindingKey(instanceId, bindingId));
    return Promise.resolve(binding ? structuredClone(binding) : null);
  }

  /** @inheritDoc */
  saveBinding(binding: BindingRecord): Promise<void> {
    this.bindings.set(bindingKey(binding.instanceId, binding.bindingId), structuredClone(binding));
    return Promise.resolve();
  }

  /** @inheritDoc */
  deleteBindings(instanceId: string, at: Date): Promise<void> {
    this.bindings.forEach((binding, key) => {
      if (binding.instanceId === instanceId && !binding.deletedAt) {
        this.bindings.set(key, { ...binding, deletedAt: at });
      }
    });
    return Promise.resolve();
  }
}
