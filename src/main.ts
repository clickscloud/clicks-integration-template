import { createApp } from './app';
import { loadConfig } from './config';
import { DemoProduct } from './product';
import { MemoryStore } from './store/memory-store';
import { PgStore } from './store/pg-store';
import { jsonLogger } from './util';

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const store = config.databaseUrl
    ? await PgStore.connect(config.databaseUrl, (err) => jsonLogger('db.idle_error', { error: err.name }))
    : new MemoryStore();
  if (!config.databaseUrl) jsonLogger('store.memory', { note: 'state is lost on restart' });
  // Replace DemoProduct with your own implementation of Product.
  const app = createApp(config, store, new DemoProduct(config.appUrl), { log: jsonLogger });
  app.server.listen(config.port, () =>
    jsonLogger('listening', { port: config.port, environment: config.environment }),
  );
  app.startUsageSchedule();

  const shutdown = (signal: string) => {
    jsonLogger('shutdown', { signal });
    app.stop();
    app.server.close();
    void store.close().finally(() => process.exit(0));
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  jsonLogger('fatal', { error: err instanceof Error ? err.message : 'unknown' });
  process.exit(1);
});
