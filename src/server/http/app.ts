import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createHttpServer, type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from '../db/pool.js';
import type { Clock } from '../clock.js';
import { ApiError, errorBody } from './errors.js';
import { log, errFields } from '../log.js';
import { RoomRegistry } from '../rooms/registry.js';
import { nullHub } from '../rooms/types.js';
import { attachRealtime } from '../realtime/socket.js';
import type { AppContext } from './context.js';
import { authRoutes, requireCsrfHeader } from './auth-routes.js';
import { pageRoutes } from './pages.js';
import { roomRoutes } from './room-routes.js';
import { xiangqiRoutes } from './xiangqi-routes.js';
import { pokerRoutes } from './poker-routes.js';
import { testHookRoutes } from './test-hooks.js';

export interface ServerDeps {
  db: Db;
  clock: Clock;
  testHooksToken: string | null;
  /** 电脑思考延迟倍率（测试可设为 0）。 */
  botDelayFactor?: number;
}

export interface AppServer {
  http: Server;
  ctx: AppContext;
  listen(port: number): Promise<number>;
  close(): Promise<void>;
}

const here = path.dirname(fileURLToPath(import.meta.url));
// 源码（src/server/http）与构建产物（dist/server/http）到仓库根目录的层级相同
export const PUBLIC_DIR = path.resolve(here, '../../../public');

export function createServer(deps: ServerDeps): AppServer {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  app.use(express.json({ limit: '32kb' }));
  app.use(cookieParser());

  const http = createHttpServer(app);
  const registry = new RoomRegistry({ clock: deps.clock, db: deps.db, hub: nullHub, botDelayFactor: deps.botDelayFactor });
  const { io, hub } = attachRealtime(http, deps.db, deps.clock, registry);
  registry.hub = hub;
  const ctx: AppContext = { db: deps.db, clock: deps.clock, hub, registry, testHooksToken: deps.testHooksToken };

  app.get('/healthz', async (_req, res) => {
    try {
      await deps.db.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'db-unavailable' });
    }
  });

  app.use('/css', express.static(path.join(PUBLIC_DIR, 'css'), { maxAge: '1h' }));
  app.use('/js', express.static(path.join(PUBLIC_DIR, 'js'), { maxAge: '5m' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', requireCsrfHeader);
  if (deps.testHooksToken) app.use('/api/test', testHookRoutes(ctx, deps.testHooksToken));
  app.use('/api', authRoutes(ctx));
  app.use('/api', roomRoutes(ctx));
  app.use('/api', xiangqiRoutes(ctx));
  app.use('/api', pokerRoutes(ctx));
  app.use('/api', (_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', '接口不存在')));
  app.use(pageRoutes(ctx, PUBLIC_DIR));

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    if (err instanceof ApiError) {
      res.status(err.status).json(errorBody(err));
      return;
    }
    const e = err as { type?: string };
    if (e && e.type === 'entity.parse.failed') {
      res.status(400).json(errorBody(new ApiError(400, 'VALIDATION_FAILED', '请求格式不正确', { fields: {} })));
      return;
    }
    log.error('unexpected error', { event: 'http.unexpected', path: req.path, ...errFields(err) });
    res.status(500).json(errorBody(new ApiError(500, 'INTERNAL', '服务器出了点问题，请稍后再试')));
  });

  return {
    http,
    ctx,
    listen(port: number) {
      return new Promise<number>((resolve) => {
        http.listen(port, () => {
          const a = http.address();
          resolve(typeof a === 'object' && a ? a.port : port);
        });
      });
    },
    async close() {
      registry.dispose();
      await io.close().catch(() => undefined);
      await new Promise<void>((resolve) => {
        http.close(() => resolve());
        http.closeAllConnections?.();
      });
    },
  };
}
