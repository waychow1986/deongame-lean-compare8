import { test, expect, startOnlineXiangqi, fastForward } from './support/fixtures.js';

test('AC16 象棋每步超时判负', async ({ players }) => {
  const [a, b] = await players(2);
  const roomId = await startOnlineXiangqi(a, b);
  await expect(a.page.getByTestId('player-bar-red').getByTestId('turn-seconds')).toHaveText(/0:5\d|1:00/);
  await fastForward(roomId, 60);
  const dlg = a.page.getByRole('dialog', { name: '你输了' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByTestId('result-reason')).toContainText('超时');
  await expect(b.page.getByRole('dialog', { name: '你赢了' })).toBeVisible();
  const st = (await a.get(`/api/rooms/${roomId}/state`)).body;
  expect(st.result).toMatchObject({ winner: 'black', reason: 'timeout', scored: true });
});

test('AC16 德州超时：需要跟注时自动弃牌，可以过牌时自动过牌，牌局继续', async ({ players }) => {
  const [a, b] = await players(2);
  await a.signup();
  await b.signup();
  const r = await a.post('/api/rooms', { game: 'poker' });
  const roomId = r.body.room.roomId as string;
  await b.post(`/api/rooms/${roomId}/join`);
  await a.page.goto(`/poker/${roomId}`);
  await b.page.goto(`/poker/${roomId}`);
  await a.page.getByRole('button', { name: '开始' }).click();
  // 两人：A 庄家小盲先行动，面对大盲不能过牌 → 超时自动弃牌
  await expect(a.page.getByTestId('action-seconds')).toHaveText(/^(30|2\d)$/);
  await fastForward(roomId, 30);
  await expect(b.page.locator('[data-seat="0"]').getByTestId('seat-status')).toContainText('超时自动弃牌');
  await expect(b.page.getByTestId('hand-result')).toContainText('赢得底池 30');
  // 下一手：B 庄家小盲跟注，A（大盲）可以过牌 → 超时自动过牌，进入翻牌
  await fastForward(roomId, 5);
  await expect(b.page.getByTestId('hand-info')).toHaveText('第 2 手 · 翻牌前');
  await b.page.getByRole('button', { name: '跟注 10' }).click();
  await expect(a.page.getByRole('button', { name: '过牌' })).toBeVisible();
  await fastForward(roomId, 30);
  await expect(b.page.getByTestId('hand-info')).toHaveText('第 2 手 · 翻牌');
  await expect(b.page.getByRole('log', { name: '牌局记录' })).toContainText(`${a.username} 超时，自动过牌`);
  const st = (await b.get(`/api/rooms/${roomId}/state`)).body;
  expect(st.seats[0].lastAction).toEqual({ action: 'check', amount: null, auto: 'timeout' });
});
