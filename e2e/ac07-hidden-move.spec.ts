import { test, expect, startOnlineXiangqi, square } from './support/fixtures.js';

test('AC7 暗子第一步按位置类型走：马位只标出马的落点，非法落点被拒并提示', async ({ players }) => {
  const [a, b] = await players(2);
  await startOnlineXiangqi(a, b);
  const page = a.page;
  await square(page, 'b0').click();
  await expect(page.getByTestId('hint')).toContainText('马位');
  const targets = page.locator('[data-target="true"]');
  await expect(targets).toHaveCount(2);
  await expect(square(page, 'a2')).toHaveAttribute('data-target', 'true');
  await expect(square(page, 'c2')).toHaveAttribute('data-target', 'true');
  // 按车走（b0 → b1）被拒
  await square(page, 'b1').click();
  await expect(page.getByTestId('hint')).toContainText('暗子在马位，第一步只能按马走');
  await expect(square(page, 'b0')).toHaveAttribute('aria-label', 'b0 红方暗子（马位）');
  // 炮位只标出炮的落点；兵位只能向前一格
  await square(page, 'b2').click();
  await expect(square(page, 'b9')).toHaveAttribute('data-target', 'true'); // 隔 b7 吃 b9
  await expect(square(page, 'c3')).not.toHaveAttribute('data-target', 'true');
  await square(page, 'a3').click();
  await expect(page.locator('[data-target="true"]')).toHaveCount(1);
  await expect(square(page, 'a4')).toHaveAttribute('data-target', 'true');
  await square(page, 'a5').click();
  await expect(page.getByTestId('hint')).toContainText('暗子在兵位，第一步只能按兵走');
});
