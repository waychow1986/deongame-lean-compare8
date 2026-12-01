import { test, expect, openPokerRoom, seatGroup } from './support/fixtures.js';

test('AC15 房主加电脑：最多 9 人；可移除；1 真人 + 1 电脑可以开始，电脑自动行动', async ({ players }) => {
  const [a, b] = await players(2);
  await a.signup();
  await b.signup();
  const roomId = await openPokerRoom(a);
  await expect(a.page.getByRole('button', { name: '开始' })).toBeDisabled();
  await expect(a.page.locator('#action-bar')).toContainText('至少 2 人才能开始');
  // 非房主不能加电脑
  await b.post(`/api/rooms/${roomId}/join`);
  await b.page.goto(`/poker/${roomId}`);
  await expect(b.page.getByRole('button', { name: '+ 加入电脑玩家' })).toHaveCount(0);
  expect((await b.post(`/api/rooms/${roomId}/poker/bots`, { seat: 3 })).body.error.code).toBe('NOT_OWNER');
  await b.page.getByRole('button', { name: '离开房间' }).click();
  await b.page.getByRole('dialog').getByRole('button', { name: '离开' }).click();
  await expect(b.page).toHaveURL(/\/lobby/);
  // 加满 9 人
  for (let k = 0; k < 8; k++) await a.page.getByRole('button', { name: '+ 加入电脑玩家' }).first().click().then(() => expect(a.page.getByText(`在座 ${k + 2} / 9 人`)).toBeVisible());
  await expect(a.page.getByRole('button', { name: '+ 加入电脑玩家' })).toHaveCount(0);
  expect((await a.post(`/api/rooms/${roomId}/poker/bots`, { seat: 1 })).body.error.code).toBe('TABLE_FULL');
  // 满 9 人不在大厅列表中
  await b.page.reload();
  await expect(b.page.getByRole('row').filter({ hasText: `${a.username}的房间` })).toHaveCount(0);
  // 移除 7 名电脑，只留 1 名
  for (let k = 0; k < 7; k++) await a.page.getByRole('button', { name: '移除电脑玩家' }).first().click().then(() => expect(a.page.getByText(`在座 ${8 - k} / 9 人`)).toBeVisible());
  await expect(a.page.getByText('在座 2 / 9 人')).toBeVisible();
  await a.page.getByRole('button', { name: '开始' }).click();
  await expect(a.page.getByTestId('hand-info')).toHaveText('第 1 手 · 翻牌前');
  // A 跟注后电脑自动行动（不需要人操作）
  await a.page.getByRole('button', { name: '跟注 10' }).click();
  const st = await expect.poll(async () => {
    const s = (await a.get(`/api/rooms/${roomId}/state`)).body;
    const bot = s.seats.find((x: any) => x?.kind === 'bot');
    return bot.lastAction?.action ?? null;
  }, { timeout: 15000 }).not.toBe('bb');
  void st;
  const s = (await a.get(`/api/rooms/${roomId}/state`)).body;
  const bot = s.seats.find((x: any) => x?.kind === 'bot');
  expect(['fold', 'check', 'call', 'raise', 'allin']).toContain(bot.lastAction.action);
  await expect(seatGroup(a.page, bot.seat).getByTestId('seat-balance')).toHaveText('电脑玩家，不计余额');
});
