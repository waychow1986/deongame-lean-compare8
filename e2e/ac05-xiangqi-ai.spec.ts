import { test, expect } from './support/fixtures.js';

test('AC5 人机对战：电脑自动应着，对局可以一直进行', async ({ players }) => {
  const [a] = await players(1);
  await a.signup();
  await a.page.goto('/lobby');
  await a.page.getByRole('button', { name: '和电脑对战' }).click();
  await expect(a.page).toHaveURL(/\/xiangqi\/[a-z0-9]{10}$/);
  await expect(a.page.getByTestId('player-bar-black')).toContainText('电脑');
  const roomId = a.page.url().split('/').pop()!;
  for (let k = 0; k < 4; k++) {
    const st = (await a.get(`/api/rooms/${roomId}/state`)).body;
    expect(st.turn).toBe('red');
    expect(st.moveNumber).toBe(k * 2);
    const [from, tos] = Object.entries(st.legalMoves as Record<string, string[]>)[0];
    await a.page.locator(`[data-square="${from}"]`).click();
    await a.page.locator(`[data-square="${tos[0]}"]`).click();
    // 电脑思考后自动应着
    await expect(a.page.getByRole('list', { name: '着法记录' }).getByRole('listitem').filter({ hasText: new RegExp(`^${k * 2 + 2}\\. 黑`) })).toBeVisible({ timeout: 15000 });
  }
  const st = (await a.get(`/api/rooms/${roomId}/state`)).body;
  expect(st.status).toBe('playing');
  expect(st.moves.filter((m: any) => m.side === 'black')).toHaveLength(4);
});
