import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.schema';

const base = {
  PUBLIC_URL: 'https://app.example.com/',
  APP_URL: 'https://app.example.com',
  CLICKS_ENVIRONMENT: 'dev',
  CLICKS_API_URL: 'https://api-dev.clickscloud.io',
  APP_KEY_ID: 'k1',
  APP_SIGNING_KEY: 'pem',
  DATA_KEY: Buffer.alloc(32).toString('base64'),
};

describe('validateEnv', () => {
  it('applies defaults and trims trailing slashes', () => {
    const env = validateEnv(base);
    expect([env.PORT, env.PUBLIC_URL, env.ALLOW_INSECURE, env.USAGE_PUSH_INTERVAL_MINUTES]).toEqual([
      8080,
      'https://app.example.com',
      false,
      60,
    ]);
  });

  it('requires https unless insecure is allowed', () => {
    const insecure = { ...base, CLICKS_API_URL: 'http://127.0.0.1:31900' };
    expect(() => validateEnv(insecure)).toThrow('CLICKS_API_URL: must be https');
    expect(validateEnv({ ...insecure, ALLOW_INSECURE: 'true' }).ALLOW_INSECURE).toBe(true);
  });

  it('lists keys, never values', () => {
    const attempt = () => validateEnv({ ...base, APP_SIGNING_KEY: '', DATA_KEY: 'c2VjcmV0' });
    expect(attempt).toThrow(/APP_SIGNING_KEY.*DATA_KEY/);
    expect(attempt).not.toThrow(/c2VjcmV0/);
  });
});
