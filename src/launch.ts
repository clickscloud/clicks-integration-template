import {
  verifyLaunchToken,
  type ClicksKeys,
  type LaunchVerifyResult,
} from '@clickscloud/integration-sdk';
import type { Product } from './product';
import type { Reply } from './reply';
import type { Store } from './store/store';
import type { Logger } from './util';
import { renderPage, safeUrl, type PageInput } from './pages';

/** Launch tokens are accepted up to this long after `exp` (clock skew). */
export const LAUNCH_SKEW_SECONDS = 30;
const MAX_TOKEN_CHARS = 8192;

export const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

export interface LaunchDeps {
  store: Store;
  product: Product;
  keys: ClicksKeys;
  issuer: string;
  audience: string;
  allowInsecure: boolean;
  log: Logger;
  now?: () => Date;
}

const INVALID: PageInput = {
  title: 'This link has expired',
  message: 'Links from Clicks work once and only for a minute. Go back to Clicks and open the integration again.',
};

/**
 * `POST {launch_url}` with a form field `launch_token`. A valid token is an
 * EdDSA JWT from Clicks: verify it, accept its `jti` once, find the instance,
 * show a paused page while suspended, then hand the member to your integration.
 */
export class LaunchHandler {
  constructor(private readonly deps: LaunchDeps) {}

  private page(status: number, input: PageInput): Reply {
    return { status, html: renderPage(input, this.deps.allowInsecure), headers: { ...PAGE_HEADERS } };
  }

  async handle(form: URLSearchParams): Promise<Reply> {
    const token = form.get('launch_token');
    if (!token || token.length > MAX_TOKEN_CHARS) return this.page(400, INVALID);

    const verified = await this.verify(token);
    if (!verified.ok) {
      this.deps.log('launch.refused', { reason: verified.reason });
      return this.page(401, INVALID);
    }
    const claims = verified.claims;
    const inst = await this.deps.store.getInstance(claims.instance_id);
    const back = {
      backUrl: inst?.context.branding?.console_url ?? null,
      brandName: inst?.context.branding?.brand_name ?? null,
    };
    if (
      !inst ||
      inst.status !== 'active' ||
      !inst.externalId ||
      inst.context.organization_id !== claims.organization_id
    ) {
      this.deps.log('launch.refused', { reason: 'unknown_instance', instance_id: claims.instance_id });
      return this.page(404, {
        title: 'The integration isn’t available',
        message: 'This integration is not set up for this store any more. Turn it on again from Clicks.',
        ...back,
      });
    }
    if (inst.clicksState === 'suspended')
      return this.page(403, {
        title: 'The app is paused',
        message: 'This app is paused for this store. Ask your store owner to resume it in Clicks.',
        ...back,
      });

    let url: string | null = null;
    try {
      url = safeUrl(
        await this.deps.product.launchUrl(inst.externalId, {
          sub: claims.sub,
          email: claims.email,
          admin: claims.permissions.includes('admin'),
          path: claims.path,
        }),
        this.deps.allowInsecure,
      );
    } catch {
      url = null;
    }
    if (!url) {
      this.deps.log('launch.failed', { instance_id: inst.instanceId });
      return this.page(502, {
        title: 'The app didn’t answer',
        message: 'We couldn’t open the app just now. Try again in a minute.',
        ...back,
      });
    }
    this.deps.log('launch.ok', { instance_id: inst.instanceId });
    return {
      status: 303,
      headers: { ...PAGE_HEADERS, Location: url },
      html: renderPage({ title: 'Opening the app', message: 'Redirecting…' }, this.deps.allowInsecure),
    };
  }

  private async verify(token: string): Promise<LaunchVerifyResult> {
    let kid: string | undefined;
    try {
      const header = JSON.parse(Buffer.from(token.split('.')[0] ?? '', 'base64url').toString('utf8')) as {
        kid?: unknown;
      };
      kid = typeof header.kid === 'string' ? header.kid : undefined;
    } catch {
      return { ok: false, reason: 'malformed' };
    }
    let jwks;
    try {
      jwks = await this.deps.keys.forKid(kid);
    } catch {
      return { ok: false, reason: 'unknown_key' };
    }
    const now = (this.deps.now ?? (() => new Date()))();
    return verifyLaunchToken(token, {
      jwks,
      issuer: this.deps.issuer,
      audience: this.deps.audience,
      jtiStore: this.deps.store,
      // Shifting "now" back allows `exp` to be up to the skew in the past.
      now: new Date(now.getTime() - LAUNCH_SKEW_SECONDS * 1000),
    });
  }
}
