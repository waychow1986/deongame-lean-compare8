import pg from 'pg';
import type { DbConfig } from '../config.js';
import { SCHEMA_SQL } from './schema.js';
import { log, errFields } from '../log.js';

export type Db = pg.Pool;

export function createPool(cfg: DbConfig): Db {
  const pool = new pg.Pool({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    ssl: cfg.ssl ? { rejectUnauthorized: true } : false,
    max: 10,
    connectionTimeoutMillis: 10000,
  });
  pool.on('error', (err) => log.warn('db pool error', { event: 'db.pool_error', ...errFields(err) }));
  return pool;
}

export async function migrate(db: Db): Promise<void> {
  // 多个进程（例如集成测试与开发服务）同时建表时用咨询锁串行
  const client = await db.connect();
  try {
    await client.query('SELECT pg_advisory_lock(80420261)');
    await client.query(SCHEMA_SQL);
  } finally {
    await client.query('SELECT pg_advisory_unlock(80420261)').catch(() => undefined);
    client.release();
  }
}

export async function withTx<T>(db: Db, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}
