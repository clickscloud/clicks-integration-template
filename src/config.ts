import { z } from 'zod';

const httpUrl = z
  .string()
  .url()
  .refine((v) => /^https?:$/.test(new URL(v).protocol), 'must be http(s)')
  .transform((v) => v.replace(/\/+$/, ''));

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  /** Public origin of this integration; the catalogue's launch_url is built from it. */
  PUBLIC_URL: httpUrl,
  /** Where a signed-in member lands (your product's own web app). */
  APP_URL: httpUrl,
  /** `dev` or `prod`: part of every signature. Never taken from a request. */
  CLICKS_ENVIRONMENT: z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/),
  CLICKS_API_URL: httpUrl,
  CLICKS_ISSUER: z.string().min(1).optional(),
  CLICKS_CALLBACK_HOST: z.string().min(1).optional(),
  /** Launch token audience; must equal the slug Clicks registered for you. */
  APP_SLUG: z.string().min(1).default('example-app'),
  APP_KEY_ID: z.string().min(1),
  APP_SIGNING_KEY: z.string().min(1),
  /** 32 bytes, base64: seals binding credentials at rest. */
  DATA_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64'),
  /** Unset keeps state in memory (local runs and tests only). */
  DATABASE_URL: z.string().min(1).optional(),
  USAGE_PUSH_INTERVAL_MINUTES: z.coerce.number().int().min(0).default(60),
  /** Allows http redirects and an http Clicks URL; local runs only. */
  ALLOW_INSECURE: z.enum(['true', 'false']).default('false'),
});

export interface AppConfig {
  port: number;
  publicUrl: string;
  appUrl: string;
  environment: string;
  clicksApiUrl: string;
  clicksIssuer: string;
  callbackHost: string;
  slug: string;
  keyId: string;
  signingKey: string;
  dataKey: Buffer;
  databaseUrl?: string;
  usagePushIntervalMinutes: number;
  allowInsecure: boolean;
}

/** Postgres URLs from Prisma carry `?schema=`; node-postgres doesn't know it. */
function stripSchemaParam(url: string): string {
  const parsed = new URL(url);
  parsed.searchParams.delete('schema');
  return parsed.toString();
}

/** Reads and validates the environment; the error lists keys, never values. */
export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success)
    throw new Error(
      `Invalid configuration: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    );
  const e = parsed.data;
  const api = new URL(e.CLICKS_API_URL);
  const allowInsecure = e.ALLOW_INSECURE === 'true';
  if (!allowInsecure && (api.protocol !== 'https:' || new URL(e.APP_URL).protocol !== 'https:'))
    throw new Error('Invalid configuration: CLICKS_API_URL and APP_URL must be https');
  return {
    port: e.PORT,
    publicUrl: e.PUBLIC_URL,
    appUrl: e.APP_URL,
    environment: e.CLICKS_ENVIRONMENT,
    clicksApiUrl: e.CLICKS_API_URL,
    clicksIssuer: e.CLICKS_ISSUER ?? api.origin,
    callbackHost: e.CLICKS_CALLBACK_HOST ?? api.host,
    slug: e.APP_SLUG,
    keyId: e.APP_KEY_ID,
    signingKey: e.APP_SIGNING_KEY,
    dataKey: Buffer.from(e.DATA_KEY, 'base64'),
    databaseUrl: e.DATABASE_URL ? stripSchemaParam(e.DATABASE_URL) : undefined,
    usagePushIntervalMinutes: e.USAGE_PUSH_INTERVAL_MINUTES,
    allowInsecure,
  };
}
