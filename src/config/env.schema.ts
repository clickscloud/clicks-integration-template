import { z } from 'zod';

const httpUrl = z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, ''));

/** The environment variables the integration reads, validated at boot. */
const EnvSchema = z
  .object({
    /** Port to listen on. */
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    /** Public origin Clicks calls this integration at; the catalogue's launch_url is built from it. */
    PUBLIC_URL: httpUrl,
    /** Where a signed-in member lands: your product's web app. */
    APP_URL: httpUrl,
    /** Clicks environment, e.g. `dev` or `prod`. Part of every signature; never taken from a request. */
    CLICKS_ENVIRONMENT: z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/),
    /** Clicks API origin. */
    CLICKS_API_URL: httpUrl,
    /** Launch-token issuer. Default: the Clicks API origin. */
    CLICKS_ISSUER: z.string().min(1).optional(),
    /** Host usage calls are signed for. Default: the Clicks API host. */
    CLICKS_CALLBACK_HOST: z.string().min(1).optional(),
    /** Launch-token audience: the slug Clicks registered for this integration. */
    APP_SLUG: z.string().min(1).default('example-app'),
    /** Key id Clicks registered for APP_SIGNING_KEY. */
    APP_KEY_ID: z.string().min(1),
    /** Ed25519 private key (PEM) this integration signs usage with. */
    APP_SIGNING_KEY: z.string().min(1),
    /** 32 bytes, base64: seals binding credentials at rest. */
    DATA_KEY: z.string().refine((value) => Buffer.from(value, 'base64').length === 32, 'must be 32 bytes, base64'),
    /** Postgres URL. Unset keeps state in memory (local runs and tests only). */
    DATABASE_URL: z.string().min(1).optional(),
    /** Minutes between usage pushes; 0 turns the schedule off. */
    USAGE_PUSH_INTERVAL_MINUTES: z.coerce.number().int().min(0).default(60),
    /** Allows http URLs and redirects; local runs only. */
    ALLOW_INSECURE: z.stringbool().default(false),
    /** pino log level. */
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  })
  .superRefine((env, context) => {
    if (env.ALLOW_INSECURE) return;
    (['CLICKS_API_URL', 'APP_URL'] as const)
      .filter((key) => !env[key].startsWith('https://'))
      .forEach((key) => {
        context.addIssue({
          code: 'custom',
          path: [key],
          message: 'must be https (set ALLOW_INSECURE=true for local runs)',
        });
      });
  });

/** Validated environment. */
export type Env = z.infer<typeof EnvSchema>;

/**
 * Validates the environment for `ConfigModule`. The error lists keys and problems, never values.
 * @param raw - `process.env`.
 * @returns The validated environment.
 * @throws `Error` naming every invalid key.
 */
export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = EnvSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  throw new Error(`Invalid configuration: ${problems.join('; ')}`);
}
