import { Global, Logger, Module } from '@nestjs/common';
import { Pool } from 'pg';
import { AppConfig } from '../config';
import { MemoryStore } from './memory-store';
import { PG_POOL } from './pg-pool';
import { PgStore } from './pg-store';
import { PoolShutdown } from './pool-shutdown';
import { Store } from './store';

/** Provides {@link Store}: Postgres with `DATABASE_URL`, memory without it. */
@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [AppConfig],
      useFactory: (config: AppConfig): Pool | null => {
        if (!config.databaseUrl) {
          return null;
        }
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
