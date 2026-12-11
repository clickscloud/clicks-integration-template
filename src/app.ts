import type * as http from 'http';
import {
  ClicksKeys,
  ClicksRequestVerifier,
  httpJwksFetcher,
  loadPrivateKey,
} from '@clickscloud/integration-sdk';
import { buildCatalog } from './catalog';
import type { AppConfig } from './config';
import { LaunchHandler } from './launch';
import { OsbHandlers } from './osb';
import type { Product } from './product';
import { createServer } from './server';
import type { Store } from './store/store';
import { UsagePusher } from './usage';
import { silentLogger, type Logger } from './util';

export interface App {
  server: http.Server;
  usage: UsagePusher;
  startUsageSchedule(): void;
  stop(): void;
}

export interface AppOverrides {
  log?: Logger;
  now?: () => Date;
}

/** Wires the pieces. The only thing to swap for your own is the {@link Product}. */
export function createApp(config: AppConfig, store: Store, product: Product, o: AppOverrides = {}): App {
  const log = o.log ?? silentLogger;
  const catalog = buildCatalog(config.publicUrl);
  const keys = new ClicksKeys(httpJwksFetcher(config.clicksApiUrl));
  // Your own host and environment come from configuration, never from a request.
  const scope = { host: new URL(config.publicUrl).host, environment: config.environment };
  const auth = new ClicksRequestVerifier(keys, scope, store, o.now);
  const usage = new UsagePusher({
    store,
    product,
    catalog,
    clicksApiUrl: config.clicksApiUrl,
    scope: { host: config.callbackHost, environment: config.environment },
    key: { kid: config.keyId, privateKey: loadPrivateKey(config.signingKey) },
    log,
    now: o.now,
  });
  const server = createServer({
    osb: new OsbHandlers({ catalog, store, product, dataKey: config.dataKey, log }),
    launch: new LaunchHandler({
      store,
      product,
      keys,
      issuer: config.clicksIssuer,
      audience: config.slug,
      allowInsecure: config.allowInsecure,
      log,
      now: o.now,
    }),
    usage,
    auth,
    store,
    log,
  });
  let timer: NodeJS.Timeout | null = null;
  return {
    server,
    usage,
    startUsageSchedule() {
      if (!config.usagePushIntervalMinutes || timer) return;
      timer = setInterval(() => void usage.push().catch(() => log('usage.error')), config.usagePushIntervalMinutes * 60_000);
      timer.unref();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
