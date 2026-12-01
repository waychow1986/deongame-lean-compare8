import { Router, type Request, type Response } from 'express';
import path from 'node:path';
import type { AppContext } from './context.js';
import { sessionUserId } from './auth-routes.js';

/** 页面路由与未登录跳转（FR-007，plan.md §6.1）。 */
export function pageRoutes(ctx: AppContext, publicDir: string): Router {
  const r = Router();
  const sendPage = (res: Response, file: string) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(publicDir, file));
  };
  const open = (file: string) => (_req: Request, res: Response) => sendPage(res, file);
  const guarded = (file: string) => async (req: Request, res: Response) => {
    const uid = await sessionUserId(ctx, req);
    if (!uid) {
      res.redirect(302, '/login?notice=auth-required');
      return;
    }
    sendPage(res, file);
  };

  r.get('/', async (req, res) => {
    const uid = await sessionUserId(ctx, req);
    res.redirect(302, uid ? '/lobby' : '/login');
  });
  r.get('/login', open('login.html'));
  r.get('/register', open('register.html'));
  r.get('/lobby', guarded('lobby.html'));
  r.get('/xiangqi/:roomId', guarded('xiangqi.html'));
  r.get('/poker/:roomId', guarded('poker.html'));
  return r;
}
