import { test, expect, setBotPolicy, seatGroup } from './support/fixtures.js';

test('AC12 德州：建房、他人加入、加电脑开始一手，依次盲注、底牌、翻牌 3 张、转牌 1 张、河牌 1 张，可以弃牌/过牌/跟注/加注', async ({ players }) => {
  const [a, b] = await players(2);
  await a.signup();
  await b.signup();
  // A 在大厅创建德州房间
  await a.page.goto('/lobby');
  await a.page.getByRole('region', { name: '德州扑克' }).getByRole('button', { name: '创建房间' }).click();
  await a.page.getByRole('dialog').getByRole('button', { name: '创建' }).click();
  await expect(a.page).toHaveURL(/\/poker\/[a-z0-9]{10}$/);
  const roomId = a.page.url().split('/').pop()!;
  await expect(a.page.getByText('在座 1 / 9 人')).toBeVisible();
  // B 从大厅加入
  await b.page.goto('/lobby');
  await b.page.getByRole('row').filter({ hasText: `${a.username}的房间` }).getByRole('button', { name: /加入/ }).click();
  await expect(b.page).toHaveURL(new RegExp(`/poker/${roomId}$`));
  await expect(a.page.getByText('在座 2 / 9 人')).toBeVisible();
  // 房主加一名电脑（check-call，保证走到摊牌）
  await a.page.getByRole('group', { name: '空座位 3' }).getByRole('button', { name: '+ 加入电脑玩家' }).click();
  await expect(a.page.getByText('在座 3 / 9 人')).toBeVisible();
  await setBotPolicy(roomId, 'check-call');
  await a.page.getByRole('button', { name: '开始' }).click();

  // 盲注与底牌：庄家 0（A），小盲 1（B），大盲 2（电脑）
  await expect(a.page.getByTestId('hand-info')).toHaveText('第 1 手 · 翻牌前');
  await expect(seatGroup(a.page, 1).getByTestId('seat-status')).toContainText('小盲 10');
  await expect(seatGroup(a.page, 2).getByTestId('seat-status')).toContainText('大盲 20');
  await expect(seatGroup(a.page, 0).getByRole('img')).toHaveCount(2);
  await expect(seatGroup(a.page, 0).getByRole('img', { name: '牌背' })).toHaveCount(0); // 自己的牌正面
  await expect(seatGroup(a.page, 1).getByRole('img', { name: '牌背' })).toHaveCount(2); // 别人的牌背面
  // A（庄家，大盲左边）先行动：加注到 60
  await expect(a.page.getByRole('button', { name: '弃牌' })).toBeVisible();
  await expect(a.page.getByRole('button', { name: '跟注 20' })).toBeVisible();
  await expect(a.page.getByRole('slider', { name: '加注金额' })).toBeVisible();
  await a.page.getByRole('slider', { name: '加注金额' }).fill('60');
  await a.page.getByRole('button', { name: '加注到 60' }).click();
  // B 跟注
  await expect(b.page.getByRole('button', { name: '跟注 50' })).toBeVisible();
  await b.page.getByRole('button', { name: '跟注 50' }).click();
  // 电脑跟注后翻牌 3 张
  await expect(a.page.getByTestId('hand-info')).toHaveText('第 1 手 · 翻牌');
  await expect(a.page.getByTestId('board').getByRole('img')).toHaveCount(3);
  // 翻牌后：小盲 B 先行动，过牌；电脑过牌；A 过牌
  await b.page.getByRole('button', { name: '过牌' }).click();
  await a.page.getByRole('button', { name: '过牌' }).click();
  await expect(a.page.getByTestId('hand-info')).toHaveText('第 1 手 · 转牌');
  await expect(a.page.getByTestId('board').getByRole('img')).toHaveCount(4);
  await b.page.getByRole('button', { name: '过牌' }).click();
  await a.page.getByRole('button', { name: '过牌' }).click();
  await expect(a.page.getByTestId('hand-info')).toHaveText('第 1 手 · 河牌');
  await expect(a.page.getByTestId('board').getByRole('img')).toHaveCount(5);
  // 河牌：B 弃牌，A 过牌，摊牌结算
  await b.page.getByRole('button', { name: '弃牌' }).click();
  await a.page.getByRole('button', { name: '过牌' }).click();
  await expect(a.page.getByTestId('hand-result')).toBeVisible();
  await expect(b.page.getByTestId('hand-result')).toContainText('你本手');
  expect((await a.get(`/api/rooms/${roomId}/state`)).body.lastHandResult.pot).toBe(180);
});
