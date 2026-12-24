import { Inject, Injectable, Logger } from '@nestjs/common';
import { type Catalog, ClicksApiError, type UsageReport, usageReport } from '@clickscloud/integration-sdk';
import { ClicksIntegrationService } from '@clickscloud/integration-sdk-nestjs';
import { CATALOG } from '../catalog';
import { Product } from '../product';
import { Store } from '../store';
import type { InstanceRecord } from '../store';

const HOUR_MS = 3_600_000;
const PREVIOUS_MONTH_WINDOW_MS = 48 * HOUR_MS;
const DEPROVISIONED_WINDOW_MS = 24 * HOUR_MS;

/** Outcome of one push. */
export interface PushSummary {
  /** Reports sent. */
  sent: number;
  /** Reports Clicks accepted. */
  accepted: number;
  /** Reports Clicks rejected; fix the cause before they are sent again. */
  rejected: number;
  /** Instances whose totals could not be read, plus reports that could not be delivered. */
  failed: number;
}

/** Test seam for the current time. */
export const USAGE_CLOCK = Symbol('USAGE_CLOCK');

/**
 * Pushes every live instance's running totals to Clicks: the month's running total for `sum`
 * meters and the current value for `max` meters. During the first 48 hours of a month the
 * previous month's final total goes too. Reports are keyed per instance, meter, month and hour,
 * so a re-run within the hour changes nothing on the Clicks side.
 */
@Injectable()
export class UsageService {
  private readonly logger = new Logger(UsageService.name);

  private running: Promise<PushSummary> | null = null;

  /**
   * @param integration - Sends the signed reports.
   * @param store - Lists instances.
   * @param product - Reads the totals.
   * @param catalog - Finds each plan's meters.
   * @param clock - The current time.
   */
  constructor(
    private readonly integration: ClicksIntegrationService,
    private readonly store: Store,
    private readonly product: Product,
    @Inject(CATALOG) private readonly catalog: Catalog,
    @Inject(USAGE_CLOCK) private readonly clock: () => Date,
  ) {}

  /**
   * Runs one push; concurrent callers share the run in progress.
   * @returns What was sent and how Clicks answered.
   */
  push(): Promise<PushSummary> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<PushSummary> {
    const now = this.clock();
    const instances = await this.store.listUsageInstances(new Date(now.getTime() - DEPROVISIONED_WINDOW_MS));
    const summary: PushSummary = { sent: 0, accepted: 0, rejected: 0, failed: 0 };
    const reports: UsageReport[] = [];
    // eslint-disable-next-line no-restricted-syntax -- instances are read one at a time to spare the product API
    for (const instance of instances) {
      try {
        // eslint-disable-next-line no-await-in-loop -- see above
        reports.push(...(await this.reportsFor(instance, now)));
      } catch {
        summary.failed += 1;
        this.logger.warn({ instanceId: instance.instanceId }, 'usage totals unavailable');
      }
    }
    if (reports.length) {
      await this.send(reports, summary);
    }
    this.logger.log(summary, 'usage pushed');
    return summary;
  }

  private async reportsFor(instance: InstanceRecord, now: Date): Promise<UsageReport[]> {
    const meters = this.metersOf(instance);
    if (!meters.length || !instance.externalId) return [];
    const totals = await this.product.usage(instance.externalId);
    const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const includePreviousMonth = now.getTime() - monthStart < PREVIOUS_MONTH_WINDOW_MS;
    const previousMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    return meters.flatMap((meter) => {
      const value = totals[meter];
      if (value === undefined) return [];
      const current = usageReport({ instanceId: instance.instanceId, meter, value, asOf: now });
      if (!includePreviousMonth) return [current];
      return [current, usageReport({ instanceId: instance.instanceId, meter, value, asOf: now, month: previousMonth })];
    });
  }

  private metersOf(instance: InstanceRecord): string[] {
    const plan = this.catalog.services
      .find((service) => service.id === instance.serviceId)
      ?.plans.find((candidate) => candidate.id === instance.planId);
    return (plan?.metadata?.clicks?.meters ?? []).map((meter) => meter.key);
  }

  private async send(reports: UsageReport[], summary: PushSummary): Promise<void> {
    /* eslint-disable no-param-reassign -- fills in the run's summary */
    summary.sent = reports.length;
    try {
      const outcome = await this.integration.usage.report(reports);
      summary.accepted = outcome.accepted;
      summary.rejected = outcome.rejected;
      outcome.results
        .filter((item) => item.status === 'rejected')
        .forEach((result) => {
          this.logger.warn(
            { instanceId: result.instance_id, meter: result.meter, reason: result.reason },
            'usage rejected',
          );
        });
    } catch (error) {
      summary.failed += reports.length;
      const status = ClicksApiError.isInstance(error) ? error.status : undefined;
      this.logger.error(
        { status, code: ClicksApiError.isInstance(error) ? error.code : 'unknown' },
        'usage push failed',
      );
    }
    /* eslint-enable no-param-reassign */
  }
}
