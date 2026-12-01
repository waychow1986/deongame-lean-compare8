import { Router, type NextFunction, type Request, type Response } from 'express';
import { timingSafeEqual, createHash } from 'node:crypto';
import type { AppContext } from './context.js';
import { ApiError, roomNotFound } from './errors.js';
import { TestBalancesBody, TestBotPolicyBody, TestDeckBody, TestFastForwardBody, TestPositionBody, parse } from './contract.js';
import { deleteUser, findUserByName, setBalances, toUser, getUser } from '../db/users.js';
import type { Room } from '../rooms/types.js';
import { log } from '../log.js';

/**
 * 测试造数入口（plan.md §6.4）：只在配置了 AIDH_SECRET_TEST_HOOKS_TOKEN 时挂载；
 * 请求头 X-Test-Hooks-Token 不符时一律 404；只作用于 t_ 开头的测试账号及其房间。
 */
export function testHookRoutes(ctx: AppContext, token: string): Router {
  const r = Router();
  const expected = createHash('sha256').update(token).digest();

  r.use((req: Request, _res: Response, next: NextFunction) => {
    const got = req.get('x-test-hooks-token') ?? '';
    const ok = timingSafeEqual(createHash('sha256').update(got).digest(), expected);
    if (!ok) throw new ApiError(404, 'NOT_FOUND', '接口不存在');
    next();
  });

  const isTestName = (n: string) => n.startsWith('t_');

  /** 房间里全部真人都是测试账号才允许操作。 */
  const testRoom = async (roomId: string): Promise<Room> => {
    const room = ctx.registry.get(roomId);
    if (!room) throw roomNotFound();
    for (const uid of room.memberIds()) {
      const u = await getUser(ctx.db, uid);
      if (!u || !isTestName(u.username)) throw new ApiError(403, 'NOT_TEST_ACCOUNT', '只能操作测试账号');
    }
    return room;
  };

  r.post('/rooms/:roomId/fast-forward', async (req, res) => {
    const { seconds } = parse(TestFastForwardBody, req.body);
    const room = await testRoom(String(req.params.roomId));
    const deadlines = await ctx.registry.run(room.id, () => room.fastForward(seconds));
    log.info('test hook fast-forward', { event: 'test.fast_forward', roomId: room.id, seconds });
    res.json({ deadlines });
  });

  r.put('/rooms/:roomId/xiangqi/position', async (req, res) => {
    const body = parse(TestPositionBody, req.body);
    const room = await testRoom(String(req.params.roomId));
    const hooks = (room as Partial<XqHooks>).testSetPosition ? (room as unknown as XqHooks) : null;
    if (!hooks) throw new ApiError(409, 'WRONG_GAME', '不是象棋房间');
    await ctx.registry.run(room.id, () => hooks.testSetPosition(body));
    res.json(room.state(Number(req.query.as ?? room.memberIds()[0])));
  });

  r.get('/rooms/:roomId/xiangqi/hidden', async (req, res) => {
    const room = await testRoom(String(req.params.roomId));
    const hooks = (room as Partial<XqHooks>).testHidden ? (room as unknown as XqHooks) : null;
    if (!hooks) throw new ApiError(409, 'WRONG_GAME', '不是象棋房间');
    res.json(hooks.testHidden());
  });

  r.put('/rooms/:roomId/poker/next-deck', async (req, res) => {
    const { cards } = parse(TestDeckBody, req.body);
    if (new Set(cards).size !== cards.length) throw new ApiError(400, 'VALIDATION_FAILED', '牌不能重复', { fields: { cards: '牌不能重复' } });
    const room = await testRoom(String(req.params.roomId));
    const hooks = (room as Partial<PkHooks>).testSetNextDeck ? (room as unknown as PkHooks) : null;
    if (!hooks) throw new ApiError(409, 'WRONG_GAME', '不是德州扑克房间');
    await ctx.registry.run(room.id, () => hooks.testSetNextDeck(cards));
    res.status(204).end();
  });

  r.put('/rooms/:roomId/poker/bot-policy', async (req, res) => {
    const { policy } = parse(TestBotPolicyBody, req.body);
    const room = await testRoom(String(req.params.roomId));
    const hooks = (room as Partial<PkHooks>).testSetBotPolicy ? (room as unknown as PkHooks) : null;
    if (!hooks) throw new ApiError(409, 'WRONG_GAME', '不是德州扑克房间');
    await ctx.registry.run(room.id, () => hooks.testSetBotPolicy(policy));
    res.status(204).end();
  });

  r.put('/users/:username/balances', async (req, res) => {
    const body = parse(TestBalancesBody, req.body);
    const name = String(req.params.username);
    if (!isTestName(name)) throw new ApiError(403, 'NOT_TEST_ACCOUNT', '只能操作测试账号');
    const row = await findUserByName(ctx.db, name);
    if (!row) throw new ApiError(404, 'USER_NOT_FOUND', '账号不存在');
    const user = await setBalances(ctx.db, toUser(row).id, body);
    if (!user) throw new ApiError(404, 'USER_NOT_FOUND', '账号不存在');
    ctx.registry.userChanged(user);
    res.json(user);
  });

  r.delete('/users/:username', async (req, res) => {
    const name = String(req.params.username);
    if (!isTestName(name)) throw new ApiError(403, 'NOT_TEST_ACCOUNT', '只能操作测试账号');
    const row = await findUserByName(ctx.db, name);
    if (row) {
      const id = toUser(row).id;
      await ctx.registry.evict(id);
      ctx.hub.endSessions(id, 'logged-out');
      await deleteUser(ctx.db, id);
    }
    res.status(204).end();
  });

  return r;
}

export interface XqHooks {
  testSetPosition(body: { turn: 'red' | 'black'; pieces: { square: string; side: 'red' | 'black'; type: string; hidden: boolean }[] }): Promise<void>;
  testHidden(): { gameNo: number; pieces: { square: string; side: string; type: string }[] };
}

export interface PkHooks {
  testSetNextDeck(cards: string[]): void;
  testSetBotPolicy(policy: 'default' | 'check-call' | 'fold'): void;
}
