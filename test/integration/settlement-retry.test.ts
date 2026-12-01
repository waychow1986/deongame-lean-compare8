// 结算写库失败后的恢复（AC11、AC14、FR-062；ai-review 阻断项）：
// 数据库短暂不可用时，按同一个幂等键重试直到成功；成功之前不给出“本局没有计分”/“未参加”这样的最终结果。
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, Client, until, type Harness } from './support/harness.js';
import { settlePoker } from '../../src/server/services/poker-settlement.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  h.faults.settlementFailures = 0;
  await h.close();
});

async function me(c: Client) {
  return (await c.get('/api/me')).body.user;
}

describe('结算写库失败后重试补上', () => {
  it('象棋联机：结算失败时不结束为“没有计分”，重试成功后胜 +10、负 -10 并推送结束', async () => {
    const a = await new Client(h).signup();
    const b = await new Client(h).signup();
    const roomId = (await a.post('/api/rooms', { game: 'xiangqi' })).body.room.roomId as string;
    expect((await b.post(`/api/rooms/${roomId}/join`)).status).toBe(200);

    h.faults.settlementFailures = 2;
    await a.post(`/api/rooms/${roomId}/xiangqi/resign`);
    // 结算还没成功：不能给出最终结果，更不能是 scored=false
    const pending = await b.state(roomId);
    expect(pending.status === 'ended' && pending.result?.scored === false).toBe(false);
    expect(pending.result).toBeNull();

    const ended = await until(() => b.state(roomId), (x) => x.status === 'ended', 20000, 200);
    expect(ended.result).toMatchObject({
      winner: 'black',
      reason: 'resign',
      scored: true,
      scores: { red: { before: 1000, after: 990, delta: -10 }, black: { before: 1000, after: 1010, delta: 10 } },
    });
    expect(h.faults.settlementFailures).toBe(0);
    expect((await me(a)).xiangqiScore).toBe(990);
    expect((await me(b)).xiangqiScore).toBe(1010);
    await a.post(`/api/rooms/${roomId}/leave`);
  });

  it('德州一手结束：结算失败时不显示“未参加”，重试成功后输赢计入余额', async () => {
    const a = await new Client(h).signup();
    const b = await new Client(h).signup();
    const roomId = (await a.post('/api/rooms', { game: 'poker' })).body.room.roomId as string;
    expect((await b.post(`/api/rooms/${roomId}/join`)).status).toBe(200);
    const st = await a.post(`/api/rooms/${roomId}/poker/start`);
    expect(st.body.hand).toMatchObject({ handNo: 1, smallBlindSeat: 0, toActSeat: 0 });

    h.faults.settlementFailures = 2;
    await a.post(`/api/rooms/${roomId}/poker/actions`, { handNo: 1, action: 'fold' });
    const pending = await b.state(roomId);
    expect(pending.lastHandResult).toBeNull();

    const s = await until(() => b.state(roomId), (x) => x.lastHandResult?.handNo === 1, 20000, 200);
    expect(s.lastHandResult.you).toMatchObject({ participated: true, delta: 10, balanceBefore: 1000, balanceAfter: 1010 });
    expect((await a.state(roomId)).lastHandResult.you).toMatchObject({ participated: true, delta: -10, balanceAfter: 990 });
    expect(h.faults.settlementFailures).toBe(0);
    expect((await me(a)).chipBalance).toBe(990);
    expect((await me(b)).chipBalance).toBe(1010);
    await a.post(`/api/rooms/${roomId}/leave`);
    await b.post(`/api/rooms/${roomId}/leave`);
  });

  it('德州中途离开：离开者的结算失败后重试补扣，不与一手结束的结算重复', async () => {
    const a = await new Client(h).signup();
    const b = await new Client(h).signup();
    const roomId = (await a.post('/api/rooms', { game: 'poker' })).body.room.roomId as string;
    expect((await b.post(`/api/rooms/${roomId}/join`)).status).toBe(200);
    await a.post(`/api/rooms/${roomId}/poker/start`);

    h.faults.settlementFailures = 2;
    expect((await a.post(`/api/rooms/${roomId}/leave`)).status).toBe(204);
    await until(() => me(a), (u) => u.chipBalance === 990, 20000, 200);
    const s = await until(() => b.state(roomId), (x) => x.lastHandResult?.handNo === 1, 20000, 200);
    expect(s.lastHandResult.you).toMatchObject({ participated: true, delta: 10, balanceAfter: 1010 });
    expect(h.faults.settlementFailures).toBe(0);
    // 再等一会儿，确认没有重复扣
    await new Promise((r) => setTimeout(r, 1500));
    expect((await me(a)).chipBalance).toBe(990);
    expect((await me(b)).chipBalance).toBe(1010);
    await b.post(`/api/rooms/${roomId}/leave`);
  });

  it('同一个键重复结算（提交成功但回应丢失后重试）：返回当时的结算结果，不重复改余额', async () => {
    const a = await new Client(h).signup();
    const uid = (await me(a)).id as number;
    const key = `pk:test-${a.username}:1`;
    const first = await settlePoker(h.db, key, [{ userId: uid, delta: -30 }]);
    const again = await settlePoker(h.db, key, [{ userId: uid, delta: -30 }]);
    expect(first).toMatchObject([{ userId: uid, before: 1000, after: 970, delta: -30 }]);
    expect(again).toMatchObject([{ userId: uid, before: 1000, after: 970, delta: -30, user: { chipBalance: 970 } }]);
    expect((await me(a)).chipBalance).toBe(970);
    await h.db.query('DELETE FROM settlements WHERE id = $1', [key]);
  });
});
