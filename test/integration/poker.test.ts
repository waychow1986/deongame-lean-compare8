import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, Client, until, waitFor, type Harness } from './support/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

async function pokerRoom(owner: Client) {
  const r = await owner.post('/api/rooms', { game: 'poker' });
  expect(r.status).toBe(201);
  return r.body.room.roomId as string;
}

describe('AC12/AC15 房间、电脑玩家与开始', () => {
  it('建房、他人加入、房主加/移电脑、非房主被拒、不足 2 人不能开始、满 9 人不能再加', async () => {
    const a = await new Client(h).signup();
    const b = await new Client(h).signup();
    const roomId = await pokerRoom(a);
    let s = await a.state(roomId);
    expect(s).toMatchObject({ game: 'poker', status: 'waiting', youAreOwner: true, you: { seat: 0, chipBalance: 1000 }, blinds: { small: 10, big: 20 }, handAllowance: 1000, actionSeconds: 30 });
    expect((await a.post(`/api/rooms/${roomId}/poker/start`)).body.error).toMatchObject({ code: 'NOT_ENOUGH_PLAYERS', message: '至少 2 人才能开始' });
    const list = await b.get('/api/rooms?game=poker&pageSize=50');
    expect(list.body.items.find((x: any) => x.roomId === roomId)).toMatchObject({ seats: { taken: 1, max: 9, bots: 0 }, status: 'waiting', owner: { xiangqiScore: null } });
    expect((await b.post(`/api/rooms/${roomId}/join`)).status).toBe(200);
    expect((await b.post(`/api/rooms/${roomId}/poker/bots`, { seat: 2 })).body.error.code).toBe('NOT_OWNER');
    expect((await a.post(`/api/rooms/${roomId}/poker/bots`, { seat: 1 })).body.error.code).toBe('SEAT_TAKEN');
    for (let seat = 2; seat < 9; seat++) expect((await a.post(`/api/rooms/${roomId}/poker/bots`, { seat })).status).toBe(200);
    s = await a.state(roomId);
    expect(s.seats.filter((x: any) => x?.kind === 'bot')).toHaveLength(7);
    expect(s.seats[2]).toMatchObject({ kind: 'bot', username: '电脑 1', chipBalance: null });
    expect((await b.get('/api/rooms?game=poker&pageSize=50')).body.items.find((x: any) => x.roomId === roomId)).toBeUndefined();
    const c = await new Client(h).signup();
    expect((await c.post(`/api/rooms/${roomId}/join`)).body.error.code).toBe('ROOM_FULL');
    expect((await a.del(`/api/rooms/${roomId}/poker/bots/8`)).status).toBe(200);
    expect((await a.del(`/api/rooms/${roomId}/poker/bots/1`)).body.error.code).toBe('SEAT_EMPTY');
    await a.post(`/api/rooms/${roomId}/leave`);
    // 房主离开：房主转给 B
    s = await b.state(roomId);
    expect(s.youAreOwner).toBe(true);
    await b.post(`/api/rooms/${roomId}/leave`);
    expect((await b.get(`/api/rooms/${roomId}/state`)).status).toBe(404);
  });

  it('1 名真人 + 1 名电脑可以开始；盲注、底牌、电脑自动行动、摊牌结算到余额', async () => {
    const a = await new Client(h).signup();
    const roomId = await pokerRoom(a);
    await a.post(`/api/rooms/${roomId}/poker/bots`, { seat: 3 });
    await a.hook('PUT', `/api/test/rooms/${roomId}/poker/bot-policy`, { policy: 'check-call' });
    // 两人：庄家（座位 0，小盲）先拿到第 1、3 张；公共牌：烧 1 张后 3 张……
    await a.hook('PUT', `/api/test/rooms/${roomId}/poker/next-deck`, { cards: ['As', '2c', 'Ad', '7h', 'Ks', 'Ac', 'Kd', '9c', 'Jd', '4s', 'Qc', '8s', '3d'] });
    const st = await a.post(`/api/rooms/${roomId}/poker/start`);
    expect(st.status).toBe(200);
    let s = st.body;
    expect(s.status).toBe('playing');
    expect(s.hand).toMatchObject({ handNo: 1, dealerSeat: 0, smallBlindSeat: 0, bigBlindSeat: 3, street: 'preflop', pot: 30, toActSeat: 0 });
    expect(s.seats[0].holeCards).toEqual(['As', 'Ad']);
    expect(s.seats[3].holeCards).toBeNull(); // 看不到别人的底牌
    expect(JSON.stringify(s)).not.toContain('"2c"');
    expect(s.hand.yourOptions).toMatchObject({ canCheck: false, callAmount: 10, canRaise: true, minRaiseTo: 40, maxRaiseTo: 1000, handRankName: '一对' });
    expect(Date.parse(s.hand.actionDeadline) - Date.parse(s.serverNow)).toBeGreaterThan(25000);
    // 行动：跟注 → 电脑过牌 → 翻牌
    s = (await a.post(`/api/rooms/${roomId}/poker/actions`, { handNo: 1, action: 'call' })).body;
    s = await until(() => a.state(roomId), (x) => x.hand.street === 'flop' && x.hand.toActSeat === 3 ? false : x.hand.street === 'flop');
    expect(s.hand.board).toEqual(['Ac', 'Kd', '9c']);
    expect((await a.post(`/api/rooms/${roomId}/poker/actions`, { handNo: 1, action: 'raise', amount: 10 })).body.error).toMatchObject({ code: 'INVALID_ACTION', details: { reason: 'RAISE_TOO_SMALL', minRaiseTo: 20 } });
    expect((await a.post(`/api/rooms/${roomId}/poker/actions`, { handNo: 1, action: 'raise', amount: 1200 })).body.error.details.reason).toBe('RAISE_EXCEEDS_STACK');
    expect((await a.post(`/api/rooms/${roomId}/poker/actions`, { handNo: 2, action: 'check' })).body.error.code).toBe('STALE_HAND');
    await a.post(`/api/rooms/${roomId}/poker/actions`, { handNo: 1, action: 'raise', amount: 100 });
    // 电脑 check-call 跟注；转牌、河牌都过牌
    for (const street of ['turn', 'river']) {
      s = await until(() => a.state(roomId), (x) => x.hand.street === street && x.hand.toActSeat === 0);
      await a.post(`/api/rooms/${roomId}/poker/actions`, { handNo: 1, action: 'check' });
    }
    s = await until(() => a.state(roomId), (x) => x.lastHandResult?.handNo === 1);
    expect(s.lastHandResult).toMatchObject({ handNo: 1, pot: 240, showdown: true, winners: [{ seat: 0, amount: 240, rank: 'three-of-a-kind' }], you: { participated: true, delta: 120, balanceBefore: 1000, balanceAfter: 1120 } });
    expect(s.seats[3].holeCards).toEqual(['2c', '7h']); // 摊牌亮出
    expect(s.nextHandAt).toBeTruthy();
    expect((await a.get('/api/me')).body.user.chipBalance).toBe(1120);
    // 5 秒后自动下一手（快进）
    await a.hook('POST', `/api/test/rooms/${roomId}/fast-forward`, { seconds: 5 });
    s = await until(() => a.state(roomId), (x) => x.hand?.handNo === 2);
    expect(s.hand.dealerSeat).toBe(3);
    await a.post(`/api/rooms/${roomId}/leave`);
    // 中途离开按弃牌，本手下注计入余额
    const me = (await a.get('/api/me')).body;
    expect(me.currentRoom).toBeNull();
    expect(me.user.chipBalance).toBe(1120 - 20);
  });
});

describe('AC14 负数余额', () => {
  it('余额为负照常参加，输了继续往下扣；换房间、重新登录后不变', async () => {
    const a = await new Client(h).signup();
    await a.hook('PUT', `/api/test/users/${a.username}/balances`, { chipBalance: -500 });
    const roomId = await pokerRoom(a);
    await a.post(`/api/rooms/${roomId}/poker/bots`, { seat: 1 });
    await a.hook('PUT', `/api/test/rooms/${roomId}/poker/bot-policy`, { policy: 'check-call' });
    // 两人：庄家 0 号拿第 1、3 张（7c 2d），电脑拿 As Ad
    await a.hook('PUT', `/api/test/rooms/${roomId}/poker/next-deck`, { cards: ['7c', 'As', '2d', 'Ad', '3h', 'Ks', 'Kd', '9h', '4h', 'Qc', '5s', 'Jd', '8s'] });
    await a.post(`/api/rooms/${roomId}/poker/start`);
    let s = await a.state(roomId);
    expect(s.you.chipBalance).toBe(-500);
    expect(s.seats[0].stack).toBe(990);
    await a.post(`/api/rooms/${roomId}/poker/actions`, { handNo: 1, action: 'allin' });
    s = await until(() => a.state(roomId), (x) => x.lastHandResult?.handNo === 1);
    expect(s.lastHandResult.you).toMatchObject({ delta: -1000, balanceBefore: -500, balanceAfter: -1500 });
    // 下一手仍以 1000 额度参加
    await a.hook('POST', `/api/test/rooms/${roomId}/fast-forward`, { seconds: 5 });
    s = await until(() => a.state(roomId), (x) => x.hand?.handNo === 2);
    expect(s.seats[0].inHand).toBe(true);
    expect(s.seats[0].stack + s.seats[0].handBet).toBe(1000);
    await a.post(`/api/rooms/${roomId}/leave`);
    const after = (await a.get('/api/me')).body.user.chipBalance;
    await a.login();
    expect((await a.get('/api/me')).body.user.chipBalance).toBe(after);
    const r2 = await pokerRoom(a);
    expect((await a.state(r2)).you.chipBalance).toBe(after);
    await a.post(`/api/rooms/${r2}/leave`);
  });
});

describe('AC16/AC18 德州超时与掉线', () => {
  it('超时：能过牌自动过牌，否则自动弃牌，牌局继续', async () => {
    const a = await new Client(h).signup();
    const b = await new Client(h).signup();
    const roomId = await pokerRoom(a);
    await b.post(`/api/rooms/${roomId}/join`);
    await a.post(`/api/rooms/${roomId}/poker/start`);
    // 两人：庄家 0 号（A）小盲先行动；超时不能过牌 → 弃牌
    await a.hook('POST', `/api/test/rooms/${roomId}/fast-forward`, { seconds: 30 });
    let s = await until(() => b.state(roomId), (x) => x.lastHandResult?.handNo === 1);
    expect(s.seats[0].lastAction).toEqual({ action: 'fold', amount: null, auto: 'timeout' });
    expect(s.log.map((l: any) => l.text).join('\n')).toContain('超时，自动弃牌');
    // 第二手：庄家 1 号（B）小盲，B 跟注后 A（大盲）超时 → 自动过牌
    await a.hook('POST', `/api/test/rooms/${roomId}/fast-forward`, { seconds: 5 });
    s = await until(() => b.state(roomId), (x) => x.hand?.handNo === 2);
    expect(s.hand.toActSeat).toBe(1);
    await b.post(`/api/rooms/${roomId}/poker/actions`, { handNo: 2, action: 'call' });
    await a.hook('POST', `/api/test/rooms/${roomId}/fast-forward`, { seconds: 30 });
    s = await until(() => b.state(roomId), (x) => x.hand?.street === 'flop');
    expect(s.seats[0].lastAction).toEqual({ action: 'check', amount: null, auto: 'timeout' });
    await a.post(`/api/rooms/${roomId}/leave`);
    await b.post(`/api/rooms/${roomId}/leave`);
  });

  it('掉线：座位标出掉线；回来后继续；超过 60 秒按超时处理并在这一手后离座', async () => {
    const a = await new Client(h).signup();
    const b = await new Client(h).signup();
    const roomId = await pokerRoom(a);
    await b.post(`/api/rooms/${roomId}/join`);
    await a.post(`/api/rooms/${roomId}/poker/bots`, { seat: 2 });
    await a.hook('PUT', `/api/test/rooms/${roomId}/poker/bot-policy`, { policy: 'check-call' });
    await a.post(`/api/rooms/${roomId}/poker/start`);
    const sb = await b.socket();
    sb.emit('room:watch', { roomId });
    await waitFor(sb, 'room:state');
    sb.close();
    let s = await until(() => a.state(roomId), (x) => x.seats[1].connected === false);
    expect(s.seats[1].reconnectDeadline).toBeTruthy();
    expect((await b.get('/api/me')).body.currentRoom).toMatchObject({ roomId, game: 'poker', activeGame: true });
    // 回来
    const sb2 = await b.socket();
    sb2.emit('room:watch', { roomId });
    await waitFor<any>(sb2, 'room:state', (x) => x.seats[1].connected === true);
    sb2.close();
    s = await until(() => a.state(roomId), (x) => x.seats[1].connected === false);
    // 超过 60 秒：轮到 B 时立即按超时处理，这一手结束后离座
    await a.hook('POST', `/api/test/rooms/${roomId}/fast-forward`, { seconds: 61 });
    s = await until(() => a.state(roomId), (x) => x.lastHandResult?.handNo === 1 || x.hand?.handNo === 1 && x.hand.street !== 'preflop', 15000);
    // 让这一手结束：A 一直过牌/跟注
    for (let k = 0; k < 20; k++) {
      s = await a.state(roomId);
      if (s.lastHandResult?.handNo === 1) break;
      if (s.hand?.toActSeat === 0) {
        const o = s.hand.yourOptions;
        await a.post(`/api/rooms/${roomId}/poker/actions`, { handNo: 1, action: o.canCheck ? 'check' : 'call' });
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(s.lastHandResult?.handNo).toBe(1);
    expect(s.seats[1].lastAction?.auto).toBe('timeout');
    await a.hook('POST', `/api/test/rooms/${roomId}/fast-forward`, { seconds: 5 });
    s = await until(() => a.state(roomId), (x) => x.seats[1] === null);
    expect((await b.get('/api/me')).body.currentRoom).toBeNull();
    await a.post(`/api/rooms/${roomId}/leave`);
  });
});
