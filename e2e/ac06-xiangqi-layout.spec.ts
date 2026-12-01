import { test, expect, startOnlineXiangqi, hiddenPieces } from './support/fixtures.js';

test('AC6 开局：将帅明摆，其余暗子在本方原始位置，双方看不到身份，多局排列不同', async ({ players }) => {
  const [a, b] = await players(2);
  const roomId = await startOnlineXiangqi(a, b);
  for (const page of [a.page, b.page]) {
    const grid = page.getByRole('grid', { name: '棋盘' });
    await expect(grid.getByRole('button', { name: /暗子/ })).toHaveCount(30);
    await expect(grid.getByRole('button', { name: 'e0 红方帥' })).toBeVisible();
    await expect(grid.getByRole('button', { name: 'e9 黑方將' })).toBeVisible();
    // 红方 15 个原始位置
    for (const [sq, t] of [['a0', '车'], ['b0', '马'], ['c0', '相'], ['d0', '仕'], ['b2', '炮'], ['a3', '兵']]) {
      await expect(grid.locator(`[data-square="${sq}"]`)).toHaveAttribute('aria-label', `${sq} 红方暗子（${t}位）`);
    }
    for (const [sq, t] of [['a9', '车'], ['h9', '马'], ['g9', '象'], ['f9', '士'], ['h7', '炮'], ['i6', '卒']]) {
      await expect(grid.locator(`[data-square="${sq}"]`)).toHaveAttribute('aria-label', `${sq} 黑方暗子（${t}位）`);
    }
  }
  // 双方拿到的对局信息里查不到暗子身份
  for (const p of [a, b]) {
    const st = (await p.get(`/api/rooms/${roomId}/state`)).body;
    expect(st.board.filter((x: any) => x.hidden).every((x: any) => x.type === null)).toBe(true);
  }
  // 连开 3 局，暗子排列不全相同
  const layouts = new Set<string>();
  for (let i = 0; i < 3; i++) {
    const hp = await hiddenPieces(roomId);
    expect(hp.pieces).toHaveLength(30);
    layouts.add(hp.pieces.map((x) => `${x.square}:${x.type}`).sort().join(','));
    await a.post(`/api/rooms/${roomId}/xiangqi/resign`);
    await a.post(`/api/rooms/${roomId}/xiangqi/rematch`);
    await b.post(`/api/rooms/${roomId}/xiangqi/rematch`);
  }
  expect(layouts.size).toBeGreaterThan(1);
});
