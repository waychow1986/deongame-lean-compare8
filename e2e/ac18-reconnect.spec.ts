import { test, expect, startOnlineXiangqi, fastForward, square, move, setBotPolicy } from './support/fixtures.js';

test('AC18 象棋掉线：对方看到掉线倒计时；重新登录从大厅回到原对局看到最新局面', async ({ players, browser }) => {
  const [a, b] = await players(2);
  const roomId = await startOnlineXiangqi(a, b);
  // B 关闭页面（掉线）
  await b.page.close();
  await expect(a.page.getByTestId('player-bar-black')).toContainText('已掉线');
  await expect(a.page.getByText(/掉线了。60 秒内回来可以继续/)).toBeVisible();
  // 掉线期间 A 走一步
  await move(a.page, 'b0', 'c2');
  await expect(square(a.page, 'c2')).not.toHaveAttribute('aria-label', 'c2 空');
  const label = await square(a.page, 'c2').getAttribute('aria-label');
  // B 在新的浏览器里重新登录，大厅出现“回到对局”
  await b.context.close();
  b.context = await browser.newContext();
  b.page = await b.context.newPage();
  b.api = b.context.request;
  await b.login();
  await b.page.goto('/lobby');
  const banner = b.page.getByRole('status').filter({ hasText: '还没下完' });
  await expect(banner).toBeVisible();
  await expect(banner.getByTestId('reconnect-seconds')).toHaveText(/^[1-5]?\d$|^60$/);
  await banner.getByRole('button', { name: '回到对局' }).click();
  await expect(b.page).toHaveURL(new RegExp(`/xiangqi/${roomId}$`));
  await expect(square(b.page, 'c2')).toHaveAttribute('aria-label', label!);
  await expect(b.page.getByText('已重新连接，回到原对局')).toBeVisible();
  await expect(a.page.getByTestId('player-bar-black')).not.toContainText('已掉线');
  // B 继续走棋
  const st = (await b.get(`/api/rooms/${roomId}/state`)).body;
  const [from, tos] = Object.entries(st.legalMoves as Record<string, string[]>)[0];
  await move(b.page, from, tos[0]);
  await expect(a.page.getByRole('list', { name: '着法记录' })).toContainText(`${from}→${tos[0]}`);
});

test('AC18 象棋掉线超过 60 秒未回判负', async ({ players }) => {
  const [a, b] = await players(2);
  const roomId = await startOnlineXiangqi(a, b);
  await b.page.close();
  await expect(a.page.getByTestId('player-bar-black')).toContainText('已掉线');
  // A 在 B 掉线后走一步：轮到 B 时，B 的回连截止早于每步截止
  await move(a.page, 'b0', 'c2');
  await fastForward(roomId, 60);
  const dlg = a.page.getByRole('dialog', { name: '你赢了' });
  await expect(dlg).toBeVisible();
  const st = (await a.get(`/api/rooms/${roomId}/state`)).body;
  expect(st.result).toMatchObject({ winner: 'red', reason: 'disconnect', scored: true });
  await expect(dlg.getByTestId('result-reason')).toContainText('掉线');
});

test('AC18 德州掉线：座位标出掉线，回来后看到最新牌面；超过 60 秒这一手按超时处理后离座', async ({ players, browser }) => {
  const [a, b] = await players(2);
  await a.signup();
  await b.signup();
  const r = await a.post('/api/rooms', { game: 'poker' });
  const roomId = r.body.room.roomId as string;
  await b.post(`/api/rooms/${roomId}/join`);
  await a.page.goto(`/poker/${roomId}`);
  await b.page.goto(`/poker/${roomId}`);
  await a.page.getByRole('group', { name: '空座位 3' }).getByRole('button', { name: '+ 加入电脑玩家' }).click();
  await setBotPolicy(roomId, 'check-call');
  await a.page.getByRole('button', { name: '开始' }).click();
  await expect(b.page.getByTestId('hand-info')).toHaveText('第 1 手 · 翻牌前');
  // B 关闭页面：A 看到掉线标记
  await b.page.close();
  await expect(a.page.locator('[data-seat="1"]')).toContainText('掉线');
  // A（庄家）先行动：跟注
  await a.page.getByRole('button', { name: '跟注 20' }).click();
  // B 重新登录，从大厅回到牌桌
  await b.context.close();
  b.context = await browser.newContext();
  b.page = await b.context.newPage();
  b.api = b.context.request;
  await b.login();
  await b.page.goto('/lobby');
  const banner = b.page.getByRole('status').filter({ hasText: '德州扑克牌桌' });
  await expect(banner).toBeVisible();
  await banner.getByRole('button', { name: '回到对局' }).click();
  await expect(b.page).toHaveURL(new RegExp(`/poker/${roomId}$`));
  await expect(b.page.locator('[data-seat="0"]').getByTestId('seat-status')).toContainText('跟注 20');
  await expect(a.page.locator('[data-seat="1"]')).not.toContainText('掉线');
  // B 继续行动
  await b.page.getByRole('button', { name: '跟注 10' }).click();
  await expect(a.page.locator('[data-seat="1"]').getByTestId('seat-status')).toContainText('跟注 10');
  // B 再次掉线并超过 60 秒：轮到他时立即按超时处理，这一手结束后离座
  await b.page.close();
  await expect(a.page.locator('[data-seat="1"]')).toContainText('掉线');
  await fastForward(roomId, 61);
  for (let k = 0; k < 6; k++) {
    const s = (await a.get(`/api/rooms/${roomId}/state`)).body;
    if (s.lastHandResult) break;
    if (s.hand.toActSeat === 0) await a.post(`/api/rooms/${roomId}/poker/actions`, { handNo: 1, action: s.hand.yourOptions.canCheck ? 'check' : 'call' });
    await a.page.waitForTimeout(1500);
  }
  await expect(a.page.getByTestId('hand-result')).toBeVisible({ timeout: 20000 });
  await fastForward(roomId, 5);
  await expect(a.page.locator('[data-seat="1"]')).toHaveCount(0);
  expect((await b.me()).currentRoom).toBeNull();
});
