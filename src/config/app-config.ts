import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from './env.schema';

/**
 * Drops `?schema=`, which some tools add and node-postgres does not understand.
 * @param url - A Postgres URL.
 * @returns The URL without it.
 */
function withoutSchemaParam(url: string): string {
  const parsed = new URL(url);
  parsed.searchParams.delete('schema');
  return parsed.toString();
}

/** Typed, derived configuration. Inject this rather than reading `process.env`. */
@Injectable()
export class AppConfig {
  /** Port to listen on. */
  readonly port: number;

  /** Public origin of this integration. */
  readonly publicUrl: string;

  /** Your product's web app. */
  readonly appUrl: string;

  /** Clicks environment. */
  readonly environment: string;

  /** Clicks API origin. */
  readonly clicksApiUrl: string;

  /** Launch-token issuer, when it differs from the Clicks API origin. */
  readonly clicksIssuer: string | undefined;

  /** Host usage calls are signed for, when it differs from the Clicks API host. */
  readonly callbackHost: string | undefined;

  /** Launch-token audience. */
  readonly slug: string;

  /** Key id of the signing key. */
  readonly keyId: string;

  /** PEM of the signing key. */
  readonly signingKeyPem: string;

  /** Key that seals binding credentials. */
  readonly dataKey: Buffer;

  /** Postgres URL; `undefined` keeps state in memory. */
  readonly databaseUrl: string | undefined;

  /** Minutes between usage pushes; 0 is off. */
  readonly usagePushIntervalMinutes: number;

  /** Whether http URLs are allowed. */
  readonly allowInsecure: boolean;

  /** pino log level. */
  readonly logLevel: Env['LOG_LEVEL'];

  /**
   * @param config - The validated environment.
   */
  constructor(config: ConfigService<Env, true>) {
    this.port = config.get('PORT', { infer: true });
    this.publicUrl = config.get('PUBLIC_URL', { infer: true });
    this.appUrl = config.get('APP_URL', { infer: true });
    this.environment = config.get('CLICKS_ENVIRONMENT', { infer: true });
    this.clicksApiUrl = config.get('CLICKS_API_URL', { infer: true });
    this.clicksIssuer = config.get('CLICKS_ISSUER', { infer: true });
    this.callbackHost = config.get('CLICKS_CALLBACK_HOST', { infer: true });
    this.slug = config.get('APP_SLUG', { infer: true });
    this.keyId = config.get('APP_KEY_ID', { infer: true });
    this.signingKeyPem = config.get('APP_SIGNING_KEY', { infer: true });
    this.dataKey = Buffer.from(config.get('DATA_KEY', { infer: true }), 'base64');
    const databaseUrl = config.get('DATABASE_URL', { infer: true });
    this.databaseUrl = databaseUrl === undefined ? undefined : withoutSchemaParam(databaseUrl);
    this.usagePushIntervalMinutes = config.get('USAGE_PUSH_INTERVAL_MINUTES', { infer: true });
    this.allowInsecure = config.get('ALLOW_INSECURE', { infer: true });
    this.logLevel = config.get('LOG_LEVEL', { infer: true });
  }
}
