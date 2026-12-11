import { Pool, type PoolConfig } from 'pg';
import type { BindingRecord, InstanceRecord, Store } from './store';

export const SCHEMA = 'clicks_app';

/** Idempotent; run at every boot under an advisory lock. */
const DDL = `
CREATE SCHEMA IF NOT EXISTS ${SCHEMA};
CREATE TABLE IF NOT EXISTS ${SCHEMA}.instances (
  instance_id text PRIMARY KEY,
  service_id text NOT NULL,
  plan_id text NOT NULL,
  parameters jsonb NOT NULL,
  context jsonb NOT NULL,
  maintenance_version text,
  external_id text,
  adopted boolean NOT NULL DEFAULT false,
  status text NOT NULL,
  clicks_state text NOT NULL DEFAULT 'active',
  suspend_reason text,
  provision_hash text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deprovisioned_at timestamptz
);
CREATE TABLE IF NOT EXISTS ${SCHEMA}.bindings (
  instance_id text NOT NULL,
  binding_id text NOT NULL,
  request_hash text NOT NULL,
  sealed_credentials text NOT NULL,
  predecessor_binding_id text,
  created_at timestamptz NOT NULL,
  deleted_at timestamptz,
  PRIMARY KEY (instance_id, binding_id)
);
CREATE TABLE IF NOT EXISTS ${SCHEMA}.nonces (
  scope text NOT NULL,
  nonce text NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (scope, nonce)
);
CREATE INDEX IF NOT EXISTS nonces_expires_idx ON ${SCHEMA}.nonces (expires_at);
`;

const DDL_LOCK_KEY = 0x636c6b73;
const PURGE_EVERY_CLAIMS = 200;

interface InstanceRow {
  instance_id: string;
  service_id: string;
  plan_id: string;
  parameters: InstanceRecord['parameters'];
  context: InstanceRecord['context'];
  maintenance_version: string | null;
  external_id: string | null;
  adopted: boolean;
  status: InstanceRecord['status'];
  clicks_state: InstanceRecord['clicksState'];
  suspend_reason: string | null;
  provision_hash: string;
  created_at: Date;
  updated_at: Date;
  deprovisioned_at: Date | null;
}

interface BindingRow {
  instance_id: string;
  binding_id: string;
  request_hash: string;
  sealed_credentials: string;
  predecessor_binding_id: string | null;
  created_at: Date;
  deleted_at: Date | null;
}

const INSTANCE_COLUMNS = [
  'instance_id', 'service_id', 'plan_id', 'parameters', 'context', 'maintenance_version',
  'external_id', 'adopted', 'status', 'clicks_state', 'suspend_reason', 'provision_hash',
  'created_at', 'updated_at', 'deprovisioned_at',
] as const;

const instanceValues = (r: InstanceRecord): unknown[] => [
  r.instanceId, r.serviceId, r.planId, JSON.stringify(r.parameters), JSON.stringify(r.context),
  r.maintenanceVersion, r.externalId, r.adopted, r.status, r.clicksState, r.suspendReason,
  r.provisionHash, r.createdAt, r.updatedAt, r.deprovisionedAt,
];

const toInstance = (row: InstanceRow): InstanceRecord => ({
  instanceId: row.instance_id,
  serviceId: row.service_id,
  planId: row.plan_id,
  parameters: row.parameters,
  context: row.context,
  maintenanceVersion: row.maintenance_version,
  externalId: row.external_id,
  adopted: row.adopted,
  status: row.status,
  clicksState: row.clicks_state,
  suspendReason: row.suspend_reason,
  provisionHash: row.provision_hash,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  deprovisionedAt: row.deprovisioned_at,
});

const placeholders = (n: number) => Array.from({ length: n }, (_, i) => `$${i + 1}`).join(', ');

/** Postgres store in its own schema (`clicks_app`). */
export class PgStore implements Store {
  private claims = 0;

  constructor(private readonly pool: Pool) {}

  /** `onIdleError` receives errors of idle clients (failover, restart) that would otherwise crash the process. */
  static async connect(
    connectionString: string,
    onIdleError: (err: Error) => void = () => undefined,
    extra: Omit<PoolConfig, 'connectionString'> = {},
  ): Promise<PgStore> {
    const pool = new Pool({ connectionString, max: 10, ...extra });
    pool.on('error', onIdleError);
    const store = new PgStore(pool);
    await store.migrate();
    return store;
  }

  async migrate(): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [DDL_LOCK_KEY]);
      await client.query(DDL);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  async claim(scope: string, nonce: string, ttlSeconds: number): Promise<boolean> {
    if (++this.claims % PURGE_EVERY_CLAIMS === 0)
      await this.pool.query(`DELETE FROM ${SCHEMA}.nonces WHERE expires_at <= now()`);
    const res = await this.pool.query(
      `INSERT INTO ${SCHEMA}.nonces (scope, nonce, expires_at)
       VALUES ($1, $2, now() + make_interval(secs => $3))
       ON CONFLICT (scope, nonce) DO UPDATE SET expires_at = EXCLUDED.expires_at
       WHERE ${SCHEMA}.nonces.expires_at <= now()
       RETURNING 1`,
      [scope, nonce, ttlSeconds],
    );
    return res.rowCount === 1;
  }

  async getInstance(instanceId: string): Promise<InstanceRecord | null> {
    const res = await this.pool.query<InstanceRow>(
      `SELECT * FROM ${SCHEMA}.instances WHERE instance_id = $1`,
      [instanceId],
    );
    return res.rows[0] ? toInstance(res.rows[0]) : null;
  }

  async insertInstance(record: InstanceRecord): Promise<boolean> {
    const res = await this.pool.query(
      `INSERT INTO ${SCHEMA}.instances (${INSTANCE_COLUMNS.join(', ')})
       VALUES (${placeholders(INSTANCE_COLUMNS.length)})
       ON CONFLICT (instance_id) DO NOTHING`,
      instanceValues(record),
    );
    return res.rowCount === 1;
  }

  async saveInstance(record: InstanceRecord): Promise<void> {
    const updates = INSTANCE_COLUMNS.slice(1).map((c) => `${c} = EXCLUDED.${c}`).join(', ');
    await this.pool.query(
      `INSERT INTO ${SCHEMA}.instances (${INSTANCE_COLUMNS.join(', ')})
       VALUES (${placeholders(INSTANCE_COLUMNS.length)})
       ON CONFLICT (instance_id) DO UPDATE SET ${updates}`,
      instanceValues(record),
    );
  }

  async listUsageInstances(since: Date): Promise<InstanceRecord[]> {
    const res = await this.pool.query<InstanceRow>(
      `SELECT * FROM ${SCHEMA}.instances
       WHERE external_id IS NOT NULL
         AND (status = 'active' OR (status = 'deprovisioned' AND deprovisioned_at >= $1))
       ORDER BY created_at`,
      [since],
    );
    return res.rows.map(toInstance);
  }

  async getBinding(instanceId: string, bindingId: string): Promise<BindingRecord | null> {
    const res = await this.pool.query<BindingRow>(
      `SELECT * FROM ${SCHEMA}.bindings WHERE instance_id = $1 AND binding_id = $2`,
      [instanceId, bindingId],
    );
    const row = res.rows[0];
    return row
      ? {
          instanceId: row.instance_id,
          bindingId: row.binding_id,
          requestHash: row.request_hash,
          sealedCredentials: row.sealed_credentials,
          predecessorBindingId: row.predecessor_binding_id,
          createdAt: row.created_at,
          deletedAt: row.deleted_at,
        }
      : null;
  }

  async saveBinding(b: BindingRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO ${SCHEMA}.bindings (instance_id, binding_id, request_hash, sealed_credentials, predecessor_binding_id, created_at, deleted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (instance_id, binding_id) DO UPDATE SET request_hash = EXCLUDED.request_hash,
         sealed_credentials = EXCLUDED.sealed_credentials,
         predecessor_binding_id = EXCLUDED.predecessor_binding_id,
         created_at = EXCLUDED.created_at, deleted_at = EXCLUDED.deleted_at`,
      [b.instanceId, b.bindingId, b.requestHash, b.sealedCredentials, b.predecessorBindingId, b.createdAt, b.deletedAt],
    );
  }

  async deleteBindings(instanceId: string, at: Date): Promise<void> {
    await this.pool.query(
      `UPDATE ${SCHEMA}.bindings SET deleted_at = $2 WHERE instance_id = $1 AND deleted_at IS NULL`,
      [instanceId, at],
    );
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
