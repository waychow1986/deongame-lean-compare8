import { test, expect, openPokerRoom, setBotPolicy, setDeck } from './support/fixtures.js';

test('AC13 摊牌：牌型大的赢走底池，余额更新', async ({ players }) => {
  const [a] = await players(1);
  await a.signup();
  const roomId = await openPokerRoom(a);
  await a.page.getByRole('group', { name: '空座位 2' }).getByRole('button', { name: '+ 加入电脑玩家' }).click();
  await setBotPolicy(roomId, 'check-call');
  // 两人：庄家 A（座位 0）拿第 1、3 张 = A♠ A♦；电脑拿 2♣ 7♥；公共牌（烧牌后）A♣ K♦ 9♣ / 4♠ / 8♠
  await setDeck(roomId, ['As', '2c', 'Ad', '7h', 'Ks', 'Ac', 'Kd', '9c', 'Jd', '4s', 'Qc', '8s', '3d']);
  await a.page.getByRole('button', { name: '开始' }).click();
  await a.page.getByRole('button', { name: '跟注 10' }).click();
  for (let k = 0; k < 3; k++) await a.page.getByRole('button', { name: '过牌' }).click();
  const res = a.page.getByTestId('hand-result');
  await expect(res).toContainText(`${a.username} 以三条赢得底池 40`);
  await expect(res).toContainText('你本手 +20，筹码余额 1,000 → 1,020');
  await expect(a.page.getByTestId('topbar-chips')).toHaveText('1,020');
  // 摊牌亮出电脑的底牌
  await expect(a.page.locator('[data-seat="1"]').getByRole('img', { name: '梅花2' })).toBeVisible();
  expect((await a.me()).user.chipBalance).toBe(1020);
});

test('AC13 平局平分底池', async ({ players }) => {
  const [a] = await players(1);
  await a.signup();
  const roomId = await openPokerRoom(a);
  await a.page.getByRole('group', { name: '空座位 2' }).getByRole('button', { name: '+ 加入电脑玩家' }).click();
  await setBotPolicy(roomId, 'check-call');
  // 公共牌是同花大顺：平分
  await setDeck(roomId, ['2c', '3c', '2d', '3d', '7h', 'As', 'Ks', 'Qs', '8h', 'Js', '9h', 'Ts']);
  await a.page.getByRole('button', { name: '开始' }).click();
  await a.page.getByRole('button', { name: '跟注 10' }).click();
  for (let k = 0; k < 3; k++) await a.page.getByRole('button', { name: '过牌' }).click();
  const res = a.page.getByTestId('hand-result');
  await expect(res).toContainText('平局');
  await expect(res).toContainText('平分底池 40');
  await expect(res).toContainText('你本手 ±0，筹码余额 1,000 → 1,000');
  const st = (await a.get(`/api/rooms/${roomId}/state`)).body;
  expect(st.lastHandResult.winners.map((w: any) => w.amount)).toEqual([20, 20]);
});
