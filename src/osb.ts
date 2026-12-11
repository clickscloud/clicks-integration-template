import {
  BindRequestSchema,
  ClicksStateRequestSchema,
  ProvisionRequestSchema,
  UpdateRequestSchema,
  type OsbCatalog,
  type OsbPlan,
  type OsbService,
} from '@clickscloud/integration-sdk';
import type { Ajv } from 'ajv';
import { open, seal } from './seal';
import { createAjv } from './params';
import { RefusedChange, RefusedRequest, type Product } from './product';
import { ok, osbError, type Reply } from './reply';
import type { BindingRecord, InstanceRecord, Store } from './store/store';
import { fingerprint, type Logger } from './util';

export interface OsbDeps {
  catalog: OsbCatalog;
  store: Store;
  product: Product;
  dataKey: Buffer;
  log: Logger;
}

type Validator = (value: unknown) => string | null;

/**
 * The OSB handlers: provision, update, deprovision, fetch, last operation,
 * suspend/resume and bindings. Every answer is synchronous; if your product is
 * slow, return 202 with an `operation` and answer `last_operation` from a job.
 */
export class OsbHandlers {
  private readonly ajv: Ajv = createAjv();
  private readonly validators = new Map<string, Validator>();

  constructor(private readonly deps: OsbDeps) {}

  catalog(): Reply {
    return ok(this.deps.catalog);
  }

  private findPlan(serviceId: string, planId: string): { service: OsbService; plan: OsbPlan } | null {
    const service = this.deps.catalog.services.find((s) => s.id === serviceId);
    const plan = service?.plans.find((p) => p.id === planId);
    return service && plan ? { service, plan } : null;
  }

  private validate(plan: OsbPlan, kind: 'create' | 'update' | 'binding', value: unknown): string | null {
    const schema =
      kind === 'binding'
        ? plan.schemas?.service_binding?.create?.parameters
        : plan.schemas?.service_instance?.[kind]?.parameters;
    if (!schema) return null;
    const key = `${plan.id}/${kind}`;
    let check = this.validators.get(key);
    if (!check) {
      const validate = this.ajv.compile(schema);
      check = (v) => {
        if (validate(v ?? {})) return null;
        const e = validate.errors?.[0];
        if (e?.keyword === 'additionalProperties')
          return `Unknown parameter "${String(e.params.additionalProperty)}"`;
        return `${e?.instancePath ? e.instancePath.slice(1).replace(/\//g, '.') : 'parameters'} ${e?.message ?? 'is invalid'}`;
      };
      this.validators.set(key, check);
    }
    return check(value);
  }

  async provision(instanceId: string, body: unknown): Promise<Reply> {
    const parsed = ProvisionRequestSchema.safeParse(body);
    if (!parsed.success) return osbError(400, 'BadRequest', 'service_id, plan_id and context are required');
    const req = parsed.data;
    const found = this.findPlan(req.service_id, req.plan_id);
    if (!found) return osbError(400, 'BadRequest', 'Unknown service or plan');
    const invalid = this.validate(found.plan, 'create', req.parameters);
    if (invalid) return osbError(400, 'BadRequest', invalid);

    const hash = fingerprint({
      service_id: req.service_id,
      plan_id: req.plan_id,
      parameters: req.parameters ?? {},
      adopt: req.context.adopt_external_id ?? null,
    });
    const existing = await this.deps.store.getInstance(instanceId);
    if (existing) return this.repeatProvision(existing, hash);

    const now = new Date();
    const record: InstanceRecord = {
      instanceId,
      serviceId: req.service_id,
      planId: req.plan_id,
      parameters: req.parameters ?? {},
      context: req.context as InstanceRecord['context'],
      maintenanceVersion: found.plan.maintenance_info?.version ?? null,
      externalId: null,
      adopted: Boolean(req.context.adopt_external_id),
      status: 'provisioning',
      clicksState: 'active',
      suspendReason: null,
      provisionHash: hash,
      createdAt: now,
      updatedAt: now,
      deprovisionedAt: null,
    };
    if (!(await this.deps.store.insertInstance(record)))
      return this.repeatProvision((await this.deps.store.getInstance(instanceId))!, hash);

    try {
      const { externalId } = await this.deps.product.createTenant({
        instanceId,
        plan: found.plan.name,
        parameters: record.parameters,
        context: record.context,
        adoptExternalId: req.context.adopt_external_id,
      });
      record.externalId = externalId;
      record.status = 'active';
      record.updatedAt = new Date();
      await this.deps.store.saveInstance(record);
      return ok(this.instanceBody(record, { provision: true }), 201);
    } catch (err) {
      record.status = 'failed';
      record.updatedAt = new Date();
      await this.deps.store.saveInstance(record);
      if (err instanceof RefusedRequest) return osbError(400, 'RequestRefused', err.message);
      this.deps.log('provision.failed', { instance_id: instanceId, error: errName(err) });
      return osbError(500, 'InternalError', 'Provisioning failed');
    }
  }

  private repeatProvision(existing: InstanceRecord, hash: string): Reply {
    if (existing.provisionHash !== hash || existing.status === 'deprovisioned')
      return osbError(409, 'Conflict', 'This instance id exists with different attributes');
    if (existing.status === 'active') return ok(this.instanceBody(existing, { provision: true }), 200);
    return osbError(409, 'Conflict', 'Provisioning did not complete; deprovision and retry');
  }

  async getInstance(instanceId: string): Promise<Reply> {
    const r = await this.live(instanceId);
    return r ? ok(this.instanceBody(r)) : osbError(404, 'NotFound', 'No such instance');
  }

  async lastOperation(instanceId: string): Promise<Reply> {
    const r = await this.deps.store.getInstance(instanceId);
    if (!r || r.status === 'deprovisioned') return osbError(410, 'Gone', 'No such instance');
    return ok({ state: r.status === 'failed' ? 'failed' : 'succeeded' });
  }

  async update(instanceId: string, body: unknown): Promise<Reply> {
    const parsed = UpdateRequestSchema.safeParse(body);
    if (!parsed.success) return osbError(400, 'BadRequest', 'service_id is required');
    const req = parsed.data;
    const r = await this.live(instanceId);
    if (!r) return osbError(404, 'NotFound', 'No such instance');
    const usable = { instance_usable: true, update_repeatable: true };
    const found = this.findPlan(req.service_id, req.plan_id ?? r.planId);
    if (!found) return osbError(422, 'UpdateRefused', 'Unknown service or plan', usable);
    if (req.maintenance_info && req.maintenance_info.version !== found.plan.maintenance_info?.version)
      return osbError(422, 'MaintenanceInfoConflict', 'maintenance_info does not match the current version', usable);
    const invalid = this.validate(found.plan, 'update', req.parameters);
    if (invalid) return osbError(400, 'BadRequest', invalid);
    try {
      if (found.plan.id !== r.planId) await this.deps.product.changePlan(r.externalId!, found.plan.name);
    } catch (err) {
      if (err instanceof RefusedChange) return osbError(422, 'UpdateRefused', err.message, usable);
      this.deps.log('update.failed', { instance_id: instanceId, error: errName(err) });
      return osbError(500, 'InternalError', 'Update failed', usable);
    }
    r.planId = found.plan.id;
    r.maintenanceVersion = found.plan.maintenance_info?.version ?? null;
    r.parameters = { ...r.parameters, ...(req.parameters ?? {}) };
    r.updatedAt = new Date();
    await this.deps.store.saveInstance(r);
    return ok(this.instanceBody(r));
  }

  async deprovision(instanceId: string): Promise<Reply> {
    const r = await this.deps.store.getInstance(instanceId);
    if (!r || r.status === 'deprovisioned') return osbError(410, 'Gone', 'No such instance');
    // A failed or half-created tenant is cleaned up here too (orphan cleanup).
    if (r.externalId && !r.adopted) await this.deps.product.deleteTenant(r.externalId);
    await this.deps.store.deleteBindings(instanceId, new Date());
    r.status = 'deprovisioned';
    r.deprovisionedAt = new Date();
    r.updatedAt = r.deprovisionedAt;
    await this.deps.store.saveInstance(r);
    return ok({});
  }

  async setState(instanceId: string, body: unknown): Promise<Reply> {
    const parsed = ClicksStateRequestSchema.safeParse(body);
    if (!parsed.success) return osbError(400, 'BadRequest', 'state must be "suspended" or "active"');
    const r = await this.live(instanceId);
    if (!r) return osbError(404, 'NotFound', 'No such instance');
    const suspend = parsed.data.state === 'suspended';
    const reason = parsed.data.state === 'suspended' ? (parsed.data.reason ?? null) : null;
    if (r.clicksState !== parsed.data.state) {
      await this.deps.product.setSuspended(r.externalId!, suspend, reason ?? undefined);
      r.clicksState = parsed.data.state;
      r.suspendReason = reason;
      r.updatedAt = new Date();
      await this.deps.store.saveInstance(r);
    }
    return ok({});
  }

  async bind(instanceId: string, bindingId: string, body: unknown): Promise<Reply> {
    const parsed = BindRequestSchema.safeParse(body);
    if (!parsed.success) return osbError(400, 'BadRequest', 'service_id and plan_id are required');
    const req = parsed.data;
    const r = await this.live(instanceId);
    if (!r) return osbError(404, 'NotFound', 'No such instance');
    const found = this.findPlan(req.service_id, req.plan_id);
    if (!found) return osbError(400, 'BadRequest', 'Unknown service or plan');
    const invalid = this.validate(found.plan, 'binding', req.parameters);
    if (invalid) return osbError(400, 'BadRequest', invalid);

    const hash = fingerprint({
      plan_id: req.plan_id,
      app: req.bind_resource?.app_guid ?? null,
      parameters: req.parameters ?? {},
      predecessor: req.predecessor_binding_id ?? null,
    });
    const existing = await this.deps.store.getBinding(instanceId, bindingId);
    if (existing) {
      if (existing.requestHash !== hash || existing.deletedAt)
        return osbError(409, 'Conflict', 'This binding id exists with different attributes');
      return ok({ credentials: this.openCredentials(existing) }, 200);
    }
    const app = String(req.parameters?.app ?? req.bind_resource?.app_guid ?? 'default');
    const credentials = await this.deps.product.issueCredentials(r.externalId!, app, bindingId);
    await this.deps.store.saveBinding({
      instanceId,
      bindingId,
      requestHash: hash,
      sealedCredentials: seal(JSON.stringify(credentials), this.deps.dataKey, `${instanceId}/${bindingId}`),
      predecessorBindingId: req.predecessor_binding_id ?? null,
      createdAt: new Date(),
      deletedAt: null,
    });
    // Credentials only ever go in a synchronous 200/201, never a 202.
    return ok({ credentials }, 201);
  }

  async getBinding(instanceId: string, bindingId: string): Promise<Reply> {
    const b = await this.deps.store.getBinding(instanceId, bindingId);
    if (!b || b.deletedAt) return osbError(404, 'NotFound', 'No such binding');
    return ok({ credentials: this.openCredentials(b) });
  }

  async unbind(instanceId: string, bindingId: string): Promise<Reply> {
    const b = await this.deps.store.getBinding(instanceId, bindingId);
    if (!b || b.deletedAt) return osbError(410, 'Gone', 'No such binding');
    const r = await this.deps.store.getInstance(instanceId);
    if (r?.externalId) await this.deps.product.revokeCredentials(r.externalId, bindingId);
    b.deletedAt = new Date();
    await this.deps.store.saveBinding(b);
    return ok({});
  }

  async bindingLastOperation(instanceId: string, bindingId: string): Promise<Reply> {
    const b = await this.deps.store.getBinding(instanceId, bindingId);
    return !b || b.deletedAt ? osbError(410, 'Gone', 'No such binding') : ok({ state: 'succeeded' });
  }

  private openCredentials(b: BindingRecord): unknown {
    return JSON.parse(open(b.sealedCredentials, this.deps.dataKey, `${b.instanceId}/${b.bindingId}`));
  }

  private async live(instanceId: string): Promise<InstanceRecord | null> {
    const r = await this.deps.store.getInstance(instanceId);
    return r && r.status === 'active' ? r : null;
  }

  private instanceBody(r: InstanceRecord, opts: { provision?: boolean } = {}) {
    return {
      ...(opts.provision ? {} : { service_id: r.serviceId, plan_id: r.planId, parameters: r.parameters }),
      ...(r.maintenanceVersion ? { maintenance_info: { version: r.maintenanceVersion } } : {}),
      metadata: {
        attributes: {
          external_id: r.externalId,
          clicks_state: r.clicksState,
          ...(r.suspendReason ? { suspend_reason: r.suspendReason } : {}),
        },
      },
    };
  }
}

const errName = (e: unknown) => (e instanceof Error ? e.name : 'unknown');
