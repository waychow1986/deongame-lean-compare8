import { test, expect, square } from './support/fixtures.js';

test('AC4 象棋联机：A 建房、B 从列表加入开局、A 走一步 B 看到、第三人不能加入', async ({ players }) => {
  const [a, b, c] = await players(3);
  await a.signup();
  await b.signup();
  await c.signup();
  await a.page.goto('/lobby');
  await a.page.getByRole('region', { name: '中国象棋（盲棋）' }).getByRole('button', { name: '创建房间' }).click();
  await a.page.getByRole('dialog').getByRole('button', { name: '创建' }).click();
  await expect(a.page.getByText('等待对手加入…')).toBeVisible();
  const roomId = a.page.url().split('/').pop()!;

  await b.page.goto('/lobby');
  await b.page.getByRole('row').filter({ hasText: `${a.username}的房间` }).getByRole('button', { name: /加入/ }).click();
  await expect(b.page).toHaveURL(new RegExp(`/xiangqi/${roomId}$`));

  // 双方看到同一盘棋：A 执红在下，B 执黑在下
  await expect(a.page.getByRole('grid', { name: '棋盘' })).toBeVisible();
  await expect(b.page.getByRole('grid', { name: '棋盘' })).toBeVisible();
  await expect(a.page.getByTestId('player-bar-red')).toContainText(a.username);
  await expect(b.page.getByTestId('player-bar-black')).toContainText(b.username);
  await expect(square(a.page, 'e0')).toHaveAttribute('aria-label', 'e0 红方帥');
  await expect(square(b.page, 'e9')).toHaveAttribute('aria-label', 'e9 黑方將');
  await expect(square(b.page, 'b0')).toHaveAttribute('aria-label', 'b0 红方暗子（马位）');

  // A 走马位暗子 b0 → c2；B 看到这步棋与翻开的身份
  await square(a.page, 'b0').click();
  await square(a.page, 'c2').click();
  await expect(square(a.page, 'c2')).toHaveAttribute('aria-label', /^c2 红方(?!暗子)/);
  const label = await square(a.page, 'c2').getAttribute('aria-label');
  await expect(square(b.page, 'c2')).toHaveAttribute('aria-label', label!);
  await expect(square(b.page, 'b0')).toHaveAttribute('aria-label', 'b0 空');
  await expect(b.page.getByRole('list', { name: '着法记录' })).toContainText('b0→c2');

  // 第三人：列表中没有该房间，直接加入被拒
  await c.page.goto('/lobby');
  await expect(c.page.getByRole('row').filter({ hasText: `${a.username}的房间` })).toHaveCount(0);
  const r = await c.post(`/api/rooms/${roomId}/join`);
  expect(r.status).toBe(409);
  expect(r.body.error.message).toBe('房间已满，无法加入');
});
