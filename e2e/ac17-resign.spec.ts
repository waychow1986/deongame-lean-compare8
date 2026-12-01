import { test, expect, startOnlineXiangqi } from './support/fixtures.js';

test('AC17 认输：确认后立即结束判负，双方看到结果，联机按负计分', async ({ players }) => {
  const [a, b] = await players(2);
  await startOnlineXiangqi(a, b);
  await b.page.getByRole('button', { name: '认输' }).click();
  const confirm = b.page.getByRole('dialog', { name: '确定认输吗？' });
  await expect(confirm).toBeVisible();
  // 先点“继续下棋”，对局继续
  await confirm.getByRole('button', { name: '继续下棋' }).click();
  await expect(b.page.getByRole('dialog')).toHaveCount(0);
  await b.page.getByRole('button', { name: '认输' }).click();
  await b.page.getByRole('dialog').getByRole('button', { name: '认输' }).click();
  await expect(b.page.getByRole('dialog', { name: '你输了' }).getByTestId('result-reason')).toContainText('你认输了');
  await expect(b.page.getByRole('dialog', { name: '你输了' }).getByTestId('score-change')).toContainText('1,000 → 990');
  await expect(a.page.getByRole('dialog', { name: '你赢了' }).getByTestId('result-reason')).toContainText('认输了');
  expect((await b.me()).user.xiangqiScore).toBe(990);
  expect((await a.me()).user.xiangqiScore).toBe(1010);
});
