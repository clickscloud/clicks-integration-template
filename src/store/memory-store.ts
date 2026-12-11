import { InMemoryNonceStore } from '@clickscloud/integration-sdk';
import type { BindingRecord, InstanceRecord, Store } from './store';

const clone = <T>(v: T): T => structuredClone(v);

/** State in process memory: local runs and tests, never production. */
export class MemoryStore implements Store {
  private readonly instances = new Map<string, InstanceRecord>();
  private readonly bindings = new Map<string, BindingRecord>();
  private readonly nonces = new InMemoryNonceStore();

  ping(): Promise<void> {
    return Promise.resolve();
  }

  claim(scope: string, nonce: string, ttlSeconds: number): Promise<boolean> {
    return this.nonces.claim(scope, nonce, ttlSeconds);
  }

  getInstance(instanceId: string): Promise<InstanceRecord | null> {
    const r = this.instances.get(instanceId);
    return Promise.resolve(r ? clone(r) : null);
  }

  insertInstance(record: InstanceRecord): Promise<boolean> {
    if (this.instances.has(record.instanceId)) return Promise.resolve(false);
    this.instances.set(record.instanceId, clone(record));
    return Promise.resolve(true);
  }

  saveInstance(record: InstanceRecord): Promise<void> {
    this.instances.set(record.instanceId, clone(record));
    return Promise.resolve();
  }

  listUsageInstances(since: Date): Promise<InstanceRecord[]> {
    return Promise.resolve(
      [...this.instances.values()]
        .filter(
          (r) =>
            r.externalId &&
            (r.status === 'active' ||
              (r.status === 'deprovisioned' &&
                r.deprovisionedAt !== null &&
                r.deprovisionedAt >= since)),
        )
        .map(clone),
    );
  }

  getBinding(instanceId: string, bindingId: string): Promise<BindingRecord | null> {
    const b = this.bindings.get(`${instanceId}/${bindingId}`);
    return Promise.resolve(b ? clone(b) : null);
  }

  saveBinding(binding: BindingRecord): Promise<void> {
    this.bindings.set(`${binding.instanceId}/${binding.bindingId}`, clone(binding));
    return Promise.resolve();
  }

  deleteBindings(instanceId: string, at: Date): Promise<void> {
    for (const b of this.bindings.values())
      if (b.instanceId === instanceId && !b.deletedAt) b.deletedAt = at;
    return Promise.resolve();
  }

  close(): Promise<void> {
    return Promise.resolve();
  }
}
