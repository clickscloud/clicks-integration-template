import type { Pool } from 'pg';
import { type BindingRecord, type InstanceRecord, Store } from './store';

/** Postgres schema the integration's tables live in. */
const SCHEMA = 'clicks_app';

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
  'instance_id',
  'service_id',
  'plan_id',
  'parameters',
  'context',
  'maintenance_version',
  'external_id',
  'adopted',
  'status',
  'clicks_state',
  'suspend_reason',
  'provision_hash',
  'created_at',
  'updated_at',
  'deprovisioned_at',
] as const;

const instanceValues = (record: InstanceRecord): unknown[] => [
  record.instanceId,
  record.serviceId,
  record.planId,
  JSON.stringify(record.parameters),
  JSON.stringify(record.context),
  record.maintenanceVersion,
  record.externalId,
  record.adopted,
  record.status,
  record.clicksState,
  record.suspendReason,
  record.provisionHash,
  record.createdAt,
  record.updatedAt,
  record.deprovisionedAt,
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

const placeholders = (count: number) => Array.from({ length: count }, (_, index) => `$${index + 1}`).join(', ');

/** Postgres store in its own schema (`clicks_app`). */
export class PgStore extends Store {
  private claims = 0;

  /**
   * @param pool - A `pg` pool; the store does not close it.
   */
  constructor(private readonly pool: Pool) {
    super();
  }

  /** Creates the schema and tables if missing, under an advisory lock so replicas can boot together. */
  async migrate(): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [DDL_LOCK_KEY]);
      await client.query(DDL);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /** @inheritDoc */
  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  /** @inheritDoc */
  async claim(namespace: string, value: string, ttlSeconds: number): Promise<boolean> {
    this.claims += 1;
    if (this.claims % PURGE_EVERY_CLAIMS === 0) {
      await this.pool.query(`DELETE FROM ${SCHEMA}.nonces WHERE expires_at <= now()`);
    }
    const result = await this.pool.query(
      `INSERT INTO ${SCHEMA}.nonces (scope, nonce, expires_at)
       VALUES ($1, $2, now() + make_interval(secs => $3))
       ON CONFLICT (scope, nonce) DO UPDATE SET expires_at = EXCLUDED.expires_at
       WHERE ${SCHEMA}.nonces.expires_at <= now()
       RETURNING 1`,
      [namespace, value, ttlSeconds],
    );
    return result.rowCount === 1;
  }

  /** @inheritDoc */
  async getInstance(instanceId: string): Promise<InstanceRecord | null> {
    const result = await this.pool.query<InstanceRow>(`SELECT * FROM ${SCHEMA}.instances WHERE instance_id = $1`, [
      instanceId,
    ]);
    return result.rows[0] ? toInstance(result.rows[0]) : null;
  }

  /** @inheritDoc */
  async insertInstance(record: InstanceRecord): Promise<boolean> {
    const result = await this.pool.query(
      `INSERT INTO ${SCHEMA}.instances (${INSTANCE_COLUMNS.join(', ')})
       VALUES (${placeholders(INSTANCE_COLUMNS.length)})
       ON CONFLICT (instance_id) DO NOTHING`,
      instanceValues(record),
    );
    return result.rowCount === 1;
  }

  /** @inheritDoc */
  async saveInstance(record: InstanceRecord): Promise<void> {
    const updates = INSTANCE_COLUMNS.slice(1)
      .map((column) => `${column} = EXCLUDED.${column}`)
      .join(', ');
    await this.pool.query(
      `INSERT INTO ${SCHEMA}.instances (${INSTANCE_COLUMNS.join(', ')})
       VALUES (${placeholders(INSTANCE_COLUMNS.length)})
       ON CONFLICT (instance_id) DO UPDATE SET ${updates}`,
      instanceValues(record),
    );
  }

  /** @inheritDoc */
  async listUsageInstances(since: Date): Promise<InstanceRecord[]> {
    const result = await this.pool.query<InstanceRow>(
      `SELECT * FROM ${SCHEMA}.instances
       WHERE external_id IS NOT NULL
         AND (status = 'active' OR (status = 'deprovisioned' AND deprovisioned_at >= $1))
       ORDER BY created_at`,
      [since],
    );
    return result.rows.map(toInstance);
  }

  /** @inheritDoc */
  async getBinding(instanceId: string, bindingId: string): Promise<BindingRecord | null> {
    const result = await this.pool.query<BindingRow>(
      `SELECT * FROM ${SCHEMA}.bindings WHERE instance_id = $1 AND binding_id = $2`,
      [instanceId, bindingId],
    );
    const row = result.rows[0];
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

  /** @inheritDoc */
  async saveBinding(binding: BindingRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO ${SCHEMA}.bindings (instance_id, binding_id, request_hash, sealed_credentials, predecessor_binding_id, created_at, deleted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (instance_id, binding_id) DO UPDATE SET request_hash = EXCLUDED.request_hash,
         sealed_credentials = EXCLUDED.sealed_credentials,
         predecessor_binding_id = EXCLUDED.predecessor_binding_id,
         created_at = EXCLUDED.created_at, deleted_at = EXCLUDED.deleted_at`,
      [
        binding.instanceId,
        binding.bindingId,
        binding.requestHash,
        binding.sealedCredentials,
        binding.predecessorBindingId,
        binding.createdAt,
        binding.deletedAt,
      ],
    );
  }

  /** @inheritDoc */
  async deleteBindings(instanceId: string, at: Date): Promise<void> {
    await this.pool.query(
      `UPDATE ${SCHEMA}.bindings SET deleted_at = $2 WHERE instance_id = $1 AND deleted_at IS NULL`,
      [instanceId, at],
    );
  }
}
