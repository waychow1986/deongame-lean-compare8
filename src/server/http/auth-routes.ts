import { Router, type NextFunction, type Request, type Response } from 'express';
import type { AppContext } from './context.js';
import { ApiError, unauthenticated } from './errors.js';
import { LoginBody, RegisterBody, parse } from './contract.js';
import { validateRegistration } from '../auth/validate.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { SESSION_COOKIE, SESSION_DAYS } from '../auth/session.js';
import { createUser, findUserByName, getUser, toUser } from '../db/users.js';
import { createSession, deleteSession, findSessionUser } from '../db/sessions.js';
import type { User } from './contract-types.js';
import { log } from '../log.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: User;
  }
}

// 口令错误时也做一次等价的哈希比较，避免按耗时区分“用户不存在”与“口令错误”
const DUMMY_HASH_PROMISE = hashPassword('dummy-password-for-timing');

export function sessionUserId(ctx: AppContext, req: Request): Promise<number | null> {
  const token = req.cookies?.[SESSION_COOKIE];
  if (typeof token !== 'string' || !token) return Promise.resolve(null);
  return findSessionUser(ctx.db, token, ctx.clock.now());
}

/** /api/* 鉴权：缺失或失效返回 401 UNAUTHENTICATED。 */
export function requireUser(ctx: AppContext) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const uid = await sessionUserId(ctx, req);
    if (!uid) throw unauthenticated();
    const user = await getUser(ctx.db, uid);
    if (!user) throw unauthenticated();
    req.user = user;
    next();
  };
}

/** 改变状态的请求必须带 X-Requested-With: deongame（D-4）。 */
export function requireCsrfHeader(req: Request, _res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (req.get('x-requested-with') !== 'deongame') {
    throw new ApiError(403, 'CSRF_REJECTED', '请求被拒绝，请刷新页面后重试');
  }
  next();
}

export function authRoutes(ctx: AppContext): Router {
  const r = Router();

  r.post('/auth/register', async (req, res) => {
    const body = parse(RegisterBody, req.body);
    const fields = validateRegistration(body);
    if (Object.keys(fields).length > 0) {
      throw new ApiError(400, 'VALIDATION_FAILED', Object.values(fields)[0], { fields });
    }
    const user = await createUser(ctx.db, body.username, await hashPassword(body.password));
    if (!user) {
      const msg = '这个用户名已被占用';
      throw new ApiError(409, 'USERNAME_TAKEN', msg, { fields: { username: msg } });
    }
    log.info('user registered', { event: 'auth.registered', userId: user.id });
    res.status(201).json({ user });
  });

  r.post('/auth/login', async (req, res) => {
    const body = parse(LoginBody, req.body);
    const username = body.username.trim();
    if (!username || !body.password) throw new ApiError(400, 'MISSING_FIELDS', '请填写用户名和密码');
    const row = await findUserByName(ctx.db, username);
    const ok = row
      ? await verifyPassword(body.password, row.password_hash)
      : (await verifyPassword(body.password, await DUMMY_HASH_PROMISE), false);
    if (!row || !ok) {
      log.info('login rejected', { event: 'auth.login_rejected' });
      throw new ApiError(401, 'INVALID_CREDENTIALS', '用户名或密码错误');
    }
    const user = toUser(row);
    const s = await createSession(ctx.db, user.id, ctx.clock.now());
    // 另一处的登录被顶替：断开它的实时连接，对局中按掉线处理（A-02）
    ctx.hub.endSessions(user.id, 'replaced');
    res.cookie(SESSION_COOKIE, s.token, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_DAYS * 86400_000,
    });
    log.info('user logged in', { event: 'auth.login', userId: user.id });
    res.json({ user });
  });

  r.post('/auth/logout', async (req, res) => {
    const token = req.cookies?.[SESSION_COOKIE];
    if (typeof token === 'string' && token) {
      const uid = await findSessionUser(ctx.db, token, ctx.clock.now());
      await deleteSession(ctx.db, token);
      if (uid) {
        ctx.hub.endSessions(uid, 'logged-out');
        log.info('user logged out', { event: 'auth.logout', userId: uid });
      }
    }
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
    res.status(204).end();
  });

  r.get('/me', requireUser(ctx), (req, res) => {
    const user = req.user!;
    res.json({ user, currentRoom: ctx.registry.currentRoomRef(user.id) });
  });

  return r;
}
