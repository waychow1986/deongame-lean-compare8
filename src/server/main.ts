import { readConfig } from './config.js';
import { createPool, migrate } from './db/pool.js';
import { createServer } from './http/app.js';
import { systemClock } from './clock.js';
import { log, errFields } from './log.js';

process.on('uncaughtException', (err) => {
  log.fatal('uncaught exception', { event: 'process.uncaught', ...errFields(err) });
  process.exit(1);
});
process.on('unhandledRejection', (err) => {
  log.error('unhandled rejection', { event: 'process.unhandled_rejection', ...errFields(err) });
});

async function main(): Promise<void> {
  const cfg = readConfig();
  const db = createPool(cfg.db);
  await migrate(db);
  const srv = createServer({ db, clock: systemClock, testHooksToken: cfg.testHooksToken });
  await srv.listen(cfg.port);
  log.info('server started', { event: 'server.started', port: cfg.port, testHooks: !!cfg.testHooksToken });
  const shutdown = async (sig: string) => {
    log.info('server stopping', { event: 'server.stopping', signal: sig });
    await srv.close();
    await db.end().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  log.fatal('server failed to start', { event: 'server.start_failed', ...errFields(err) });
  process.exit(1);
});
