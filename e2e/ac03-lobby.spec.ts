import { test, expect } from './support/fixtures.js';

test('AC3 大厅：两个游戏，以及别人创建的可加入房间', async ({ players }) => {
  const [a, b] = await players(2);
  await a.signup();
  await b.signup();
  await b.page.goto('/lobby');
  await expect(b.page.getByRole('region', { name: '中国象棋（盲棋）' })).toBeVisible();
  await expect(b.page.getByRole('region', { name: '德州扑克' })).toBeVisible();
  await expect(b.page.getByRole('region', { name: '中国象棋（盲棋）' }).getByRole('button', { name: '创建房间' })).toBeVisible();
  await expect(b.page.getByRole('region', { name: '中国象棋（盲棋）' }).getByRole('button', { name: '和电脑对战' })).toBeVisible();
  await expect(b.page.getByRole('region', { name: '德州扑克' }).getByRole('button', { name: '创建房间' })).toBeVisible();

  // A 在自己的页面上创建象棋房间；B 的列表不刷新页面就出现该房间
  await a.page.goto('/lobby');
  await a.page.getByRole('region', { name: '中国象棋（盲棋）' }).getByRole('button', { name: '创建房间' }).click();
  await a.page.getByRole('dialog').getByRole('button', { name: '创建' }).click();
  await expect(a.page).toHaveURL(/\/xiangqi\/[a-z0-9]{10}$/);
  await expect(a.page.getByText('等待对手加入…')).toBeVisible();
  const table = b.page.getByRole('table', { name: '可加入的房间' });
  const row = table.getByRole('row').filter({ hasText: `${a.username}的房间` });
  await expect(row).toBeVisible();
  await expect(row).toContainText('中国象棋（盲棋）');
  await expect(row).toContainText('积分 1,000');
  await expect(row.getByRole('button', { name: /加入/ })).toBeVisible();

  // 按游戏筛选
  await b.page.getByRole('tab', { name: '德州扑克' }).click();
  await expect(table.getByRole('row').filter({ hasText: `${a.username}的房间` })).toHaveCount(0);
  await b.page.getByRole('tab', { name: '全部' }).click();
  await expect(table.getByRole('row').filter({ hasText: `${a.username}的房间` })).toBeVisible();

  // 房主离开，房间从列表消失
  await a.page.getByRole('button', { name: '离开房间' }).click();
  await expect(a.page).toHaveURL(/\/lobby/);
  await expect(b.page.getByRole('row').filter({ hasText: `${a.username}的房间` })).toHaveCount(0);
});
