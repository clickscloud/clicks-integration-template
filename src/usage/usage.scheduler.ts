import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { AppConfig } from '../config/app-config';
import { UsageService } from './usage.service';

const INTERVAL_NAME = 'usage-push';

/** Pushes usage every `USAGE_PUSH_INTERVAL_MINUTES` (off when 0). */
@Injectable()
export class UsageScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(UsageScheduler.name);

  /**
   * @param usage - Runs the push.
   * @param config - Reads the interval.
   * @param scheduler - Owns the interval, so it is cleared at shutdown.
   */
  constructor(
    private readonly usage: UsageService,
    private readonly config: AppConfig,
    private readonly scheduler: SchedulerRegistry,
  ) {}

  /** Starts the interval. */
  onApplicationBootstrap(): void {
    const minutes = this.config.usagePushIntervalMinutes;
    if (!minutes) return;
    const interval = setInterval(() => {
      this.usage.push().catch(() => {
        this.logger.error('scheduled usage push failed');
      });
    }, minutes * 60_000);
    interval.unref();
    this.scheduler.addInterval(INTERVAL_NAME, interval);
  }
}
