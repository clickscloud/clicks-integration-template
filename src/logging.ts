import type { Params } from 'nestjs-pino';
import type { AppConfig } from './config/app-config';

const REQUEST_IDENTITY_PATTERN = /^[A-Za-z0-9._:-]{1,200}$/;

/**
 * Structured JSON logs. Signatures, tokens, cookies and bodies are never logged; requests are
 * correlated by Clicks' `x-broker-api-request-identity` when it is sent.
 * @param config - Reads the log level.
 * @returns nestjs-pino options.
 */
export function loggerOptions(config: AppConfig): Params {
  return {
    pinoHttp: {
      level: config.logLevel,
      redact: {
        paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-clicks-signature"]', 'req.body'],
        remove: true,
      },
      genReqId: (request) => {
        const identity = request.headers['x-broker-api-request-identity'];
        return typeof identity === 'string' && REQUEST_IDENTITY_PATTERN.test(identity) ? identity : crypto.randomUUID();
      },
    },
  };
}
