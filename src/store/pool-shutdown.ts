import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from './pg-pool';

/** Closes the pool when the app shuts down. */
@Injectable()
export class PoolShutdown implements OnApplicationShutdown {
  /**
   * @param pool - The pool, if any.
   */
  constructor(@Inject(PG_POOL) private readonly pool: Pool | null) {}

  /** Ends the pool. */
  async onApplicationShutdown(): Promise<void> {
    await this.pool?.end();
  }
}
