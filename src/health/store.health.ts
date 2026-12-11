import { Injectable } from '@nestjs/common';
import { HealthIndicatorService, type HealthIndicatorResult } from '@nestjs/terminus';
import { Store } from '../store/store';

/** Reports whether the store answers. */
@Injectable()
export class StoreHealthIndicator {
  /**
   * @param indicators - Terminus result builder.
   * @param store - The store to ping.
   */
  constructor(
    private readonly indicators: HealthIndicatorService,
    private readonly store: Store,
  ) {}

  /**
   * Pings the store.
   * @param key - Name in the health response.
   * @returns Up or down.
   */
  async check(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.indicators.check(key);
    try {
      await this.store.ping();
      return indicator.up();
    } catch {
      return indicator.down({ message: 'Store unreachable' });
    }
  }
}
