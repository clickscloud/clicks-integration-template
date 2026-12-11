import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { OsbError, type Plan, type ProvisionRequest } from '@clickscloud/integration-sdk';
import { buildCatalog, PLAN_IDS, SERVICE_ID } from '../catalog/catalog';
import type { AppConfig } from '../config/app-config';
import { DemoProduct } from '../product/demo-product';
import { RefusedChangeError, RefusedRequestError } from '../product/product';
import { MemoryStore } from '../store/memory-store';
import { OsbService } from './osb.service';
import { ParameterValidator } from './parameter-validator';

const catalog = buildCatalog('https://app.example.com');
const [service] = catalog.services;
const plans = service?.plans ?? [];
const starter = plans.find((plan) => plan.id === PLAN_IDS.starter) as Plan;
const growth = plans.find((plan) => plan.id === PLAN_IDS.growth) as Plan;
const config = { dataKey: randomBytes(32), appUrl: 'https://app.example.com' } as AppConfig;
const context = {
  platform: 'clicks' as const,
  organization_id: 'org-1',
  organization_crn: 'crn:org-1',
  organization_name: 'Org',
  market: 'np',
  currency: 'NPR',
  locale: 'en',
  instance_name: 'Reviews',
};
const base = { originatingIdentity: null, requestIdentity: null };

function setup() {
  const store = new MemoryStore();
  const product = new DemoProduct(config);
  const osb = new OsbService(store, product, new ParameterValidator(), config, catalog);
  return { store, product, osb };
}

function provisionInput(instanceId: string, request: Partial<ProvisionRequest> = {}) {
  if (!service) throw new Error('no service');
  const full: ProvisionRequest = {
    service_id: SERVICE_ID,
    plan_id: PLAN_IDS.starter,
    context,
    parameters: { workspace_name: 'Shop' },
    ...request,
  };
  return { ...base, instanceId, request: full, service, plan: starter };
}

const rejection = async (promise: Promise<unknown>) => {
  const error = await promise.catch((caught: unknown) => caught);
  return OsbError.isInstance(error) ? [error.status, error.code] : error;
};

describe('OsbService', () => {
  it('provisions once and treats an identical repeat as 200', async () => {
    const { osb } = setup();
    expect((await osb.provision(provisionInput('i-1'))).status).toBe(201);
    expect((await osb.provision(provisionInput('i-1'))).status).toBe(200);
    expect(await rejection(osb.provision(provisionInput('i-1', { parameters: { workspace_name: 'Other' } })))).toEqual([
      409,
      'Conflict',
    ]);
  });

  it('refuses invalid parameters and refused requests, and fails safely', async () => {
    const { osb, product, store } = setup();
    expect(await rejection(osb.provision(provisionInput('i-2', { parameters: { nope: 1 } })))).toEqual([
      400,
      'BadRequest',
    ]);
    vi.spyOn(product, 'createTenant').mockRejectedValueOnce(new RefusedRequestError('No'));
    expect(await rejection(osb.provision(provisionInput('i-3')))).toEqual([400, 'RequestRefused']);
    expect((await store.getInstance('i-3'))?.status).toBe('failed');
    vi.spyOn(product, 'createTenant').mockRejectedValueOnce(new Error('boom'));
    expect(await rejection(osb.provision(provisionInput('i-4')))).toEqual([500, 'InternalError']);
    expect(await rejection(osb.provision(provisionInput('i-3')))).toEqual([409, 'Conflict']);
  });

  it('changes plans, keeps the plan on a refused change, and checks maintenance_info', async () => {
    const { osb, product } = setup();
    await osb.provision(provisionInput('i-5'));
    if (!service) throw new Error('no service');
    const update = (plan: Plan | null, request: Record<string, unknown> = {}) =>
      osb.update({ ...base, instanceId: 'i-5', service, plan, request: { service_id: SERVICE_ID, ...request } });
    expect((await update(growth)).status).toBe(200);
    vi.spyOn(product, 'changePlan').mockRejectedValueOnce(new RefusedChangeError('Too many reviews'));
    expect(await rejection(update(starter))).toEqual([422, 'UpdateRefused']);
    expect((await osb.getInstance({ ...base, instanceId: 'i-5' })).plan_id).toBe(PLAN_IDS.growth);
    vi.spyOn(product, 'changePlan').mockRejectedValueOnce(new Error('down'));
    expect(await rejection(update(starter))).toEqual([500, 'InternalError']);
    expect(await rejection(update(null, { maintenance_info: { version: '0.0.1' } }))).toEqual([
      422,
      'MaintenanceInfoConflict',
    ]);
    expect((await update(null, { parameters: {} })).status).toBe(200);
  });

  it('suspends, binds, unbinds and deprovisions', async () => {
    const { osb } = setup();
    await osb.provision(provisionInput('i-6'));
    if (!service) throw new Error('no service');
    const context6 = { ...base, instanceId: 'i-6' };
    expect((await osb.setState({ ...context6, request: { state: 'suspended', reason: 'unpaid' } })).status).toBe(200);
    expect((await osb.setState({ ...context6, request: { state: 'suspended' } })).status).toBe(200);
    expect((await osb.getInstance(context6)).metadata?.attributes).toMatchObject({
      clicks_state: 'suspended',
      suspend_reason: 'unpaid',
    });
    const bindRequest = { service_id: SERVICE_ID, plan_id: PLAN_IDS.starter, parameters: { app: 'storefront' } };
    const bound = await osb.bind({ ...context6, bindingId: 'b-1', request: bindRequest, service, plan: starter });
    expect(bound.status).toBe(201);
    const again = await osb.bind({ ...context6, bindingId: 'b-1', request: bindRequest, service, plan: starter });
    expect(again.body.credentials).toEqual(bound.body.credentials);
    expect((await osb.getBinding({ ...context6, bindingId: 'b-1' })).credentials).toEqual(bound.body.credentials);
    expect(await osb.bindingLastOperation({ ...context6, bindingId: 'b-1' })).toEqual({ state: 'succeeded' });
    expect((await osb.unbind({ ...context6, bindingId: 'b-1' })).status).toBe(200);
    expect(await rejection(osb.unbind({ ...context6, bindingId: 'b-1' }))).toEqual([410, 'Gone']);
    expect(await rejection(osb.getBinding({ ...context6, bindingId: 'b-1' }))).toEqual([404, 'NotFound']);
    expect(await rejection(osb.bindingLastOperation({ ...context6, bindingId: 'b-1' }))).toEqual([410, 'Gone']);
    expect(await osb.lastOperation({ ...context6, operation: null })).toEqual({ state: 'succeeded' });
    expect((await osb.deprovision(context6)).status).toBe(200);
    expect(await rejection(osb.deprovision(context6))).toEqual([410, 'Gone']);
    expect(await rejection(osb.lastOperation({ ...context6, operation: null }))).toEqual([410, 'Gone']);
    expect(await rejection(osb.getInstance(context6))).toEqual([404, 'NotFound']);
  });
});
