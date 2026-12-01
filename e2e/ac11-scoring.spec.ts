import { test, expect, startOnlineXiangqi, setBalances } from './support/fixtures.js';

test('AC11 联机对局结束：胜 +10、负 -10，积分不足 10 扣到 0，重新登录不变', async ({ players }) => {
  const [a, b] = await players(2);
  const roomId = await startOnlineXiangqi(a, b);
  // 第一局：A 认输，A 1000 → 990，B 1000 → 1010
  await a.page.getByRole('button', { name: '认输' }).click();
  await a.page.getByRole('dialog').getByRole('button', { name: '认输' }).click();
  await expect(a.page.getByRole('dialog', { name: '你输了' }).getByTestId('score-change')).toContainText('1,000 → 990');
  await expect(b.page.getByRole('dialog', { name: '你赢了' }).getByTestId('score-change')).toContainText('1,000 → 1,010');
  await expect(a.page.getByTestId('topbar-score')).toHaveText('990');
  await expect(b.page.getByTestId('topbar-score')).toHaveText('1,010');

  // 第二局（红黑互换）：B 执红，把 B 设为 5 分后 B 认输，扣到 0
  await a.page.getByRole('dialog').getByRole('button', { name: '再来一局' }).click();
  await b.page.getByRole('dialog').getByRole('button', { name: '再来一局' }).click();
  await expect(b.page.getByTestId('player-bar-red')).toContainText(b.username);
  await setBalances(b.username, { xiangqiScore: 5 });
  await b.page.getByRole('button', { name: '认输' }).click();
  await b.page.getByRole('dialog').getByRole('button', { name: '认输' }).click();
  const dlg = b.page.getByRole('dialog', { name: '你输了' });
  await expect(dlg.getByTestId('score-change')).toContainText('5 → 0');
  await expect(dlg.getByTestId('score-change')).toContainText('积分最低为 0');
  await expect(a.page.getByRole('dialog', { name: '你赢了' }).getByTestId('score-change')).toContainText('990 → 1,000');

  // 重新登录后积分保持不变
  await b.page.goto('about:blank');
  await a.page.goto('about:blank');
  await b.login();
  await b.page.goto('/lobby');
  await expect(b.page.getByTestId('topbar-score')).toHaveText('0');
  await a.login();
  await a.page.goto('/lobby');
  await expect(a.page.getByTestId('topbar-score')).toHaveText('1,000');
  expect((await a.me()).user.xiangqiScore).toBe(1000);
  expect((await b.me()).user.xiangqiScore).toBe(0);
  void roomId;
});
