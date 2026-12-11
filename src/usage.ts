import {
  UsageResponseSchema,
  signRequest,
  type OsbCatalog,
  type SignatureScope,
  type SigningKey,
  type UsageReport,
} from '@clickscloud/integration-sdk';
import type { Product } from './product';
import type { Store } from './store/store';
import type { Logger } from './util';

const MAX_REPORTS_PER_CALL = 100;
/** Final totals for last month go out during the first 48 h of a month. */
const PREVIOUS_MONTH_WINDOW_MS = 48 * 3600 * 1000;
/** Usage is still accepted for 24 h after a deprovision. */
const DEPROVISIONED_WINDOW_MS = 24 * 3600 * 1000;
const MAX_RETRY_AFTER_S = 60;

export interface UsagePushDeps {
  store: Store;
  product: Product;
  catalog: OsbCatalog;
  clicksApiUrl: string;
  scope: SignatureScope;
  key: SigningKey;
  log: Logger;
  now?: () => Date;
}

export interface PushSummary {
  sent: number;
  accepted: number;
  rejected: number;
  failed: number;
}

const iso = (d: Date) => d.toISOString().replace('.000Z', 'Z');

/**
 * Pushes the running totals of every live instance to Clicks
 * (`POST /broker/v1/usage`, signed). For `sum` meters send the month's running
 * total, for `max` meters the current value. Keys are per instance, meter,
 * month and hour, so a re-run within the hour changes nothing on the Clicks side.
 */
export class UsagePusher {
  private running: Promise<PushSummary> | null = null;

  constructor(private readonly deps: UsagePushDeps) {}

  /** One push; concurrent callers share the run in progress. */
  push(): Promise<PushSummary> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<PushSummary> {
    const now = (this.deps.now ?? (() => new Date()))();
    const asOf = new Date(now);
    asOf.setUTCMinutes(0, 0, 0);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const instances = await this.deps.store.listUsageInstances(new Date(now.getTime() - DEPROVISIONED_WINDOW_MS));
    const summary: PushSummary = { sent: 0, accepted: 0, rejected: 0, failed: 0 };
    const reports: UsageReport[] = [];
    for (const inst of instances) {
      const plan = this.deps.catalog.services
        .find((s) => s.id === inst.serviceId)
        ?.plans.find((p) => p.id === inst.planId);
      const meters = plan?.metadata?.clicks?.meters ?? [];
      if (!meters.length || !inst.externalId) continue;
      try {
        const totals = await this.deps.product.usage(inst.externalId);
        for (const m of meters) {
          const value = totals[m.key];
          if (value === undefined) continue;
          reports.push(this.report(inst.instanceId, m.key, value, monthStart, asOf));
          if (now.getTime() - monthStart.getTime() < PREVIOUS_MONTH_WINDOW_MS) {
            // The final total of last month is whatever the product still reports for it.
            const prev = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() - 1, 1));
            reports.push(this.report(inst.instanceId, m.key, value, prev, asOf));
          }
        }
      } catch {
        summary.failed++;
        this.deps.log('usage.product_error', { instance_id: inst.instanceId });
      }
    }
    for (let i = 0; i < reports.length; i += MAX_REPORTS_PER_CALL) {
      const batch = reports.slice(i, i + MAX_REPORTS_PER_CALL);
      const res = await this.send(batch);
      summary.sent += batch.length;
      summary.accepted += res.accepted;
      summary.rejected += res.rejected;
      if (res.failed) summary.failed += batch.length;
    }
    this.deps.log('usage.pushed', { ...summary });
    return summary;
  }

  private report(instanceId: string, meter: string, value: string, start: Date, asOf: Date): UsageReport {
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    const as = asOf < start ? start : asOf;
    return {
      instance_id: instanceId,
      meter,
      period_start: iso(start),
      period_end: iso(end),
      value,
      as_of: iso(as),
      idempotency_key: `${instanceId}:${meter}:${start.toISOString().slice(0, 7)}:${as.toISOString().slice(0, 13)}`,
    };
  }

  private async send(reports: UsageReport[], attempt = 0): Promise<{ accepted: number; rejected: number; failed: boolean }> {
    const path = '/broker/v1/usage';
    const body = JSON.stringify({ reports });
    let res: Response;
    try {
      res = await fetch(`${this.deps.clicksApiUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...signRequest({ key: this.deps.key, scope: this.deps.scope, method: 'POST', pathAndQuery: path, body }),
        },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      this.deps.log('usage.network_error');
      return { accepted: 0, rejected: 0, failed: true };
    }
    if ((res.status === 429 || res.status === 503) && attempt < 2) {
      const wait = Math.min(Number(res.headers.get('retry-after')) || 5, MAX_RETRY_AFTER_S);
      await new Promise((r) => setTimeout(r, wait * 1000));
      return this.send(reports, attempt + 1);
    }
    if (res.status !== 200) {
      this.deps.log('usage.refused', { status: res.status });
      return { accepted: 0, rejected: 0, failed: true };
    }
    const parsed = UsageResponseSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) return { accepted: 0, rejected: 0, failed: true };
    let accepted = 0;
    let rejected = 0;
    for (const r of parsed.data.results) {
      if (r.status === 'accepted') accepted++;
      else {
        rejected++;
        // Fix the cause before resending; a rejected record is never retried as-is.
        this.deps.log('usage.rejected', { instance_id: r.instance_id, meter: r.meter, reason: r.reason });
      }
    }
    return { accepted, rejected, failed: false };
  }
}
