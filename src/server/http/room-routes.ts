import { Router } from 'express';
import type { AppContext } from './context.js';
import { requireUser } from './auth-routes.js';
import { CreateRoomBody, ListRoomsQuery, parse } from './contract.js';
import { createXiangqiRoom } from '../rooms/xiangqi-room.js';
import { createPokerRoom } from '../rooms/poker-room.js';

/** 大厅与房间（plan.md §4.4）。 */
export function roomRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use('/rooms', requireUser(ctx));
  r.use('/xiangqi', requireUser(ctx));

  r.get('/rooms', (req, res) => {
    const q = parse(ListRoomsQuery, req.query);
    res.json(ctx.registry.list(q.game, q.page, q.pageSize));
  });

  r.post('/rooms', async (req, res) => {
    const { game } = parse(CreateRoomBody, req.body);
    const user = req.user!;
    const room = await ctx.registry.create(user, game === 'xiangqi' ? createXiangqiRoom('online') : createPokerRoom());
    res.status(201).json({ room: room.ref(user.id) });
  });

  r.post('/xiangqi/ai-games', async (req, res) => {
    const user = req.user!;
    const room = await ctx.registry.create(user, createXiangqiRoom('ai'));
    res.status(201).json({ room: room.ref(user.id) });
  });

  r.post('/rooms/:roomId/join', async (req, res) => {
    const user = req.user!;
    const room = await ctx.registry.join(user, String(req.params.roomId));
    res.json({ room: room.ref(user.id) });
  });

  r.post('/rooms/:roomId/leave', async (req, res) => {
    await ctx.registry.leave(req.user!.id, String(req.params.roomId));
    res.status(204).end();
  });

  r.get('/rooms/:roomId/state', (req, res) => {
    const user = req.user!;
    const room = ctx.registry.requireMember(user.id, String(req.params.roomId));
    res.json(room.state(user.id));
  });

  return r;
}
