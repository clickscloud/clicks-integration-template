import type { OsbCatalog } from '@clickscloud/integration-sdk';

/** Ids never change once published; names may. Replace these with your own (uuids). */
export const SERVICE_ID = '5f0e8c1a-2b7d-4e0a-9d3f-6a1c8b2e4f10';
export const PLAN_IDS = {
  starter: '0b7a3d52-6c1e-4f8a-8d2b-9e4c5a7f1b30',
  growth: '3c9e1f64-8a2d-4b7c-a5e0-1d6f2b8c9a41',
} as const;

/** Bump to roll a behaviour change out to existing tenants: Clicks sends a PATCH with it. */
export const MAINTENANCE_VERSION = '1.0.0';
export const MAXIMUM_POLLING_DURATION_SECONDS = 3600;
export const APP_BINDINGS = ['storefront'] as const;

const DRAFT_07 = 'http://json-schema.org/draft-07/schema#';

export const PROVISION_SCHEMA = {
  $schema: DRAFT_07,
  type: 'object',
  properties: {
    workspace_name: {
      type: 'string',
      minLength: 1,
      maxLength: 120,
      // Clicks prefills this from the organization.
      'x-clicks-autofill': 'org.name',
    },
  },
  additionalProperties: false,
};

export const UPDATE_SCHEMA = {
  $schema: DRAFT_07,
  type: 'object',
  properties: {},
  additionalProperties: false,
};

export const BINDING_SCHEMA = {
  $schema: DRAFT_07,
  type: 'object',
  properties: { app: { enum: [...APP_BINDINGS] } },
  required: ['app'],
  additionalProperties: false,
};

const meters = [{ key: 'reviews', unit: 'reviews', aggregation: 'sum' as const }];

/** Prices are not part of the catalogue: Clicks staff map each plan to a price per market. */
export function buildCatalog(publicUrl: string): OsbCatalog {
  const plan = (id: string, name: string, description: string) => ({
    id,
    name,
    description,
    bindable: true,
    plan_updateable: true,
    maximum_polling_duration: MAXIMUM_POLLING_DURATION_SECONDS,
    maintenance_info: { version: MAINTENANCE_VERSION, description: 'Initial release' },
    schemas: {
      service_instance: {
        create: { parameters: PROVISION_SCHEMA },
        update: { parameters: UPDATE_SCHEMA },
      },
      service_binding: { create: { parameters: BINDING_SCHEMA } },
    },
    metadata: { clicks: { meters } },
  });
  return {
    services: [
      {
        id: SERVICE_ID,
        name: 'example-app',
        description: 'An example Clicks App: product reviews for your store',
        bindable: true,
        plan_updateable: true,
        instances_retrievable: true,
        bindings_retrievable: true,
        allow_context_updates: true,
        tags: ['reviews'],
        metadata: {
          displayName: 'Example App',
          clicks: {
            launch_url: `${publicUrl}/clicks/launch`,
            supports: ['suspend', 'launch', 'usage'],
            app_bindings: [...APP_BINDINGS],
            permissions: [
              { action: 'access', description: 'Open Example App' },
              { action: 'admin', description: 'Manage Example App settings' },
            ],
          },
        },
        plans: [
          plan(PLAN_IDS.starter, 'starter', 'Up to 1,000 reviews a month'),
          plan(PLAN_IDS.growth, 'growth', 'Up to 25,000 reviews a month'),
        ],
      },
    ],
  };
}
