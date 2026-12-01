import { Router } from 'express';
import type { AppContext } from './context.js';
import { requireUser } from './auth-routes.js';
import { AddBotBody, PokerActionBody, parse } from './contract.js';
import { ApiError } from './errors.js';
import { PokerRoom } from '../rooms/poker-room.js';

/** 德州扑克：电脑玩家、开始、行动（plan.md §4.6）。 */
export function pokerRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use('/rooms/:roomId/poker', requireUser(ctx));

  const room = (userId: number, roomId: string): PokerRoom => {
    const rm = ctx.registry.requireMember(userId, roomId);
    if (!(rm instanceof PokerRoom)) throw new ApiError(409, 'WRONG_GAME', '不是德州扑克房间');
    return rm;
  };

  r.post('/rooms/:roomId/poker/bots', async (req, res) => {
    const { seat } = parse(AddBotBody, req.body);
    const uid = req.user!.id;
    const rm = room(uid, String(req.params.roomId));
    await ctx.registry.run(rm.id, () => rm.addBot(uid, seat));
    res.json(rm.state(uid));
  });

  r.delete('/rooms/:roomId/poker/bots/:seat', async (req, res) => {
    const seat = Number(req.params.seat);
    if (!Number.isInteger(seat) || seat < 0 || seat > 8) throw new ApiError(400, 'VALIDATION_FAILED', '座位号不正确', { fields: { seat: '格式不正确' } });
    const uid = req.user!.id;
    const rm = room(uid, String(req.params.roomId));
    await ctx.registry.run(rm.id, () => rm.removeBot(uid, seat));
    res.json(rm.state(uid));
  });

  r.post('/rooms/:roomId/poker/start', async (req, res) => {
    const uid = req.user!.id;
    const rm = room(uid, String(req.params.roomId));
    await ctx.registry.run(rm.id, () => rm.start(uid));
    res.json(rm.state(uid));
  });

  r.post('/rooms/:roomId/poker/actions', async (req, res) => {
    const body = parse(PokerActionBody, req.body);
    const uid = req.user!.id;
    const rm = room(uid, String(req.params.roomId));
    await ctx.registry.run(rm.id, () => rm.act(uid, body.handNo, body.action, body.amount));
    res.json(rm.state(uid));
  });

  return r;
}
