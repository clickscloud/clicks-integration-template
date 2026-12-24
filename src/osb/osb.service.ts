import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type BindInput,
  type BindingInput,
  type BindResponse,
  type Catalog,
  type Instance,
  type LastOperation,
  type OsbHandlers,
  type OsbReply,
  type OsbRequestContext,
  OsbError,
  type Plan,
  type ProvisionInput,
  type ProvisionResponse,
  type SetStateInput,
  type UpdateInput,
} from '@clickscloud/integration-sdk';
import { CATALOG } from '../catalog';
import { AppConfig } from '../config';
import { Product, RefusedChangeError, RefusedRequestError } from '../product';
import type { BindingRecord, InstanceRecord } from '../store';
import { Store } from '../store';
import { fingerprint } from './fingerprint';
import { ParameterValidator } from './parameter-validator';
import { open, seal } from './seal';

type EmptyReply = OsbReply<Record<string, never>>;

const ok = <Body>(body: Body, status = 200): OsbReply<Body> => ({ status, body });
const empty = (): EmptyReply => ({ status: 200, body: {} });
const errorName = (error: unknown) => (error instanceof Error ? error.name : 'unknown');
const usable = { instanceUsable: true, updateRepeatable: true } as const;

function badRequest(description: string): OsbError {
  return new OsbError({ status: 400, error: 'BadRequest', description });
}

function gone(what: string): OsbError {
  return new OsbError({ status: 410, error: 'Gone', description: `No such ${what}` });
}

function notFound(what: string): OsbError {
  return new OsbError({ status: 404, error: 'NotFound', description: `No such ${what}` });
}

function conflict(what: string): OsbError {
  return new OsbError({
    status: 409,
    error: 'Conflict',
    description: `This ${what} id exists with different attributes`,
  });
}

/**
 * The provision response for a stored instance.
 * @param record
 */
function provisionBody(record: InstanceRecord): ProvisionResponse & Pick<Instance, 'maintenance_info'> {
  return {
    ...(record.maintenanceVersion ? { maintenance_info: { version: record.maintenanceVersion } } : {}),
    metadata: {
      attributes: {
        external_id: record.externalId,
        clicks_state: record.clicksState,
        ...(record.suspendReason ? { suspend_reason: record.suspendReason } : {}),
      },
    },
  };
}

/**
 * Answers a repeated provision from the stored instance.
 * @param existing - The stored instance.
 * @param provisionHash - Fingerprint of the repeated request.
 * @returns The stored response, or a thrown conflict.
 */
function repeatProvision(existing: InstanceRecord, provisionHash: string): OsbReply<ProvisionResponse> {
  if (existing.provisionHash !== provisionHash || existing.status === 'deprovisioned') throw conflict('instance');
  if (existing.status === 'active') return ok(provisionBody(existing));
  throw new OsbError({
    status: 409,
    error: 'Conflict',
    description: 'Provisioning did not complete; deprovision and retry',
  });
}

/**
 * The OSB operations on this integration's store and {@link Product}. The SDK has already
 * verified the signature and API version, validated the body and resolved the service and plan.
 * Every answer is synchronous; for a slow product, return 202 with an `operation` and answer
 * `lastOperation` from a job.
 */
@Injectable()
export class OsbService implements OsbHandlers {
  private readonly logger = new Logger(OsbService.name);

  /**
   * @param store - Instances, bindings and nonces.
   * @param product - Your product.
   * @param parameters - Validates parameters against the plan schemas.
   * @param config - Reads the data key that seals credentials.
   * @param catalog - The catalogue, to resolve the stored plan.
   */
  constructor(
    private readonly store: Store,
    private readonly product: Product,
    private readonly parameters: ParameterValidator,
    private readonly config: AppConfig,
    @Inject(CATALOG) private readonly catalog: Catalog,
  ) {}

  /** @inheritDoc */
  async provision({ instanceId, request, plan }: ProvisionInput): Promise<OsbReply<ProvisionResponse>> {
    this.validate(plan, 'create', request.parameters);
    const provisionHash = fingerprint({
      service_id: request.service_id,
      plan_id: request.plan_id,
      parameters: request.parameters ?? {},
      adopt: request.context.adopt_external_id ?? null,
    });
    const existing = await this.store.getInstance(instanceId);
    if (existing) return repeatProvision(existing, provisionHash);

    const now = new Date();
    const record: InstanceRecord = {
      instanceId,
      serviceId: request.service_id,
      planId: request.plan_id,
      parameters: request.parameters ?? {},
      context: request.context,
      maintenanceVersion: plan.maintenance_info?.version ?? null,
      externalId: null,
      adopted: Boolean(request.context.adopt_external_id),
      status: 'provisioning',
      clicksState: 'active',
      suspendReason: null,
      provisionHash,
      createdAt: now,
      updatedAt: now,
      deprovisionedAt: null,
    };
    if (!(await this.store.insertInstance(record))) {
      const raced = await this.store.getInstance(instanceId);
      if (!raced) throw new OsbError({ status: 409, error: 'Conflict', description: 'Provisioning raced; retry' });
      return repeatProvision(raced, provisionHash);
    }

    try {
      const { externalId } = await this.product.createTenant({
        instanceId,
        plan: plan.name,
        parameters: record.parameters,
        context: record.context,
        adoptExternalId: request.context.adopt_external_id,
      });
      await this.store.saveInstance({ ...record, externalId, status: 'active', updatedAt: new Date() });
      return ok(provisionBody({ ...record, externalId, status: 'active' }), 201);
    } catch (error) {
      await this.store.saveInstance({ ...record, status: 'failed', updatedAt: new Date() });
      if (error instanceof RefusedRequestError)
        throw new OsbError({ status: 400, error: 'RequestRefused', description: error.message });
      this.logger.error({ instanceId, error: errorName(error) }, 'provision failed');
      throw new OsbError({ status: 500, error: 'InternalError', description: 'Provisioning failed' });
    }
  }

  /** @inheritDoc */
  async getInstance({ instanceId }: OsbRequestContext): Promise<Instance> {
    const record = await this.live(instanceId);
    if (!record) throw notFound('instance');
    return {
      service_id: record.serviceId,
      plan_id: record.planId,
      parameters: record.parameters,
      ...provisionBody(record),
    };
  }

  /** @inheritDoc */
  async lastOperation({ instanceId }: OsbRequestContext & { operation: string | null }): Promise<LastOperation> {
    const record = await this.store.getInstance(instanceId);
    if (!record || record.status === 'deprovisioned') throw gone('instance');
    return { state: record.status === 'failed' ? 'failed' : 'succeeded' };
  }

  /** @inheritDoc */
  async update({ instanceId, request, plan }: UpdateInput): Promise<OsbReply<ProvisionResponse>> {
    const record = await this.live(instanceId);
    if (!record) throw notFound('instance');
    const target = plan ?? this.planById(record.planId);
    if (!target) throw new OsbError({ status: 422, error: 'UpdateRefused', description: 'Unknown plan', ...usable });
    if (!plan && request.maintenance_info && request.maintenance_info.version !== target.maintenance_info?.version)
      throw new OsbError({
        status: 422,
        error: 'MaintenanceInfoConflict',
        description: 'maintenance_info does not match the current version',
        ...usable,
      });
    this.validate(target, 'update', request.parameters);
    try {
      if (target.id !== record.planId && record.externalId)
        await this.product.changePlan(record.externalId, target.name);
    } catch (error) {
      if (error instanceof RefusedChangeError)
        throw new OsbError({ status: 422, error: 'UpdateRefused', description: error.message, ...usable });
      this.logger.error({ instanceId, error: errorName(error) }, 'update failed');
      throw new OsbError({ status: 500, error: 'InternalError', description: 'Update failed', ...usable });
    }
    const updated: InstanceRecord = {
      ...record,
      planId: target.id,
      maintenanceVersion: target.maintenance_info?.version ?? null,
      parameters: { ...record.parameters, ...(request.parameters ?? {}) },
      updatedAt: new Date(),
    };
    await this.store.saveInstance(updated);
    return ok(provisionBody(updated));
  }

  /** @inheritDoc */
  async deprovision({ instanceId }: OsbRequestContext): Promise<EmptyReply> {
    const record = await this.store.getInstance(instanceId);
    if (!record || record.status === 'deprovisioned') throw gone('instance');
    if (record.externalId && !record.adopted) await this.product.deleteTenant(record.externalId);
    const at = new Date();
    await this.store.deleteBindings(instanceId, at);
    await this.store.saveInstance({ ...record, status: 'deprovisioned', deprovisionedAt: at, updatedAt: at });
    return empty();
  }

  /** @inheritDoc */
  async setState({ instanceId, request }: SetStateInput): Promise<EmptyReply> {
    const record = await this.live(instanceId);
    if (!record) throw notFound('instance');
    if (record.clicksState === request.state) return empty();
    const reason = request.state === 'suspended' ? (request.reason ?? null) : null;
    if (record.externalId)
      await this.product.setSuspended(record.externalId, request.state === 'suspended', reason ?? undefined);
    await this.store.saveInstance({
      ...record,
      clicksState: request.state,
      suspendReason: reason,
      updatedAt: new Date(),
    });
    return empty();
  }

  /** @inheritDoc */
  async bind({ instanceId, bindingId, request, plan }: BindInput): Promise<OsbReply<BindResponse>> {
    const record = await this.live(instanceId);
    if (!record?.externalId) throw notFound('instance');
    this.validate(plan, 'binding', request.parameters);
    const requestHash = fingerprint({
      plan_id: request.plan_id,
      app: request.bind_resource?.app_guid ?? null,
      parameters: request.parameters ?? {},
      predecessor: request.predecessor_binding_id ?? null,
    });
    const existing = await this.store.getBinding(instanceId, bindingId);
    if (existing) {
      if (existing.requestHash !== requestHash || existing.deletedAt) throw conflict('binding');
      return ok({ credentials: this.openCredentials(existing) });
    }
    const requestedApp = request.parameters?.app ?? request.bind_resource?.app_guid;
    const app = typeof requestedApp === 'string' ? requestedApp : 'default';
    const credentials = await this.product.issueCredentials(record.externalId, app, bindingId);
    await this.store.saveBinding({
      instanceId,
      bindingId,
      requestHash,
      sealedCredentials: seal(JSON.stringify(credentials), this.config.dataKey, `${instanceId}/${bindingId}`),
      predecessorBindingId: request.predecessor_binding_id ?? null,
      createdAt: new Date(),
      deletedAt: null,
    });
    return ok({ credentials }, 201);
  }

  /** @inheritDoc */
  async getBinding({ instanceId, bindingId }: BindingInput): Promise<BindResponse> {
    const binding = await this.store.getBinding(instanceId, bindingId);
    if (!binding || binding.deletedAt) throw notFound('binding');
    return { credentials: this.openCredentials(binding) };
  }

  /** @inheritDoc */
  async unbind({ instanceId, bindingId }: BindingInput): Promise<EmptyReply> {
    const binding = await this.store.getBinding(instanceId, bindingId);
    if (!binding || binding.deletedAt) throw gone('binding');
    const record = await this.store.getInstance(instanceId);
    if (record?.externalId) await this.product.revokeCredentials(record.externalId, bindingId);
    await this.store.saveBinding({ ...binding, deletedAt: new Date() });
    return empty();
  }

  /** @inheritDoc */
  async bindingLastOperation({ instanceId, bindingId }: BindingInput): Promise<LastOperation> {
    const binding = await this.store.getBinding(instanceId, bindingId);
    if (!binding || binding.deletedAt) throw gone('binding');
    return { state: 'succeeded' };
  }

  private validate(plan: Plan, kind: 'create' | 'update' | 'binding', parameters: unknown): void {
    const problem = this.parameters.validate(plan, kind, parameters);
    if (problem) throw badRequest(problem);
  }

  private openCredentials(binding: BindingRecord): Record<string, unknown> {
    const plaintext = open(
      binding.sealedCredentials,
      this.config.dataKey,
      `${binding.instanceId}/${binding.bindingId}`,
    );
    return JSON.parse(plaintext) as Record<string, unknown>;
  }

  private planById(planId: string): Plan | undefined {
    return this.catalog.services.flatMap((service) => service.plans).find((plan) => plan.id === planId);
  }

  private async live(instanceId: string): Promise<InstanceRecord | null> {
    const record = await this.store.getInstance(instanceId);
    return record?.status === 'active' ? record : null;
  }
}
