import { test, expect, fastForward } from './support/fixtures.js';

test('AC19 人机对局认输、超时后积分不变，结算写“不计积分”', async ({ players }) => {
  const [a] = await players(1);
  await a.signup();
  await a.page.goto('/lobby');
  await a.page.getByRole('button', { name: '和电脑对战' }).click();
  await expect(a.page.getByRole('grid', { name: '棋盘' })).toBeVisible();
  const roomId = a.page.url().split('/').pop()!;
  await a.page.getByRole('button', { name: '认输' }).click();
  await a.page.getByRole('dialog').getByRole('button', { name: '认输' }).click();
  const dlg = a.page.getByRole('dialog', { name: '你输了' });
  await expect(dlg.getByTestId('score-change')).toContainText('和电脑的对局不计积分');
  await expect(a.page.getByTestId('topbar-score')).toHaveText('1,000');
  // 再来一局，超时判负，仍不计分
  await dlg.getByRole('button', { name: '再来一局' }).click();
  await expect(a.page.getByRole('dialog')).toHaveCount(0);
  await fastForward(roomId, 60);
  const dlg2 = a.page.getByRole('dialog', { name: '你输了' });
  await expect(dlg2.getByTestId('result-reason')).toContainText('超时');
  await expect(dlg2.getByTestId('score-change')).toContainText('和电脑的对局不计积分');
  expect((await a.me()).user.xiangqiScore).toBe(1000);
  await dlg2.getByRole('button', { name: '返回大厅' }).click();
  await expect(a.page).toHaveURL(/\/lobby/);
  expect((await a.me()).currentRoom).toBeNull();
});
