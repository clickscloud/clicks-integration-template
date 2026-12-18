import { Injectable, Logger } from '@nestjs/common';
import type { LaunchClaims } from '@clickscloud/integration-sdk';
import { ClicksIntegrationService } from '@clickscloud/integration-sdk-nestjs';
import { AppConfig } from '../config/app-config';
import { Product } from '../product/product';
import { Store } from '../store/store';
import { type PageInput, renderPage, safeUrl } from './launch-page';

/** Security headers of every launch page. */
export const PAGE_HEADERS: Readonly<Record<string, string>> = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

/** What the launch route answers. */
export interface LaunchPage {
  /** HTTP status. */
  status: number;
  /** HTML body. */
  html: string;
  /** Where to redirect, on success. */
  location?: string;
}

const EXPIRED: PageInput = {
  title: 'This link has expired',
  message: 'Links from Clicks work once and only for a minute. Go back to Clicks and open the integration again.',
};

/**
 * Signs a member in from Clicks: verifies the launch token once, finds the instance, shows a
 * paused page while it is suspended, then hands the member to your app.
 */
@Injectable()
export class LaunchService {
  private readonly logger = new Logger(LaunchService.name);

  /**
   * @param integration - Verifies launch tokens.
   * @param store - Finds the instance.
   * @param product - Builds the app URL.
   * @param config - Reads `allowInsecure`.
   */
  constructor(
    private readonly integration: ClicksIntegrationService,
    private readonly store: Store,
    private readonly product: Product,
    private readonly config: AppConfig,
  ) {}

  /**
   * Handles a launch.
   * @param token - The `launch_token` form field.
   * @returns The page to answer with.
   */
  async open(token: string | undefined): Promise<LaunchPage> {
    const verified = await this.integration.launch.verify(token ?? '');
    if (!verified.ok) {
      this.logger.warn({ reason: verified.error.code }, 'launch refused');
      return this.page(401, EXPIRED);
    }
    return this.signIn(verified.claims);
  }

  private async signIn(claims: LaunchClaims): Promise<LaunchPage> {
    const instance = await this.store.getInstance(claims.instance_id);
    const back = {
      backUrl: instance?.context.branding?.console_url ?? null,
      brandName: instance?.context.branding?.brand_name ?? null,
    };
    if (
      !instance?.externalId ||
      instance.status !== 'active' ||
      instance.context.organization_id !== claims.organization_id
    ) {
      this.logger.warn({ instanceId: claims.instance_id }, 'launch for an unknown instance');
      return this.page(404, {
        title: 'The integration isn’t available',
        message: 'This integration is not set up for this store any more. Turn it on again from Clicks.',
        ...back,
      });
    }
    if (instance.clicksState === 'suspended')
      return this.page(403, {
        title: 'The app is paused',
        message: 'This app is paused for this store. Ask your store owner to resume it in Clicks.',
        ...back,
      });

    const location = await this.appUrl(instance.externalId, claims);
    if (!location) {
      this.logger.error({ instanceId: instance.instanceId }, 'launch URL failed');
      return this.page(502, {
        title: 'The app didn’t answer',
        message: 'We couldn’t open the app just now. Try again in a minute.',
        ...back,
      });
    }
    this.logger.log({ instanceId: instance.instanceId }, 'launch ok');
    return { ...this.page(303, { title: 'Opening the app', message: 'Redirecting…' }), location };
  }

  private async appUrl(externalId: string, claims: LaunchClaims): Promise<string | null> {
    try {
      const url = await this.product.launchUrl(externalId, {
        sub: claims.sub,
        email: claims.email,
        admin: claims.permissions.includes('admin'),
        path: claims.path,
      });
      return safeUrl(url, this.config.allowInsecure);
    } catch {
      return null;
    }
  }

  private page(status: number, input: PageInput): LaunchPage {
    return { status, html: renderPage(input, this.config.allowInsecure) };
  }
}
