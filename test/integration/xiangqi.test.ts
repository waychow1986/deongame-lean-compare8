import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, Client, waitFor, until, type Harness } from './support/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

async function pair() {
  const a = await new Client(h).signup();
  const b = await new Client(h).signup();
  const created = await a.post('/api/rooms', { game: 'xiangqi' });
  expect(created.status).toBe(201);
  const roomId = created.body.room.roomId as string;
  const joined = await b.post(`/api/rooms/${roomId}/join`);
  expect(joined.status).toBe(200);
  return { a, b, roomId };
}

describe('AC3/AC4 大厅与象棋联机房间', () => {
  it('建房后出现在别人的列表里；第二人加入开局；第三人被拒；人机房间不列出', async () => {
    const a = await new Client(h).signup();
    const b = await new Client(h).signup();
    const c = await new Client(h).signup();
    const r = await a.post('/api/rooms', { game: 'xiangqi' });
    expect(r.body.room).toMatchObject({ game: 'xiangqi', mode: 'online', status: 'waiting', name: `${a.username}的房间`, url: `/xiangqi/${r.body.room.roomId}` });
    const roomId = r.body.room.roomId;
    const list = await b.get('/api/rooms?game=xiangqi&pageSize=50');
    const row = list.body.items.find((x: any) => x.roomId === roomId);
    expect(row).toMatchObject({ name: `${a.username}的房间`, owner: { username: a.username, xiangqiScore: 1000 }, seats: { taken: 1, max: 2, bots: 0 }, status: 'waiting' });
    expect((await b.get('/api/rooms?game=poker&pageSize=50')).body.items.find((x: any) => x.roomId === roomId)).toBeUndefined();

    const j = await b.post(`/api/rooms/${roomId}/join`);
    expect(j.body.room.status).toBe('playing');
    const after = await c.get('/api/rooms?game=all&pageSize=50');
    expect(after.body.items.find((x: any) => x.roomId === roomId)).toBeUndefined();
    const full = await c.post(`/api/rooms/${roomId}/join`);
    expect(full.status).toBe(409);
    expect(full.body.error).toMatchObject({ code: 'ROOM_FULL', message: '房间已满，无法加入' });

    // 一人一房
    const again = await a.post('/api/rooms', { game: 'poker' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_IN_ROOM');
    expect(again.body.error.details.currentRoom.roomId).toBe(roomId);

    const ai = await c.post('/api/xiangqi/ai-games');
    expect(ai.status).toBe(201);
    expect((await a.get('/api/rooms?pageSize=50')).body.items.find((x: any) => x.roomId === ai.body.room.roomId)).toBeUndefined();
    await a.post(`/api/rooms/${roomId}/xiangqi/resign`);
    await a.post(`/api/rooms/${roomId}/leave`);
    await c.post(`/api/rooms/${ai.body.room.roomId}/xiangqi/resign`);
    await c.post(`/api/rooms/${ai.body.room.roomId}/leave`);
  });

  it('等待时房主离开，房间关闭并从列表消失', async () => {
    const a = await new Client(h).signup();
    const r = await a.post('/api/rooms', { game: 'xiangqi' });
    const roomId = r.body.room.roomId;
    expect((await a.post(`/api/rooms/${roomId}/leave`)).status).toBe(204);
    expect((await a.get('/api/rooms?pageSize=50')).body.items.find((x: any) => x.roomId === roomId)).toBeUndefined();
    expect((await a.get('/api/me')).body.currentRoom).toBeNull();
    const b = await new Client(h).signup();
    expect((await b.post(`/api/rooms/${roomId}/join`)).body.error.code).toBe('ROOM_FULL');
  });

  it('列表变化推送 lobby:changed', async () => {
    const a = await new Client(h).signup();
    const b = await new Client(h).signup();
    const s = await b.socket();
    s.emit('lobby:watch');
    await new Promise((r) => setTimeout(r, 100));
    const p = waitFor(s, 'lobby:changed');
    const r = await a.post('/api/rooms', { game: 'xiangqi' });
    await p;
    s.close();
    await a.post(`/api/rooms/${r.body.room.roomId}/leave`);
  });
});

describe('AC4/AC6～AC10 联机对局', () => {
  it('双方看到同一盘棋，暗子身份不出现在任何快照中；一方走棋后另一方收到推送', async () => {
    const { a, b, roomId } = await pair();
    const sa = await a.state(roomId);
    const sb = await b.state(roomId);
    expect(sa.you.side).toBe('red');
    expect(sb.you.side).toBe('black');
    expect(sa.board).toEqual(sb.board);
    const hidden = sa.board.filter((p: any) => p.hidden);
    expect(hidden).toHaveLength(30);
    expect(hidden.every((p: any) => p.type === null && p.positionType)).toBe(true);
    expect(sa.legalMoves).not.toBeNull();
    expect(sb.legalMoves).toBeNull();

    const sock = await b.socket();
    sock.emit('room:watch', { roomId });
    await waitFor(sock, 'room:state');
    const pushed = waitFor<any>(sock, 'room:state', (s) => s.moveNumber === 1);
    const mv = await a.post(`/api/rooms/${roomId}/xiangqi/moves`, { from: 'b0', to: 'c2', moveNumber: 0 });
    expect(mv.status).toBe(200);
    const st = await pushed;
    expect(st.lastMove).toMatchObject({ from: 'b0', to: 'c2', movedAs: 'horse' });
    expect(st.lastMove.revealed).toBeTruthy();
    expect(st.board.find((p: any) => p.square === 'c2')).toMatchObject({ hidden: false, type: st.lastMove.revealed });
    sock.close();

    // 真实身份与造数入口读出的一致；裁剪后的快照不含其他暗子身份
    const secret = await a.hook('GET', `/api/test/rooms/${roomId}/xiangqi/hidden`);
    expect(secret.body.pieces).toHaveLength(29);
    const json = JSON.stringify(await b.state(roomId));
    expect(json).not.toContain('"type":"' + secret.body.pieces[0].type + '","hidden":true');

    // 不是自己的回合、过期步数、违规走法
    expect((await a.post(`/api/rooms/${roomId}/xiangqi/moves`, { from: 'a0', to: 'a1', moveNumber: 1 })).body.error.code).toBe('NOT_YOUR_TURN');
    expect((await b.post(`/api/rooms/${roomId}/xiangqi/moves`, { from: 'b9', to: 'c7', moveNumber: 0 })).body.error.code).toBe('STALE_MOVE');
    const bad = await b.post(`/api/rooms/${roomId}/xiangqi/moves`, { from: 'b9', to: 'b5', moveNumber: 1 });
    expect(bad.status).toBe(422);
    expect(bad.body.error).toMatchObject({ code: 'ILLEGAL_MOVE', message: '暗子在马位，第一步只能按马走', details: { reason: 'HIDDEN_PATTERN' } });
    await a.post(`/api/rooms/${roomId}/xiangqi/resign`);
  });

  it('造数入口布置局面：翻开、吃暗子亮身份、将死后双方看到结果并按 AC11 计分', async () => {
    const { a, b, roomId } = await pair();
    const pos = await a.hook('PUT', `/api/test/rooms/${roomId}/xiangqi/position`, {
      turn: 'red',
      pieces: [
        { square: 'd0', side: 'red', type: 'king', hidden: false },
        { square: 'e9', side: 'black', type: 'king', hidden: false },
        { square: 'a8', side: 'red', type: 'rook', hidden: false },
        { square: 'h0', side: 'red', type: 'rook', hidden: true },
        { square: 'h7', side: 'black', type: 'pawn', hidden: true },
      ],
    });
    expect(pos.status).toBe(200);
    // h0（马位，真实是车）按马走到 g2，翻开为车
    let r = await a.post(`/api/rooms/${roomId}/xiangqi/moves`, { from: 'h0', to: 'g2', moveNumber: 0 });
    expect(r.body.lastMove).toMatchObject({ movedAs: 'horse', revealed: 'rook' });
    // 黑方 h7（炮位暗子，真实是卒）按炮走
    r = await b.post(`/api/rooms/${roomId}/xiangqi/moves`, { from: 'h7', to: 'h6', moveNumber: 1 });
    expect(r.body.lastMove).toMatchObject({ movedAs: 'cannon', revealed: 'pawn' });
    // 红车 g2 → g9 将军，黑将只能… 再 a8 封住
    r = await a.post(`/api/rooms/${roomId}/xiangqi/moves`, { from: 'g2', to: 'g9', moveNumber: 2 });
    expect(r.body.lastMove.check).toBe(true);
    const ended = await until(() => a.state(roomId), (s) => s.status === 'ended');
    expect(ended.result).toMatchObject({ winner: 'red', reason: 'checkmate', scored: true, scores: { red: { before: 1000, after: 1010, delta: 10 }, black: { before: 1000, after: 990, delta: -10 } } });
    expect((await b.state(roomId)).result.winner).toBe('red');
    expect((await a.get('/api/me')).body.user.xiangqiScore).toBe(1010);
    expect((await b.get('/api/me')).body.user.xiangqiScore).toBe(990);
    // 重新登录后积分保持
    await b.login();
    expect((await b.get('/api/me')).body.user.xiangqiScore).toBe(990);
    expect((await a.post(`/api/rooms/${roomId}/xiangqi/moves`, { from: 'a8', to: 'a9', moveNumber: 3 })).body.error.code).toBe('GAME_NOT_ACTIVE');
  });

  it('吃未翻开的暗子时对双方亮出真实身份', async () => {
    const { a, b, roomId } = await pair();
    await a.hook('PUT', `/api/test/rooms/${roomId}/xiangqi/position`, {
      turn: 'red',
      pieces: [
        { square: 'e0', side: 'red', type: 'king', hidden: false },
        { square: 'f9', side: 'black', type: 'king', hidden: false },
        { square: 'a5', side: 'red', type: 'rook', hidden: false },
        { square: 'a6', side: 'black', type: 'cannon', hidden: true },
        { square: 'i9', side: 'black', type: 'horse', hidden: true },
      ],
    });
    await a.post(`/api/rooms/${roomId}/xiangqi/moves`, { from: 'a5', to: 'a6', moveNumber: 0 });
    for (const c of [a, b]) {
      const s = await c.state(roomId);
      expect(s.captured.black).toEqual([{ side: 'black', type: 'cannon', wasHidden: true }]);
      expect(s.moves[0].captured).toEqual({ side: 'black', type: 'cannon', wasHidden: true });
    }
    await a.post(`/api/rooms/${roomId}/xiangqi/resign`);
  });

  it('AC17 认输、AC11 负方不足 10 分扣到 0、再来一局红黑互换、离开后房间关闭', async () => {
    const { a, b, roomId } = await pair();
    await a.hook('PUT', `/api/test/users/${a.username}/balances`, { xiangqiScore: 5 });
    const res = await a.post(`/api/rooms/${roomId}/xiangqi/resign`);
    expect(res.body.result).toMatchObject({ winner: 'black', reason: 'resign', scored: true, scores: { red: { before: 5, after: 0, delta: -5 }, black: { before: 1000, after: 1010, delta: 10 } } });
    expect((await a.get('/api/me')).body.user.xiangqiScore).toBe(0);
    expect((await a.post(`/api/rooms/${roomId}/leave`)).status).toBe(204);
    expect((await b.get(`/api/rooms/${roomId}/state`)).status).toBe(404);
    expect((await b.get('/api/me')).body.currentRoom).toBeNull();
  });

  it('再来一局：双方都点后开新局并红黑互换', async () => {
    const { a, b, roomId } = await pair();
    await a.post(`/api/rooms/${roomId}/xiangqi/resign`);
    expect((await a.post(`/api/rooms/${roomId}/leave`)).status).toBe(204);
    const { a: c, b: d, roomId: r2 } = await pair();
    await c.post(`/api/rooms/${r2}/xiangqi/resign`);
    const x = await c.post(`/api/rooms/${r2}/xiangqi/rematch`);
    expect(x.body.rematch).toEqual({ red: true, black: false });
    expect(x.body.status).toBe('ended');
    const y = await d.post(`/api/rooms/${r2}/xiangqi/rematch`);
    expect(y.body).toMatchObject({ status: 'playing', gameNo: 2, you: { side: 'red' } });
    expect((await c.state(r2)).you.side).toBe('black');
    expect((await c.post(`/api/rooms/${r2}/leave`)).body.error.code).toBe('GAME_IN_PROGRESS');
    await c.post(`/api/rooms/${r2}/xiangqi/resign`);
    void b;
  });
});

describe('AC5/AC19 人机对局', () => {
  it('电脑自动应着；认输后积分不变', async () => {
    const a = await new Client(h).signup();
    const r = await a.post('/api/xiangqi/ai-games');
    const roomId = r.body.room.roomId;
    let s = await a.state(roomId);
    expect(s).toMatchObject({ mode: 'ai', status: 'playing', you: { side: 'red' }, players: { black: { isBot: true, username: '电脑' } } });
    const from = Object.keys(s.legalMoves)[0];
    await a.post(`/api/rooms/${roomId}/xiangqi/moves`, { from, to: s.legalMoves[from][0], moveNumber: 0 });
    s = await until(() => a.state(roomId), (x) => x.moveNumber === 2);
    expect(s.turn).toBe('red');
    expect(s.lastMove.side).toBe('black');
    const res = await a.post(`/api/rooms/${roomId}/xiangqi/resign`);
    expect(res.body.result).toMatchObject({ winner: 'black', reason: 'resign', scored: false, scores: null });
    expect((await a.get('/api/me')).body.user.xiangqiScore).toBe(1000);
    // 人机再来一局：立即开局，玩家仍执红
    const again = await a.post(`/api/rooms/${roomId}/xiangqi/rematch`);
    expect(again.body).toMatchObject({ status: 'playing', gameNo: 2, you: { side: 'red' } });
    // 超时判负，不计分
    await a.hook('POST', `/api/test/rooms/${roomId}/fast-forward`, { seconds: 60 });
    s = await until(() => a.state(roomId), (x) => x.status === 'ended');
    expect(s.result).toMatchObject({ reason: 'timeout', winner: 'black', scored: false });
    expect((await a.get('/api/me')).body.user.xiangqiScore).toBe(1000);
    await a.post(`/api/rooms/${roomId}/leave`);
  });
});

describe('AC16/AC18 计时与掉线', () => {
  it('每步超时判负并计分', async () => {
    const { a, b, roomId } = await pair();
    const s = await a.state(roomId);
    expect(Date.parse(s.turnDeadline) - Date.parse(s.serverNow)).toBeGreaterThan(55_000);
    const ff = await a.hook('POST', `/api/test/rooms/${roomId}/fast-forward`, { seconds: 60 });
    expect(ff.status).toBe(200);
    const e = await until(() => b.state(roomId), (x) => x.status === 'ended');
    expect(e.result).toMatchObject({ winner: 'black', reason: 'timeout', scored: true });
  });

  it('掉线后对方看到掉线与截止时间；60 秒内回来继续；超时未回判负', async () => {
    const { a, b, roomId } = await pair();
    const sb = await b.socket();
    sb.emit('room:watch', { roomId });
    await waitFor(sb, 'room:state');
    sb.close();
    let s = await until(() => a.state(roomId), (x) => x.players.black.connected === false);
    expect(s.players.black.reconnectDeadline).toBeTruthy();
    expect((await b.get('/api/me')).body.currentRoom).toMatchObject({ roomId, activeGame: true });
    expect((await b.get('/api/me')).body.currentRoom.reconnectDeadline).toBeTruthy();
    // 掉线期间对方走了一步
    await a.post(`/api/rooms/${roomId}/xiangqi/moves`, { from: 'b0', to: 'c2', moveNumber: 0 });
    const sb2 = await b.socket();
    sb2.emit('room:watch', { roomId });
    const back = await waitFor<any>(sb2, 'room:state', (x) => x.players.black.connected === true);
    expect(back.moveNumber).toBe(1);
    expect(back.lastMove.from).toBe('b0');
    const bm = Object.entries(back.legalMoves as Record<string, string[]>)[0];
    await b.post(`/api/rooms/${roomId}/xiangqi/moves`, { from: bm[0], to: bm[1][0], moveNumber: 1 });
    sb2.close();
    s = await until(() => a.state(roomId), (x) => x.players.black.connected === false);
    // 红方在黑方掉线后走一步：黑方的每步截止晚于回连截止
    const am = Object.entries(s.legalMoves as Record<string, string[]>)[0];
    await a.post(`/api/rooms/${roomId}/xiangqi/moves`, { from: am[0], to: am[1][0], moveNumber: 2 });
    await a.hook('POST', `/api/test/rooms/${roomId}/fast-forward`, { seconds: 59 });
    s = await a.state(roomId);
    expect(s.status).toBe('playing');
    await a.hook('POST', `/api/test/rooms/${roomId}/fast-forward`, { seconds: 2 });
    s = await until(() => a.state(roomId), (x) => x.status === 'ended');
    expect(s.result).toMatchObject({ winner: 'red', reason: 'disconnect', scored: true });
  });
});
