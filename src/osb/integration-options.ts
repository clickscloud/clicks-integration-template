import { importSigningKey, type Catalog } from '@clickscloud/integration-sdk';
import type { ClicksIntegrationModuleOptions } from '@clickscloud/integration-sdk/nestjs';
import type { AppConfig } from '../config/app-config';
import type { Store } from '../store/store';

/**
 * The SDK options from the configuration. Requests are verified against `PUBLIC_URL`'s host and
 * usage is signed for the Clicks API host, both in `CLICKS_ENVIRONMENT`; neither comes from a request.
 * @param config - The validated configuration.
 * @param store - Remembers request nonces and launch-token ids.
 * @param catalog - The catalogue served at `/v2/catalog`.
 * @returns Options for `ClicksIntegrationModule`.
 */
export function integrationOptions(config: AppConfig, store: Store, catalog: Catalog): ClicksIntegrationModuleOptions {
  return {
    publicUrl: config.publicUrl,
    environment: config.environment,
    clicksApiUrl: config.clicksApiUrl,
    audience: config.slug,
    signingKey: importSigningKey({ keyId: config.keyId, privateKeyPem: config.signingKeyPem }),
    nonceStore: store,
    catalog,
    ...(config.clicksIssuer === undefined ? {} : { issuer: config.clicksIssuer }),
    ...(config.callbackHost === undefined ? {} : { callbackHost: config.callbackHost }),
  };
}
