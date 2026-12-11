import * as http from 'http';
import {
  HEADER_API_VERSION,
  HEADER_REQUEST_IDENTITY,
  OSB_API_VERSION,
  type ClicksRequestVerifier,
} from '@clickscloud/integration-sdk';
import type { LaunchHandler } from './launch';
import type { OsbHandlers } from './osb';
import { osbError, ok, type Reply } from './reply';
import type { Store } from './store/store';
import type { UsagePusher } from './usage';
import type { Logger } from './util';

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_FORM_BYTES = 16 * 1024;
const REQUEST_IDENTITY_RE = /^[A-Za-z0-9._:-]{1,200}$/;

const INSTANCE_ROUTE =
  /^\/v2\/service_instances\/([^/]+)(?:\/(last_operation|clicks_state)|\/service_bindings\/([^/]+)(\/last_operation)?)?$/;

export interface ServerDeps {
  osb: OsbHandlers;
  launch: LaunchHandler;
  usage: UsagePusher;
  auth: ClicksRequestVerifier;
  store: Store;
  log: Logger;
}

class BodyTooLarge extends Error {}

function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new BodyTooLarge());
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseJson(raw: Buffer): { ok: true; value: unknown } | { ok: false } {
  if (!raw.length) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(raw.toString('utf8')) };
  } catch {
    return { ok: false };
  }
}

function decodeId(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

const methodNotAllowed = (allow: string): Reply => ({
  ...osbError(405, 'MethodNotAllowed', `Allowed: ${allow}`),
  headers: { Allow: allow },
});

/**
 * The HTTP surface: `/v2/*` (OSB, signed), `POST /clicks/launch`,
 * `POST /clicks/usage/push` (signed, on-demand push) and `GET /health`.
 */
export function createServer(deps: ServerDeps): http.Server {
  return http.createServer((req, res) => {
    const started = Date.now();
    const identityHeader = req.headers[HEADER_REQUEST_IDENTITY];
    const identity =
      typeof identityHeader === 'string' && REQUEST_IDENTITY_RE.test(identityHeader) ? identityHeader : null;
    const rawUrl = req.url ?? '/';
    let url = new URL('http://app.invalid/');
    let handled: Promise<Reply>;
    try {
      url = new URL(rawUrl, 'http://app.invalid');
      handled = route(deps, req, rawUrl, url);
    } catch {
      handled = Promise.resolve(osbError(400, 'BadRequest', 'Malformed URL'));
    }

    handled
      .catch((err: unknown) => {
        if (err instanceof BodyTooLarge) return osbError(413, 'PayloadTooLarge', 'Request body too large');
        deps.log('request.error', {
          path: url.pathname,
          request_identity: identity,
          error: err instanceof Error ? err.name : 'unknown',
        });
        return osbError(500, 'InternalError', 'Unexpected error');
      })
      .then((reply) => {
        const headers: Record<string, string> = { 'Cache-Control': 'no-store', ...reply.headers };
        // Echo the request identity so Clicks can match its logs to yours.
        if (identity) headers['X-Broker-API-Request-Identity'] = identity;
        let payload = '';
        if (reply.html !== undefined) {
          headers['Content-Type'] ??= 'text/html; charset=utf-8';
          payload = reply.html;
        } else if (reply.json !== undefined) {
          headers['Content-Type'] = 'application/json; charset=utf-8';
          payload = JSON.stringify(reply.json);
        }
        res.writeHead(reply.status, headers);
        res.end(payload);
        deps.log('request', {
          method: req.method,
          path: url.pathname,
          status: reply.status,
          ms: Date.now() - started,
          request_identity: identity,
        });
      })
      .catch(() => res.destroy());
  });
}

async function route(deps: ServerDeps, req: http.IncomingMessage, rawUrl: string, url: URL): Promise<Reply> {
  const method = req.method ?? 'GET';
  const path = url.pathname;

  if (path === '/health' && method === 'GET') {
    try {
      await deps.store.ping();
      return ok({ status: 'ok' });
    } catch {
      return osbError(503, 'Unavailable', 'Database unreachable');
    }
  }

  if (path === '/clicks/launch') {
    if (method !== 'POST') return methodNotAllowed('POST');
    const raw = await readBody(req, MAX_FORM_BYTES);
    return deps.launch.handle(new URLSearchParams(raw.toString('utf8')));
  }

  if (!path.startsWith('/v2/') && path !== '/clicks/usage/push') return osbError(404, 'NotFound', 'No such route');

  const rawBody = await readBody(req, MAX_BODY_BYTES);
  const auth = await deps.auth.verify({ headers: req.headers, method, pathAndQuery: rawUrl, rawBody });
  if (!auth.ok) return osbError(401, 'Unauthorized', auth.description);

  if (path === '/clicks/usage/push') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return ok(await deps.usage.push());
  }

  if (req.headers[HEADER_API_VERSION] !== OSB_API_VERSION)
    return osbError(412, 'PreconditionFailed', `X-Broker-API-Version ${OSB_API_VERSION} is required`);

  if (path === '/v2/catalog') return method === 'GET' ? deps.osb.catalog() : methodNotAllowed('GET');

  const m = INSTANCE_ROUTE.exec(path);
  if (!m) return osbError(404, 'NotFound', 'No such route');
  const instanceId = decodeId(m[1]);
  const bindingId = m[3] !== undefined ? decodeId(m[3]) : undefined;
  if (instanceId === null || bindingId === null) return osbError(400, 'BadRequest', 'Malformed id');

  const withBody = (fn: (body: unknown) => Promise<Reply>) => {
    const parsed = parseJson(rawBody);
    return parsed.ok ? fn(parsed.value) : Promise.resolve(osbError(400, 'BadRequest', 'Body must be JSON'));
  };

  if (bindingId !== undefined) {
    if (m[4]) return method === 'GET' ? deps.osb.bindingLastOperation(instanceId, bindingId) : methodNotAllowed('GET');
    switch (method) {
      case 'PUT':
        return withBody((b) => deps.osb.bind(instanceId, bindingId, b));
      case 'GET':
        return deps.osb.getBinding(instanceId, bindingId);
      case 'DELETE':
        return deps.osb.unbind(instanceId, bindingId);
      default:
        return methodNotAllowed('PUT, GET, DELETE');
    }
  }
  if (m[2] === 'last_operation')
    return method === 'GET' ? deps.osb.lastOperation(instanceId) : methodNotAllowed('GET');
  if (m[2] === 'clicks_state')
    return method === 'PUT' ? withBody((b) => deps.osb.setState(instanceId, b)) : methodNotAllowed('PUT');

  switch (method) {
    case 'PUT':
      return withBody((b) => deps.osb.provision(instanceId, b));
    case 'PATCH':
      return withBody((b) => deps.osb.update(instanceId, b));
    case 'DELETE':
      return deps.osb.deprovision(instanceId);
    case 'GET':
      return deps.osb.getInstance(instanceId);
    default:
      return methodNotAllowed('PUT, PATCH, DELETE, GET');
  }
}
