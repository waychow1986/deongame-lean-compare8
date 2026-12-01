import { test, expect, startOnlineXiangqi, setPosition, square, move, P } from './support/fixtures.js';

test('AC8 翻开：走后双方看到身份，之后按身份走；吃暗子亮出身份', async ({ players }) => {
  const [a, b] = await players(2);
  const roomId = await startOnlineXiangqi(a, b);
  await setPosition(roomId, 'red', [
    P('e0', 'red', 'king'), P('f9', 'black', 'king'),
    P('b0', 'red', 'rook', true), // 马位暗子，真实是车
    P('h9', 'black', 'cannon', true), // 马位暗子，真实是炮
    P('a6', 'black', 'advisor', true), // 卒位暗子，真实是士
  ]);
  await a.page.reload();
  await b.page.reload();
  await move(a.page, 'b0', 'c2');
  for (const page of [a.page, b.page]) {
    await expect(square(page, 'c2')).toHaveAttribute('aria-label', 'c2 红方俥');
    await expect(page.getByRole('list', { name: '着法记录' })).toContainText('翻开为 俥');
  }
  await move(b.page, 'h9', 'g7');
  await expect(square(a.page, 'g7')).toHaveAttribute('aria-label', 'g7 黑方砲');
  // 翻开的车按车走：c2 → c6 直走；不能按马走
  await square(a.page, 'c2').click();
  await expect(square(a.page, 'd4')).not.toHaveAttribute('data-target', 'true');
  await square(a.page, 'c6').click();
  await expect(square(b.page, 'c6')).toHaveAttribute('aria-label', 'c6 红方俥');
  await move(b.page, 'g7', 'g6');
  // 红车吃未翻开的暗子 a6：双方看到亮出的身份并带“暗”标
  await move(a.page, 'c6', 'a6');
  await expect(a.page.getByTestId('captured-theirs')).toContainText('士');
  await expect(a.page.getByTestId('captured-theirs')).toContainText('暗');
  await expect(b.page.getByTestId('captured-mine')).toContainText('士');
  await expect(b.page.getByTestId('captured-mine')).toContainText('暗');
  await expect(b.page.getByRole('list', { name: '着法记录' })).toContainText('亮出：士');
});
