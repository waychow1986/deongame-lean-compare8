import { randomBytes } from 'node:crypto';
import { io as ioClient, type Socket } from 'socket.io-client';
import { readDbConfig } from '../../../src/server/config.js';
import { createPool, migrate, type Db } from '../../../src/server/db/pool.js';
import { createServer, type AppServer } from '../../../src/server/http/app.js';
import { systemClock } from '../../../src/server/clock.js';
import { setLogSilent } from '../../../src/server/log.js';

export interface Harness {
  base: string;
  db: Db;
  server: AppServer;
  token: string;
  created: string[];
  /** 故障注入：接下来这么多次写结算幂等记录（INSERT INTO settlements）的语句会失败，模拟数据库短暂不可用。 */
  faults: { settlementFailures: number };
  close(): Promise<void>;
}

/** 包一层连接池：事务用的连接（db.connect() 不带回调）上，写结算记录的语句按 faults 计数失败。 */
function faultyDb(db: Db, faults: { settlementFailures: number }): Db {
  return new Proxy(db, {
    get(target, prop) {
      if (prop === 'connect') {
        return (...args: unknown[]) => {
          if (args.length > 0) return (target.connect as (...a: unknown[]) => unknown)(...args);
          return target.connect().then((client) =>
            new Proxy(client, {
              get(c, k) {
                const v = Reflect.get(c, k, c);
                if (k !== 'query') return typeof v === 'function' ? v.bind(c) : v;
                return (sql: unknown, ...rest: unknown[]) => {
                  if (typeof sql === 'string' && sql.includes('INSERT INTO settlements') && faults.settlementFailures > 0) {
                    faults.settlementFailures--;
                    return Promise.reject(new Error('injected: database unavailable'));
                  }
                  return (c.query as (...a: unknown[]) => unknown)(sql, ...rest);
                };
              },
            }),
          );
        };
      }
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

/** 在进程内以随机端口启动应用，连接注入的 dev game-db。 */
export async function startHarness(opts: { botDelayFactor?: number } = {}): Promise<Harness> {
  setLogSilent(true);
  const db = createPool(readDbConfig());
  await migrate(db);
  const token = randomBytes(24).toString('hex');
  const faults = { settlementFailures: 0 };
  const server = createServer({ db: faultyDb(db, faults), clock: systemClock, testHooksToken: token, botDelayFactor: opts.botDelayFactor ?? 0 });
  const port = await server.listen(0);
  const h: Harness = {
    base: `http://127.0.0.1:${port}`,
    db,
    server,
    token,
    created: [],
    faults,
    async close() {
      for (const name of h.created) {
        await fetch(`${h.base}/api/test/users/${encodeURIComponent(name)}`, {
          method: 'DELETE',
          headers: { 'X-Test-Hooks-Token': token, 'X-Requested-With': 'deongame' },
        }).catch(() => undefined);
      }
      await server.close();
      await db.end();
    },
  };
  return h;
}

export function randomName(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = 't_';
  for (const b of randomBytes(10)) s += chars[b % chars.length];
  return s;
}

export interface ApiResult<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

/** 带 Cookie 的接口客户端（一个客户端代表一个浏览器）。 */
export class Client {
  cookie = '';
  constructor(
    public h: Harness,
    public username = randomName(),
    public password = 'pass1234',
  ) {}

  async req<T = any>(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<ApiResult<T>> {
    const headers: Record<string, string> = { 'X-Requested-With': 'deongame', ...extraHeaders };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookie) headers.Cookie = this.cookie;
    const res = await fetch(this.h.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const m = /dg_session=([^;]*)/.exec(setCookie);
      if (m) this.cookie = m[1] ? `dg_session=${m[1]}` : '';
    }
    const text = await res.text();
    let parsed: any = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* 页面等非 JSON */
    }
    return { status: res.status, body: parsed, headers: res.headers };
  }

  get = <T = any>(p: string) => this.req<T>('GET', p);
  post = <T = any>(p: string, b?: unknown) => this.req<T>('POST', p, b ?? {});
  put = <T = any>(p: string, b?: unknown) => this.req<T>('PUT', p, b ?? {});
  del = <T = any>(p: string) => this.req<T>('DELETE', p);
  hook = <T = any>(method: string, p: string, b?: unknown) => this.req<T>(method, p, b, { 'X-Test-Hooks-Token': this.h.token });

  async state(roomId: string): Promise<any> {
    const r = await this.get(`/api/rooms/${roomId}/state`);
    if (r.status !== 200) throw new Error(`state ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  }

  async register(): Promise<ApiResult> {
    const r = await this.post('/api/auth/register', { username: this.username, password: this.password, confirmPassword: this.password });
    if (r.status === 201) this.h.created.push(this.username);
    return r;
  }

  async login(): Promise<ApiResult> {
    return this.post('/api/auth/login', { username: this.username, password: this.password });
  }

  async signup(): Promise<this> {
    const r = await this.register();
    if (r.status !== 201) throw new Error(`register failed ${r.status} ${JSON.stringify(r.body)}`);
    const l = await this.login();
    if (l.status !== 200) throw new Error(`login failed ${l.status}`);
    return this;
  }

  socket(): Promise<Socket> {
    const s = ioClient(this.h.base, { path: '/socket.io', transports: ['websocket'], extraHeaders: { Cookie: this.cookie }, reconnection: false, forceNew: true });
    return new Promise((resolve, reject) => {
      s.once('connect', () => resolve(s));
      s.once('connect_error', (e) => reject(e));
    });
  }
}

/** 等待某个事件满足条件。 */
export function waitFor<T = any>(s: Socket, event: string, pred: (x: T) => boolean = () => true, ms = 8000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      s.off(event, on);
      reject(new Error(`timeout waiting for ${event}`));
    }, ms);
    const on = (x: T) => {
      if (pred(x)) {
        clearTimeout(t);
        s.off(event, on);
        resolve(x);
      }
    };
    s.on(event, on);
  });
}

export async function until<T>(fn: () => Promise<T>, pred: (x: T) => boolean, ms = 8000, step = 50): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (pred(v)) return v;
    if (Date.now() > end) throw new Error('until: timeout; last=' + JSON.stringify(v).slice(0, 500));
    await new Promise((r) => setTimeout(r, step));
  }
}
