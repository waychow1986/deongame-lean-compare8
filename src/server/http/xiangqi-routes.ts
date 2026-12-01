import { Router } from 'express';
import type { AppContext } from './context.js';
import { requireUser } from './auth-routes.js';
import { MoveBody, parse } from './contract.js';
import { ApiError } from './errors.js';
import { XiangqiRoom } from '../rooms/xiangqi-room.js';

/** 象棋走棋、认输、再来一局（plan.md §4.5）。 */
export function xiangqiRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use('/rooms/:roomId/xiangqi', requireUser(ctx));

  const room = (userId: number, roomId: string): XiangqiRoom => {
    const rm = ctx.registry.requireMember(userId, roomId);
    if (!(rm instanceof XiangqiRoom)) throw new ApiError(409, 'WRONG_GAME', '不是象棋房间');
    return rm;
  };

  r.post('/rooms/:roomId/xiangqi/moves', async (req, res) => {
    const body = parse(MoveBody, req.body);
    const uid = req.user!.id;
    const rm = room(uid, String(req.params.roomId));
    await ctx.registry.run(rm.id, () => rm.move(uid, body.from, body.to, body.moveNumber));
    res.json(rm.state(uid));
  });

  r.post('/rooms/:roomId/xiangqi/resign', async (req, res) => {
    const uid = req.user!.id;
    const rm = room(uid, String(req.params.roomId));
    await ctx.registry.run(rm.id, () => rm.resign(uid));
    res.json(rm.state(uid));
  });

  r.post('/rooms/:roomId/xiangqi/rematch', async (req, res) => {
    const uid = req.user!.id;
    const rm = room(uid, String(req.params.roomId));
    await ctx.registry.run(rm.id, () => rm.requestRematch(uid));
    res.json(rm.state(uid));
  });

  return r;
}
