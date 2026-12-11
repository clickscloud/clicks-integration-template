import { Global, Inject, Injectable, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { AppConfig } from '../config/app-config';
import { MemoryStore } from './memory-store';
import { PgStore } from './pg-store';
import { Store } from './store';

/** Injection token of the `pg` pool, or `null` without `DATABASE_URL`. */
const PG_POOL = Symbol('PG_POOL');

/** Closes the pool when the app shuts down. */
@Injectable()
class PoolShutdown implements OnApplicationShutdown {
  /**
   * @param pool - The pool, if any.
   */
  constructor(@Inject(PG_POOL) private readonly pool: Pool | null) {}

  /** Ends the pool. */
  async onApplicationShutdown(): Promise<void> {
    await this.pool?.end();
  }
}

/** Provides {@link Store}: Postgres with `DATABASE_URL`, memory without it. */
@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [AppConfig],
      useFactory: (config: AppConfig): Pool | null => {
        if (!config.databaseUrl) return null;
        const pool = new Pool({ connectionString: config.databaseUrl, max: 10 });
        const logger = new Logger('PgPool');
        pool.on('error', (error) => {
          logger.error({ error: error.name }, 'idle client error');
        });
        return pool;
      },
    },
    {
      provide: Store,
      inject: [PG_POOL],
      useFactory: async (pool: Pool | null): Promise<Store> => {
        if (!pool) {
          new Logger('Store').warn('No DATABASE_URL: state is kept in memory and lost on restart');
          return new MemoryStore();
        }
        const store = new PgStore(pool);
        await store.migrate();
        return store;
      },
    },
    PoolShutdown,
  ],
  exports: [Store],
})
export class StoreModule {}
